"""
APScheduler jobs for board documents (docs/ARCHITECTURE.md section 10).
Each job owns its error handling: one bad board must not stop the run or the scheduler.
"""
import logging
from datetime import UTC, datetime, timedelta

from tortoise.expressions import Q

from configs.settings import settings
from src.apps.core.models.asset_model import AssetModel
from src.apps.core.models.board_document_model import BoardDocumentUpdateModel
from src.apps.core.models.board_model import BoardModel
from src.apps.core.models.core_enum import AssetStatus
from src.apps.core.models.workspace_model import WorkspaceModel
from src.services.realtime.document_store import DocumentStore
from src.services.realtime.room_manager import room_manager
from src.services.storage.storage_service import storage_service

logger = logging.getLogger(__name__)

COMPACT_BATCH = 100


class RealtimeScheduler:
    @staticmethod
    async def purge_pending_assets() -> None:
        """Delete uploads that were never completed (presigned URL issued, never verified)."""
        cutoff = datetime.now(UTC) - timedelta(hours=24)
        try:
            stale = await AssetModel.filter(status=AssetStatus.PENDING, created_at__lt=cutoff)
            for asset in stale:
                await storage_service.delete(asset.storage_key)  # may not exist: harmless
                await asset.delete()
            if stale:
                logger.info("Purged %d abandoned uploads", len(stale))
        except Exception:  # noqa: BLE001
            logger.exception("Pending asset purge failed")

    @staticmethod
    async def compact_idle_documents() -> None:
        """Fold leftover update rows into snapshots for boards with no live room (live rooms
        compact themselves when they close). Leftovers mean a crash or a forced shutdown."""
        # order_by replaces the model's default ordering (created_at): Postgres rejects
        # SELECT DISTINCT board_id ... ORDER BY created_at.
        board_ids = await BoardDocumentUpdateModel.all().distinct().order_by("board_id") \
            .limit(COMPACT_BATCH).values_list("board_id", flat=True)
        for board_id in board_ids:
            if board_id in room_manager.rooms:
                continue
            try:
                loaded = await DocumentStore.load(board_id)
                if loaded.state:
                    await DocumentStore.compact(board_id, loaded.state, loaded.update_ids)
            except Exception:  # noqa: BLE001
                logger.exception("Compaction failed for board %s", board_id)

    @staticmethod
    async def purge_deleted_boards() -> None:
        """Hard-delete boards/workspaces soft-deleted more than BOARD_PURGE_AFTER_DAYS ago.
        FK cascades remove documents, update logs, favourites, members and invites."""
        cutoff = datetime.now(UTC) - timedelta(days=settings.BOARD_PURGE_AFTER_DAYS)
        doomed = Q(deleted_at__lt=cutoff) | Q(workspace__deleted_at__lt=cutoff)
        try:
            board_ids = await BoardModel.filter(doomed).values_list("id", flat=True)
            # Storage objects first: the FK cascade only removes rows, not files in the bucket.
            # Every object of a board lives under `{board_id}/` (assets, thumbnails, and
            # uploads that were never completed), so one prefix delete covers them all.
            for board_id in board_ids:
                await storage_service.delete_prefix(f"{board_id}/")
            boards = await BoardModel.filter(id__in=board_ids).delete() if board_ids else 0
            # Template previews live under templates/{workspace_id}/ (ADR-019).
            for workspace_id in await WorkspaceModel.filter(deleted_at__lt=cutoff).values_list("id", flat=True):
                await storage_service.delete_prefix(f"templates/{workspace_id}/")
            workspaces = await WorkspaceModel.filter(deleted_at__lt=cutoff).delete()
            if boards or workspaces:
                logger.info("Purged %d boards and %d workspaces", boards, workspaces)
        except Exception:  # noqa: BLE001
            logger.exception("Board purge failed")
