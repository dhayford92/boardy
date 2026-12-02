"""
Postgres persistence for board versions (ADR-029). Plain async functions: the room manager calls
them for auto-saves, the version controller for named versions and restore points.
"""
import logging
from uuid import UUID

from pycrdt import Doc

from configs.settings import settings
from src.apps.core.models.board_version_model import BoardVersionModel
from src.apps.core.models.core_enum import VersionKind

logger = logging.getLogger(__name__)

EMPTY_STATE = Doc().get_update()  # a board that was never edited


class VersionStore:
    @staticmethod
    async def create(board_id: UUID, kind: VersionKind, state: bytes, name: str | None = None,
                     user_id: UUID | None = None) -> BoardVersionModel:
        version = await BoardVersionModel.create(
            board_id=board_id, kind=kind, state=state, size_bytes=len(state), name=name,
            created_by_id=user_id)
        if kind == VersionKind.AUTO:
            await VersionStore.prune(board_id)
        return version

    @staticmethod
    async def prune(board_id: UUID) -> None:
        """Keep the newest VERSION_AUTO_KEEP auto versions; named and restore points stay."""
        stale = await BoardVersionModel.filter(board_id=board_id, kind=VersionKind.AUTO) \
            .order_by("-created_at").offset(settings.VERSION_AUTO_KEEP).values_list("id", flat=True)
        if stale:
            await BoardVersionModel.filter(id__in=stale).delete()

    @staticmethod
    async def auto_save(board_id: UUID, state: bytes) -> None:
        """Best effort: a failed auto-save is logged, never raised into the realtime path."""
        try:
            await VersionStore.create(board_id, VersionKind.AUTO, state)
        except Exception:  # noqa: BLE001
            logger.exception("Auto-save of board %s failed", board_id)
