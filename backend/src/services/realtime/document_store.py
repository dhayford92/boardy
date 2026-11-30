"""
Postgres persistence for board documents: snapshot + append-only update log.
All functions are plain async; RoomManager and the compaction job call them.
"""
import logging
from datetime import UTC, datetime
from uuid import UUID

from pycrdt import merge_updates
from tortoise.transactions import in_transaction

from src.apps.core.models.board_document_model import BoardDocumentModel, BoardDocumentUpdateModel

logger = logging.getLogger(__name__)


class LoadedDocument:
    def __init__(self, state: bytes | None, update_ids: list[UUID]):
        self.state = state            # merged Yjs update, or None for a brand-new board
        self.update_ids = update_ids  # log rows folded into `state` (deletable on compaction)


class DocumentStore:
    @staticmethod
    async def load(board_id: UUID) -> LoadedDocument:
        snapshot = await BoardDocumentModel.get_or_none(board_id=board_id).values_list(
            "snapshot", flat=True)
        rows = await BoardDocumentUpdateModel.filter(board_id=board_id).values_list("id", "update")
        parts = ([bytes(snapshot)] if snapshot else []) + [bytes(u) for _, u in rows]
        state = merge_updates(*parts) if len(parts) > 1 else (parts[0] if parts else None)
        return LoadedDocument(state, [row_id for row_id, _ in rows])

    @staticmethod
    async def append(board_id: UUID, updates: list[bytes]) -> list[UUID]:
        """Persist live updates; returns the new row ids."""
        if not updates:
            return []
        rows = [BoardDocumentUpdateModel(board_id=board_id, update=u, size_bytes=len(u))
                for u in updates]
        await BoardDocumentUpdateModel.bulk_create(rows)
        return [r.id for r in rows]

    @staticmethod
    async def compact(board_id: UUID, state: bytes, folded_update_ids: list[UUID]) -> None:
        """Write `state` as the snapshot and delete exactly the log rows it already contains.
        Rows appended after `state` was taken are untouched (never lose an update)."""
        now = datetime.now(UTC)
        async with in_transaction():
            doc = await BoardDocumentModel.get_or_none(board_id=board_id)
            if doc is None:
                await BoardDocumentModel.create(board_id=board_id, snapshot=state,
                                                snapshot_version=1, compacted_at=now)
            else:
                doc.snapshot = state
                doc.snapshot_version += 1
                doc.compacted_at = now
                await doc.save(update_fields=["snapshot", "snapshot_version", "compacted_at",
                                              "updated_at"])
            if folded_update_ids:
                await BoardDocumentUpdateModel.filter(id__in=folded_update_ids).delete()

    @staticmethod
    async def copy(source_board_id: UUID, target_board_id: UUID) -> None:
        """Duplicate a board's content (used by 'duplicate board')."""
        loaded = await DocumentStore.load(source_board_id)
        if loaded.state:
            await BoardDocumentModel.create(board_id=target_board_id, snapshot=loaded.state,
                                            snapshot_version=1, compacted_at=datetime.now(UTC))
