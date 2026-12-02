"""
Realtime rooms: one in-memory pycrdt Doc per open board, shared by its WebSocket connections.

Lifecycle: first join loads snapshot+log from Postgres → updates are applied, broadcast and
queued → a background loop flushes the queue every REALTIME_FLUSH_INTERVAL_SECONDS → when the
last connection leaves, after REALTIME_ROOM_GRACE_SECONDS the room is flushed, compacted into
the snapshot and dropped.

Version history (ADR-029): a room that received edits is auto-saved as a version when it closes,
and at most every VERSION_AUTO_INTERVAL_SECONDS while it stays open.

Single process by design (ADR-002/007, docs section 13): rooms live in this process's memory.

WS close codes (the client reconnects only when a fresh ticket can fix it):
  4401 bad/expired/replayed ticket · 4403 access revoked / origin refused · 4404 board gone
  4413 message too large · 4429 too many connections · 1007 malformed update · 1012 restart
"""
import asyncio
import json
import logging
import time
from dataclasses import dataclass, field
from uuid import UUID

from fastapi import HTTPException, WebSocket, WebSocketDisconnect
from pycrdt import (
    Doc,
    YMessageType,
    create_sync_message,
    create_update_message,
    handle_sync_message,
)

from configs.settings import settings
from src.apps.core.models.board_model import BoardModel
from src.apps.core.models.core_enum import BoardRole
from src.services.access.access_service import BoardAccessService
from src.services.realtime import yprotocol
from src.services.realtime.document_store import DocumentStore
from src.services.realtime.ticket_service import Ticket
from src.services.realtime.version_store import VersionStore

logger = logging.getLogger(__name__)

CLOSE_ACCESS_REVOKED = 4403
CLOSE_BOARD_GONE = 4404
CLOSE_TOO_LARGE = 4413
CLOSE_TOO_MANY = 4429
CLOSE_BAD_PAYLOAD = 1007
CLOSE_RESTART = 1012


@dataclass(eq=False)  # identity semantics: each Connection is a distinct socket
class Connection:
    ws: WebSocket
    user_id: UUID
    full_name: str
    role: BoardRole
    client_ids: set[int] = field(default_factory=set)  # awareness ids this socket owns


@dataclass(eq=False)
class Room:
    board_id: UUID
    workspace_id: UUID
    doc: Doc
    folded_update_ids: list[UUID]  # log rows already contained in `doc`
    connections: set[Connection] = field(default_factory=set)
    awareness: dict[int, yprotocol.AwarenessEntry] = field(default_factory=dict)
    pending: list[bytes] = field(default_factory=list)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)  # guards flush/compact/evict
    evict_task: asyncio.Task | None = None
    # Version history: edits since the last saved version, and when that was (monotonic).
    dirty: bool = False
    last_version_at: float = field(default_factory=time.monotonic)


class RoomManager:
    def __init__(self) -> None:
        self.rooms: dict[UUID, Room] = {}
        self._load_lock = asyncio.Lock()
        self._flush_task: asyncio.Task | None = None

    # ==== lifecycle ===========================================================

    def start(self) -> None:
        self._flush_task = asyncio.create_task(self._flush_loop(), name="realtime-flush")

    async def shutdown(self) -> None:
        if self._flush_task:
            self._flush_task.cancel()
        for room in list(self.rooms.values()):
            for conn in list(room.connections):
                await _close(conn.ws, CLOSE_RESTART, "Server restarting")
            await self._evict(room, force=True)

    async def _flush_loop(self) -> None:
        while True:
            await asyncio.sleep(settings.REALTIME_FLUSH_INTERVAL_SECONDS)
            for room in list(self.rooms.values()):
                try:
                    await self.flush(room)
                except Exception:  # noqa: BLE001 — one board must not stop the loop
                    logger.exception("Realtime flush failed for board %s", room.board_id)
                if room.dirty and time.monotonic() - room.last_version_at >= settings.VERSION_AUTO_INTERVAL_SECONDS:
                    await self._auto_save(room)

    async def _auto_save(self, room: Room) -> None:
        state = room.doc.get_update()  # synchronous: a consistent snapshot of the doc
        self.mark_versioned(room.board_id)  # edits from here on count towards the next one
        await VersionStore.auto_save(room.board_id, state)

    async def flush(self, room: Room) -> None:
        async with room.lock:
            if not room.pending:
                return
            batch, room.pending = room.pending, []
            try:
                room.folded_update_ids.extend(await DocumentStore.append(room.board_id, batch))
            except Exception:
                room.pending = batch + room.pending  # retry next tick; never drop edits
                raise

    async def flush_board(self, board_id: UUID) -> None:
        """Persist a live room's queued edits now (e.g. before duplicating the board)."""
        room = self.rooms.get(board_id)
        if room:
            await self.flush(room)

    async def _evict(self, room: Room, force: bool = False) -> None:
        async with room.lock:
            if room.connections and not force:
                return  # someone rejoined during the grace period
            if room.pending:
                room.folded_update_ids.extend(await DocumentStore.append(room.board_id, room.pending))
                room.pending = []
            state = room.doc.get_update()
            if len(state) > settings.REALTIME_MAX_DOC_BYTES:
                logger.warning("Board %s document is %d bytes (soft limit %d)", room.board_id,
                               len(state), settings.REALTIME_MAX_DOC_BYTES)
            await DocumentStore.compact(room.board_id, state, room.folded_update_ids)
            room.folded_update_ids = []  # those rows are now inside the snapshot (deleted)
            if room.dirty:
                room.dirty = False
                await VersionStore.auto_save(room.board_id, state)
        # Re-check under the load lock: a join may have attached to this room while we were
        # compacting. Dropping it then would orphan that socket's edits.
        async with self._load_lock:
            if room.connections and not force:
                return
            self.rooms.pop(room.board_id, None)
        logger.info("Realtime room %s compacted and closed", room.board_id)

    async def _schedule_evict(self, room: Room) -> None:
        await asyncio.sleep(settings.REALTIME_ROOM_GRACE_SECONDS)
        try:
            await self._evict(room)
        except Exception:  # noqa: BLE001
            logger.exception("Realtime eviction failed for board %s", room.board_id)

    async def _get_room(self, board: BoardModel) -> Room:
        async with self._load_lock:  # never load the same board twice
            room = self.rooms.get(board.id)
            if room is None:
                loaded = await DocumentStore.load(board.id)
                doc = Doc()
                if loaded.state:
                    doc.apply_update(loaded.state)
                room = Room(board_id=board.id, workspace_id=board.workspace_id, doc=doc,
                            folded_update_ids=loaded.update_ids)
                self.rooms[board.id] = room
            if room.evict_task and not room.evict_task.done():
                room.evict_task.cancel()
            room.evict_task = None
            return room

    # ==== connections =========================================================

    def connection_count(self, user_id: UUID) -> int:
        return sum(1 for r in self.rooms.values() for c in r.connections if c.user_id == user_id)

    async def serve(self, ws: WebSocket, ticket: Ticket, board: BoardModel) -> None:
        """Run one accepted, authenticated socket until it disconnects."""
        if self.connection_count(ticket.user_id) >= settings.REALTIME_MAX_CONNECTIONS_PER_USER:
            await _close(ws, CLOSE_TOO_MANY, "Too many open boards")
            return
        room = await self._get_room(board)
        conn = Connection(ws=ws, user_id=ticket.user_id, full_name=ticket.full_name, role=ticket.role)
        room.connections.add(conn)
        try:
            await ws.send_bytes(create_sync_message(room.doc))  # server STEP1 → client sends missing
            if room.awareness:
                await ws.send_bytes(yprotocol.encode_awareness(list(room.awareness.values())))
            while True:
                message = await ws.receive_bytes()
                if len(message) > settings.REALTIME_MAX_MESSAGE_BYTES:
                    await _close(ws, CLOSE_TOO_LARGE, "Message too large")
                    return
                await self._handle(room, conn, message)
        except WebSocketDisconnect:
            pass
        except _BadPayload as e:
            logger.warning("Closing realtime socket on board %s: %s", room.board_id, e)
            await _close(ws, CLOSE_BAD_PAYLOAD, "Malformed message")
        finally:
            await self._leave(room, conn)

    async def _leave(self, room: Room, conn: Connection) -> None:
        room.connections.discard(conn)
        gone = []
        for client_id in conn.client_ids:
            entry = room.awareness.pop(client_id, None)
            gone.append(yprotocol.AwarenessEntry(client_id, (entry.clock if entry else 0) + 1, "null"))
        if gone:
            await _broadcast(room, yprotocol.encode_awareness(gone), exclude=conn)
        if not room.connections and (room.evict_task is None or room.evict_task.done()):
            room.evict_task = asyncio.create_task(self._schedule_evict(room))

    async def _handle(self, room: Room, conn: Connection, message: bytes) -> None:
        kind = yprotocol.message_type(message)
        if kind == YMessageType.SYNC:
            if yprotocol.is_document_write(message):
                if conn.role != BoardRole.EDITOR:
                    return  # viewers/commenters can't write; dropped server-side
                update = yprotocol.sync_payload(message)
                if update in (b"", b"\x00\x00"):
                    return
                try:
                    room.doc.apply_update(update)
                except Exception as e:  # noqa: BLE001 — pycrdt raises on garbage
                    raise _BadPayload(str(e)) from None
                room.pending.append(update)
                room.dirty = True
                await _broadcast(room, create_update_message(update), exclude=conn)
            else:
                reply = handle_sync_message(message[1:], room.doc)  # STEP1 → STEP2 reply
                if reply:
                    await conn.ws.send_bytes(reply)
        elif kind == YMessageType.AWARENESS:
            accepted = self._accept_awareness(room, conn, message)
            if accepted:
                # Echo to the sender too, like the reference y-websocket server: the client's
                # 15 s awareness renewal is then the keep-alive. Without it, y-websocket drops
                # a socket that received nothing for 30 s, i.e. anyone alone on a board.
                await _broadcast(room, yprotocol.encode_awareness(accepted))
        elif kind == yprotocol.MESSAGE_QUERY_AWARENESS and room.awareness:
            await conn.ws.send_bytes(yprotocol.encode_awareness(list(room.awareness.values())))

    def _accept_awareness(self, room: Room, conn: Connection,
                          message: bytes) -> list[yprotocol.AwarenessEntry]:
        try:
            entries = yprotocol.parse_awareness(message)
        except Exception as e:  # noqa: BLE001
            raise _BadPayload(f"awareness: {e}") from None
        owned_elsewhere = {cid for c in room.connections if c is not conn for cid in c.client_ids}
        accepted = []
        for entry in entries:
            if entry.client_id in owned_elsewhere:
                continue  # a socket may only speak for its own client ids
            if entry.state == "null":
                conn.client_ids.discard(entry.client_id)
                room.awareness.pop(entry.client_id, None)
                accepted.append(entry)
                continue
            entry = yprotocol.AwarenessEntry(entry.client_id, entry.clock,
                                             _with_verified_user(entry.state, conn))
            conn.client_ids.add(entry.client_id)
            room.awareness[entry.client_id] = entry
            accepted.append(entry)
        return accepted

    # ==== versions (called by the version controller) ==========================

    def live_state(self, board_id: UUID) -> bytes | None:
        """The open room's current document (newer than Postgres by up to a flush), or None."""
        room = self.rooms.get(board_id)
        return room.doc.get_update() if room else None

    def mark_versioned(self, board_id: UUID) -> None:
        """A version of the live state was just saved: the next auto-save waits for new edits."""
        room = self.rooms.get(board_id)
        if room:
            room.dirty = False
            room.last_version_at = time.monotonic()

    # ==== events (called by controllers) ======================================

    async def notify_comments_changed(self, board_id: UUID) -> None:
        """Tell everyone on the board to refetch comments (no-op when nobody's connected)."""
        room = self.rooms.get(board_id)
        if room:
            await _broadcast(room, bytes([yprotocol.MESSAGE_COMMENTS_CHANGED]))

    # ==== access changes (called by controllers) ==============================

    async def close_board(self, board_id: UUID) -> None:
        """Board deleted: disconnect everyone (the room compacts and closes as usual)."""
        room = self.rooms.get(board_id)
        if room:
            for conn in list(room.connections):
                await _close(conn.ws, CLOSE_BOARD_GONE, "Board deleted")

    async def revalidate_board(self, board_id: UUID) -> None:
        room = self.rooms.get(board_id)
        if room:
            for conn in list(room.connections):
                await self._revalidate(room, conn)

    async def revalidate_user(self, user_id: UUID) -> None:
        for room in list(self.rooms.values()):
            for conn in [c for c in room.connections if c.user_id == user_id]:
                await self._revalidate(room, conn)

    async def revalidate_workspace(self, workspace_id: UUID) -> None:
        for room in [r for r in self.rooms.values() if r.workspace_id == workspace_id]:
            await self.revalidate_board(room.board_id)

    async def _revalidate(self, room: Room, conn: Connection) -> None:
        try:
            _, role, _ = await BoardAccessService.require(room.board_id, conn.user_id)
            conn.role = role
        except HTTPException as e:
            code = CLOSE_BOARD_GONE if e.status_code == 404 and not await BoardModel.exists(
                id=room.board_id, deleted_at=None) else CLOSE_ACCESS_REVOKED
            await _close(conn.ws, code, "Access changed")


class _BadPayload(Exception):
    pass


def _with_verified_user(state: str, conn: Connection) -> str:
    """Overwrite `user.id`/`user.name` with the ticket's identity (keep e.g. `user.color`)."""
    try:
        data = json.loads(state)
    except ValueError:
        raise _BadPayload("awareness state is not JSON") from None
    if not isinstance(data, dict):
        return state
    user = data.get("user") if isinstance(data.get("user"), dict) else {}
    data["user"] = {**user, "id": str(conn.user_id), "name": conn.full_name}
    return json.dumps(data, separators=(",", ":"))


async def _broadcast(room: Room, message: bytes, exclude: Connection | None = None) -> None:
    targets = [c for c in room.connections if c is not exclude]
    if targets:  # a dead socket's error is handled by its own receive loop
        await asyncio.gather(*(c.ws.send_bytes(message) for c in targets), return_exceptions=True)


async def _close(ws: WebSocket, code: int, reason: str) -> None:
    try:
        await ws.close(code=code, reason=reason)
    except Exception:  # noqa: BLE001 — already closed
        pass


room_manager = RoomManager()
