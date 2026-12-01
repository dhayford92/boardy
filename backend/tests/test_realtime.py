"""
Realtime: tickets, Yjs sync between real sockets, persistence across room close, permissions,
presence identity, and access revocation. Clients are pycrdt Docs speaking y-protocols, i.e. the
same wire format the browser's y-websocket uses.
"""
import json
import time
import uuid

import pytest
from pycrdt import Doc, Map, create_sync_message, create_update_message, handle_sync_message
from starlette.websockets import WebSocketDisconnect

from configs.settings import settings
from src.services.realtime import yprotocol
from src.services.realtime.room_manager import room_manager
from tests.helpers import BOARDS, INVITES, WORKSPACES, register

ORIGIN = {"origin": "http://frontend.test"}


class YClient:
    """Minimal y-websocket-compatible client over Starlette's test WebSocket."""

    def __init__(self, ws):
        self.ws = ws
        self.doc = Doc()
        self.layers = self.doc.get("layers", type=Map)
        self.awareness: list[yprotocol.AwarenessEntry] = []

    def handshake(self) -> "YClient":
        step1 = self.ws.receive_bytes()  # server's state vector
        assert step1[:2] == b"\x00\x00"
        self.ws.send_bytes(handle_sync_message(step1[1:], self.doc))  # our missing updates
        self.ws.send_bytes(create_sync_message(self.doc))              # ask for theirs
        self.receive_until(lambda m: m[:2] == b"\x00\x01")             # their STEP2
        return self

    def receive_until(self, done):
        while True:
            message = self.ws.receive_bytes()
            if message[0] == 0 and message[1] in (1, 2):
                handle_sync_message(message[1:], self.doc)
            elif message[0] == 1:
                self.awareness = yprotocol.parse_awareness(message)
            if done(message):
                return message

    def set(self, key: str, value) -> None:
        before = self.doc.get_state()
        self.layers[key] = value
        self.ws.send_bytes(create_update_message(self.doc.get_update(before)))

    def send_presence(self, client_id: int, clock: int, state: dict | None) -> None:
        text = "null" if state is None else json.dumps(state)
        self.ws.send_bytes(yprotocol.encode_awareness([yprotocol.AwarenessEntry(client_id, clock, text)]))


def _ticket(client, headers, board_id) -> dict:
    res = client.post(f"{BOARDS}/{board_id}/realtime-ticket", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def _connect(client, headers, board_id, origin=ORIGIN):
    ticket = _ticket(client, headers, board_id)["ticket"]
    return client.websocket_connect(f"{BOARDS}/{board_id}/ws?ticket={ticket}", headers=origin)


def _board(client, owner) -> str:
    ws_id = client.get(WORKSPACES, headers=owner["headers"]).json()["data"][0]["id"]
    return client.post(BOARDS, headers=owner["headers"], json={"workspace_id": ws_id}).json()["id"]


def _close_code(ws) -> int:
    with pytest.raises(WebSocketDisconnect) as exc:
        ws.receive_bytes()
    return exc.value.code


def _wait_until_closed(board_id: str, timeout: float = 5.0) -> None:
    deadline = time.monotonic() + timeout
    while uuid.UUID(board_id) in room_manager.rooms:
        assert time.monotonic() < deadline, "room was not compacted/closed in time"
        time.sleep(0.05)


@pytest.fixture
def fast_rooms(monkeypatch):
    monkeypatch.setattr(settings, "REALTIME_ROOM_GRACE_SECONDS", 0.0)
    monkeypatch.setattr(settings, "REALTIME_FLUSH_INTERVAL_SECONDS", 0.05)


# ==== tickets & handshake ====================================================

def test_ticket_contains_role_and_ws_url(client, outbox):
    owner = register(client)
    board_id = _board(client, owner)
    body = _ticket(client, owner["headers"], board_id)
    assert body["role"] == "editor" and body["expires_in"] == 60
    assert body["ws_url"] == "ws://localhost:8000/core/api/v1/client/boards"


def test_bad_replayed_and_foreign_tickets_close_4401(client, outbox):
    owner = register(client)
    board_id, other_board = _board(client, owner), _board(client, owner)
    with client.websocket_connect(f"{BOARDS}/{board_id}/ws?ticket=garbage", headers=ORIGIN) as ws:
        assert _close_code(ws) == 4401
    ticket = _ticket(client, owner["headers"], board_id)["ticket"]
    with client.websocket_connect(f"{BOARDS}/{other_board}/ws?ticket={ticket}", headers=ORIGIN) as ws:
        assert _close_code(ws) == 4401  # bound to a different board
    with client.websocket_connect(f"{BOARDS}/{board_id}/ws?ticket={ticket}", headers=ORIGIN) as ws:
        YClient(ws).handshake()
    with client.websocket_connect(f"{BOARDS}/{board_id}/ws?ticket={ticket}", headers=ORIGIN) as ws:
        assert _close_code(ws) == 4401  # single use


def test_foreign_origin_is_refused(client, outbox):
    owner = register(client)
    board_id = _board(client, owner)
    with _connect(client, owner["headers"], board_id, origin={"origin": "https://evil.example"}) as ws:
        assert _close_code(ws) == 4403


def test_outsider_cannot_get_a_ticket(client, outbox):
    owner, outsider = register(client), register(client)
    board_id = _board(client, owner)
    res = client.post(f"{BOARDS}/{board_id}/realtime-ticket", headers=outsider["headers"])
    assert res.status_code == 404


# ==== sync & persistence =====================================================

def test_two_clients_sync_and_content_survives_room_close(client, outbox, fast_rooms):
    owner = register(client)
    board_id = _board(client, owner)
    with _connect(client, owner["headers"], board_id) as ws_a, \
            _connect(client, owner["headers"], board_id) as ws_b:
        a, b = YClient(ws_a).handshake(), YClient(ws_b).handshake()
        a.set("rect-1", {"type": "rectangle", "x": 10, "y": 20})
        b.receive_until(lambda m: m[:2] == b"\x00\x02")
        assert b.layers["rect-1"]["x"] == 10
        b.set("note-1", {"type": "note", "text": "héllo"})
        a.receive_until(lambda m: m[:2] == b"\x00\x02")
        assert a.layers["note-1"]["text"] == "héllo"

    _wait_until_closed(board_id)  # flushed + compacted into board_documents
    with _connect(client, owner["headers"], board_id) as ws_c:
        c = YClient(ws_c).handshake()  # fresh room loaded from Postgres
        assert set(c.layers.keys()) == {"rect-1", "note-1"}


def test_viewer_updates_are_dropped(client, outbox, fast_rooms):
    owner, viewer = register(client), register(client)
    board_id = _board(client, owner)
    # A real board-level viewer: a guest who joined through a viewer share link (M3).
    link = client.post(f"{BOARDS}/{board_id}/share-links", headers=owner["headers"],
                       json={"role": "viewer"}).json()
    client.post(f"/core/api/v1/client/share-links/{link['url'].rsplit('/', 1)[1]}/join",
                headers=viewer["headers"])

    assert _ticket(client, viewer["headers"], board_id)["role"] == "viewer"
    with _connect(client, owner["headers"], board_id) as ws_o:
        o = YClient(ws_o).handshake()
        o.set("owned", 1)
        with _connect(client, viewer["headers"], board_id) as ws_v:
            v = YClient(ws_v).handshake()
            assert v.layers["owned"] == 1  # viewers can read
            v.set("vandalism", 1)
    _wait_until_closed(board_id)
    with _connect(client, owner["headers"], board_id) as ws:
        assert set(YClient(ws).handshake().layers.keys()) == {"owned"}


# ==== presence ===============================================================

def test_presence_identity_is_verified_and_cleared_on_leave(client, outbox):
    alice, mallory = register(client, name="Alice Real"), register(client, name="Mallory")
    board_id = _board(client, alice)
    ws_id = client.get(WORKSPACES, headers=alice["headers"]).json()["data"][0]["id"]
    invite = client.post(f"{WORKSPACES}/{ws_id}/invites", headers=alice["headers"],
                         json={"emails": [mallory["user"]["email"]]}).json()[0]
    client.post(f"{INVITES}/{invite['invite_url'].rsplit('/', 1)[1]}/accept", headers=mallory["headers"])

    with _connect(client, alice["headers"], board_id) as ws_a:
        a = YClient(ws_a).handshake()
        with _connect(client, mallory["headers"], board_id) as ws_m:
            YClient(ws_m).handshake().send_presence(
                4242, 1, {"user": {"name": "Alice Real", "color": "#f00"}, "cursor": {"x": 1, "y": 2}})
            a.receive_until(lambda m: m[0] == 1)
            (entry,) = a.awareness
            state = json.loads(entry.state)
            assert state["user"] == {"name": "Mallory", "color": "#f00", "id": mallory["user"]["id"]}
            assert state["cursor"] == {"x": 1, "y": 2}
            # Disconnect explicitly (a real websocket.disconnect, like a browser closing). Leaving
            # the `with` instead lets the test client cancel the app task mid-cleanup (flaky).
            ws_m.close()
            a.receive_until(lambda m: m[0] == 1)  # Mallory left → null state broadcast
            assert a.awareness == [yprotocol.AwarenessEntry(4242, 2, "null")]


def test_awareness_encoding_uses_utf8_byte_lengths():
    entry = yprotocol.AwarenessEntry(7, 3, json.dumps({"user": {"name": "Zoë 日本"}}, ensure_ascii=False))
    assert yprotocol.parse_awareness(yprotocol.encode_awareness([entry])) == [entry]


# ==== access changes =========================================================

def test_deleting_board_disconnects_with_4404(client, outbox):
    owner = register(client)
    board_id = _board(client, owner)
    with _connect(client, owner["headers"], board_id) as ws:
        YClient(ws).handshake()
        assert client.delete(f"{BOARDS}/{board_id}", headers=owner["headers"]).status_code == 200
        assert _close_code(ws) == 4404


def test_removed_member_is_disconnected_with_4403(client, outbox):
    owner, member = register(client), register(client)
    board_id = _board(client, owner)
    ws_id = client.get(WORKSPACES, headers=owner["headers"]).json()["data"][0]["id"]
    invite = client.post(f"{WORKSPACES}/{ws_id}/invites", headers=owner["headers"],
                         json={"emails": [member["user"]["email"]]}).json()[0]
    client.post(f"{INVITES}/{invite['invite_url'].rsplit('/', 1)[1]}/accept", headers=member["headers"])
    with _connect(client, member["headers"], board_id) as ws:
        YClient(ws).handshake()
        res = client.delete(f"{WORKSPACES}/{ws_id}/members/{member['user']['id']}", headers=owner["headers"])
        assert res.status_code == 200
        assert _close_code(ws) == 4403


def test_oversized_message_closes_4413(client, outbox, monkeypatch):
    owner = register(client)
    board_id = _board(client, owner)
    monkeypatch.setattr(settings, "REALTIME_MAX_MESSAGE_BYTES", 64)
    with _connect(client, owner["headers"], board_id) as ws:
        y = YClient(ws).handshake()
        y.set("big", "x" * 500)
        assert _close_code(ws) == 4413


def test_duplicate_copies_live_content(client, outbox, fast_rooms):
    owner = register(client)
    board_id = _board(client, owner)
    with _connect(client, owner["headers"], board_id) as ws:
        y = YClient(ws).handshake()
        y.set("shape", {"type": "ellipse"})
        y.ws.send_bytes(create_sync_message(y.doc))  # round-trip so the server has applied it
        y.receive_until(lambda m: m[:2] == b"\x00\x01")
        copy = client.post(f"{BOARDS}/{board_id}/duplicate", headers=owner["headers"]).json()
    with _connect(client, owner["headers"], copy["id"]) as ws:
        assert YClient(ws).handshake().layers["shape"] == {"type": "ellipse"}


# ==== jobs ===================================================================

def test_compaction_job_folds_orphaned_updates(client, outbox):
    """Leftover log rows (e.g. after a crash) are folded into the snapshot by the job."""
    from pycrdt import Doc as YDoc

    from src.apps.core.models.board_document_model import (
        BoardDocumentModel,
        BoardDocumentUpdateModel,
    )
    from src.services.realtime.document_store import DocumentStore
    from src.services.realtime.realtime_scheduler import RealtimeScheduler

    owner = register(client)
    board_id = uuid.UUID(_board(client, owner))
    doc = YDoc()
    layers = doc.get("layers", type=Map)
    updates = []
    for i in range(3):
        before = doc.get_state()
        layers[f"k{i}"] = i
        updates.append(doc.get_update(before))

    async def scenario():
        await DocumentStore.append(board_id, updates)  # rows with no live room
        await RealtimeScheduler.compact_idle_documents()
        rows = await BoardDocumentUpdateModel.filter(board_id=board_id).count()
        snapshot = await BoardDocumentModel.get(board_id=board_id)
        check = YDoc()
        check.apply_update(bytes(snapshot.snapshot))
        return rows, dict(check.get("layers", type=Map))

    rows, content = client.portal.call(scenario)  # run on the app's event loop / DB connection
    assert rows == 0
    assert content == {"k0": 0, "k1": 1, "k2": 2}


def test_lone_client_gets_its_own_awareness_back(client, outbox):
    """The echo is y-websocket's keep-alive: a client that hears nothing for 30 s reconnects."""
    me = register(client, name="Solo Sam")
    board_id = _board(client, me)
    with _connect(client, me["headers"], board_id) as ws:
        solo = YClient(ws).handshake()
        solo.send_presence(77, 1, {"user": {"name": "Not me", "color": "#0f0"}, "cursor": None})
        solo.receive_until(lambda m: m[0] == 1)
        (entry,) = solo.awareness
        assert entry.client_id == 77
        assert json.loads(entry.state)["user"] == {"name": "Solo Sam", "color": "#0f0", "id": me["user"]["id"]}
