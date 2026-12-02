"""
Board version history (ADR-029). Editors only: list versions, save a named version or a restore
point, and download a version's Yjs state.

Restore itself happens in the editor's browser as a normal live edit (the client loads the
version's state and rewrites the board in one undoable transaction), so nobody is disconnected.
The client saves a `restore` version first, so the board as it was can always be got back.
"""
from uuid import UUID

from fastapi import HTTPException, Request, Response, status

from src.apps.core.models.board_version_model import BoardVersionModel
from src.apps.core.models.core_enum import BoardRole, VersionKind
from src.apps.users.models.user_enum import ActivityAction
from src.schemas.core.version_schemas import (
    CreateVersionSchema,
    VersionListSchema,
    VersionSchema,
    VersionUserSchema,
)
from src.schemas.shared.base import ErrorCodes
from src.services.access.access_service import BoardAccessService
from src.services.activity.activity_service import ActivityService
from src.services.realtime.document_store import DocumentStore
from src.services.realtime.room_manager import room_manager
from src.services.realtime.version_store import EMPTY_STATE, VersionStore

MAX_LISTED = 200  # auto versions are capped at VERSION_AUTO_KEEP; named ones rarely run this high


def _schema(v: BoardVersionModel) -> VersionSchema:
    user = v.created_by
    return VersionSchema(
        id=v.id, kind=v.kind, name=v.name, created_at=v.created_at, size_bytes=v.size_bytes,
        created_by=VersionUserSchema(id=user.id, full_name=user.full_name) if user else None,
    )


class VersionController:

    @staticmethod
    async def list_versions(auth, board_id: UUID) -> VersionListSchema:
        await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        versions = await BoardVersionModel.filter(board_id=board_id).order_by("-created_at") \
            .limit(MAX_LISTED).prefetch_related("created_by")
        return VersionListSchema(data=[_schema(v) for v in versions])

    @staticmethod
    async def create_version(auth, board_id: UUID, body: CreateVersionSchema,
                             request: Request) -> VersionSchema:
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        # The open room is newer than Postgres (edits are flushed every second); use it if live.
        state = room_manager.live_state(board.id)
        if state is None:
            state = (await DocumentStore.load(board.id)).state or EMPTY_STATE
        else:
            room_manager.mark_versioned(board.id)  # no auto-save needed until new edits
        version = await VersionStore.create(board.id, VersionKind(body.kind), state,
                                            name=body.name, user_id=auth.user_id)
        await ActivityService.log(auth.user_id, ActivityAction.CREATE, "board_version", version.id,
                                  body.name, metadata={"board_id": str(board.id),
                                                       "kind": body.kind}, request=request)
        await version.fetch_related("created_by")
        return _schema(version)

    @staticmethod
    async def version_state(auth, board_id: UUID, version_id: UUID) -> Response:
        await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        version = await BoardVersionModel.get_or_none(id=version_id, board_id=board_id)
        if version is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Version not found",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
        # Versions never change: the browser may keep it (private: it's board content).
        return Response(content=bytes(version.state), media_type="application/octet-stream",
                        headers={"Cache-Control": "private, max-age=86400"})
