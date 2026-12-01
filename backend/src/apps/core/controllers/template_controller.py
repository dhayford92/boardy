"""
Board templates (ADR-019): built-in templates (code) + workspace templates (board_templates).

- GET    /templates?workspace_id         list both (workspace member)
- POST   /boards/{id}/save-as-template   snapshot a board into a workspace template (editor who is
                                         a workspace member); its images are copied with it (ADR-021)
- DELETE /templates/{id}                 creator or workspace admin
- POST   /boards {template_id}           (BoardController) starts the new board from a template
"""
import logging
import uuid
from uuid import UUID

from fastapi import HTTPException, Request, status
from tortoise.transactions import in_transaction

from src.apps.core.controllers.thumbnail_controller import thumbnail_key
from src.apps.core.models.asset_model import AssetModel
from src.apps.core.models.board_model import BoardModel
from src.apps.core.models.board_template_model import BoardTemplateAssetModel, BoardTemplateModel
from src.apps.core.models.core_enum import BoardRole, WorkspaceRole
from src.apps.users.models.user_enum import ActivityAction
from src.schemas.core.template_schemas import (
    SaveAsTemplateSchema,
    SavedTemplateSchema,
    SystemTemplateSchema,
    TemplateAuthorSchema,
    TemplateListSchema,
    WorkspaceTemplateSchema,
)
from src.schemas.shared.base import ErrorCodes
from src.schemas.shared.responses import SuccessResponse
from src.services.access.access_service import (
    WORKSPACE_ROLE_RANK,
    BoardAccessService,
    WorkspaceAccessService,
)
from src.services.activity.activity_service import ActivityService
from src.services.boards.board_copy import (
    ImageSource,
    board_asset_resolver,
    board_asset_rows,
    copy_images,
    discard_prefix,
    layer_count,
)
from src.services.realtime.document_store import DocumentStore
from src.services.realtime.room_manager import room_manager
from src.services.storage.storage_service import storage_service
from src.services.templates.template_docs import (
    SYSTEM_BY_ID,
    SYSTEM_TEMPLATES,
    system_state,
)

logger = logging.getLogger(__name__)

MAX_LISTED = 200


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, detail="Template not found",
                         headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})


def _template_key(workspace_id: UUID, template_id: UUID) -> str:
    return f"templates/{workspace_id}/{template_id}.png"


def _assets_prefix(workspace_id: UUID, template_id: UUID) -> str:
    """Where a template's image copies live (deleted with the template or the workspace)."""
    return f"templates/{workspace_id}/{template_id}/"


def _can_delete(t: BoardTemplateModel, user_id: UUID, role: WorkspaceRole) -> bool:
    return t.created_by_id == user_id or WORKSPACE_ROLE_RANK[role] >= WORKSPACE_ROLE_RANK[WorkspaceRole.ADMIN]


def _row(t: BoardTemplateModel, user_id: UUID, role: WorkspaceRole) -> dict:
    return {
        "id": t.id, "title": t.title, "created_at": t.created_at, "layer_count": t.layer_count,
        "created_by": TemplateAuthorSchema(id=t.created_by.id, full_name=t.created_by.full_name),
        "thumbnail_url": storage_service.read_url(t.thumbnail_key) if t.thumbnail_key else None,
        "can_delete": _can_delete(t, user_id, role),
    }


class TemplateController:

    @staticmethod
    async def list_templates(auth, workspace_id: UUID) -> TemplateListSchema:
        _, membership = await WorkspaceAccessService.require_member(workspace_id, auth.user_id)
        rows = await BoardTemplateModel.filter(workspace_id=workspace_id, deleted_at=None) \
            .order_by("-created_at").limit(MAX_LISTED).prefetch_related("created_by")
        return TemplateListSchema(
            system=[SystemTemplateSchema(id=t.id, title=t.title, description=t.description,
                                         layers=t.layers) for t in SYSTEM_TEMPLATES],
            workspace=[WorkspaceTemplateSchema(**_row(t, auth.user_id, membership.role)) for t in rows],
        )

    @staticmethod
    async def save_as_template(auth, board_id: UUID, body: SaveAsTemplateSchema,
                               request: Request) -> SavedTemplateSchema:
        board, _, membership = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        if membership is None:  # board-only guests can't copy content into the workspace
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                detail="Only workspace members can save templates",
                                headers={"X-Error-Code": ErrorCodes.AUTH_FORBIDDEN})
        await room_manager.flush_board(board.id)  # include the last second of live edits
        loaded = await DocumentStore.load(board.id)

        # Images come along as template-owned copies (ADR-021). Any the caller may not copy
        # (or that are gone) are dropped, so the template never holds a broken reference.
        template_id = uuid.uuid4()
        prefix = _assets_prefix(board.workspace_id, template_id)
        copied = await copy_images(loaded.state, board_asset_resolver(board.id, auth.user_id),
                                   lambda new_id, ext: f"{prefix}{new_id}.{ext}", drop_unavailable=True)
        count = layer_count(copied.state)
        if count == 0:
            await discard_prefix(prefix)
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                detail="There's nothing on this board to save as a template",
                                headers={"X-Error-Code": ErrorCodes.INVALID_INPUT})
        try:
            async with in_transaction():
                template = await BoardTemplateModel.create(
                    id=template_id, workspace_id=board.workspace_id, created_by_id=auth.user_id,
                    title=body.title or board.title, snapshot=copied.state, layer_count=count)
                if copied.images:
                    await BoardTemplateAssetModel.bulk_create([
                        BoardTemplateAssetModel(
                            id=i.id, template_id=template_id, storage_key=i.storage_key,
                            content_type=i.source.content_type, size_bytes=i.source.size_bytes,
                            width=i.source.width, height=i.source.height)
                        for i in copied.images])
        except Exception:
            await discard_prefix(prefix)
            raise

        # The board's preview matches the template unless images had to be dropped.
        if board.thumbnail_key and not copied.unavailable:
            key = _template_key(board.workspace_id, template.id)
            if await storage_service.copy(board.thumbnail_key, key):
                template.thumbnail_key = key
                await template.save(update_fields=["thumbnail_key"])
        await ActivityService.log(auth.user_id, ActivityAction.CREATE, "board_template", template.id,
                                  template.title, metadata={"from_board": str(board.id),
                                                            "images": len(copied.images)}, request=request)
        await template.fetch_related("created_by")
        return SavedTemplateSchema(**_row(template, auth.user_id, membership.role),
                                   images_removed=copied.unavailable)

    @staticmethod
    async def delete_template(auth, template_id: UUID, request: Request) -> SuccessResponse:
        template = await BoardTemplateModel.get_or_none(id=template_id, deleted_at=None)
        if template is None:
            raise _not_found()
        try:
            _, membership = await WorkspaceAccessService.require_member(template.workspace_id, auth.user_id)
        except HTTPException:
            raise _not_found() from None
        if not _can_delete(template, auth.user_id, membership.role):
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                detail="Only the template's creator or a workspace admin can delete it",
                                headers={"X-Error-Code": ErrorCodes.AUTH_FORBIDDEN})
        if template.thumbnail_key:
            await storage_service.delete(template.thumbnail_key)
        await discard_prefix(_assets_prefix(template.workspace_id, template.id))
        await template.delete()  # cascades to board_template_assets
        await ActivityService.log(auth.user_id, ActivityAction.DELETE, "board_template", template_id,
                                  template.title, request=request)
        return SuccessResponse(message="Template deleted")

    # ==== used by BoardController.create_board ================================

    @staticmethod
    async def materialize(template_id: str, workspace_id: UUID, board_id: UUID,
                          user_id: UUID) -> tuple[bytes, BoardTemplateModel | None, list[AssetModel]]:
        """The new board's first document state, the workspace template (None for built-ins),
        and unsaved `assets` rows for the template's images, already copied to the board's
        prefix (ADR-021). 404 for unknown ids and other workspaces' templates."""
        if template_id.startswith("system:"):
            if template_id not in SYSTEM_BY_ID:
                raise _not_found()
            return system_state(template_id), None, []
        try:
            tid = UUID(template_id)
        except ValueError:
            raise _not_found() from None
        template = await BoardTemplateModel.get_or_none(id=tid, workspace_id=workspace_id, deleted_at=None)
        if template is None:
            raise _not_found()

        async def resolve(asset_id: str) -> ImageSource | None:
            try:
                row = await BoardTemplateAssetModel.get_or_none(id=UUID(asset_id), template_id=template.id)
            except ValueError:
                return None
            return ImageSource(row.storage_key, row.content_type, row.size_bytes, row.width, row.height) \
                if row else None

        copied = await copy_images(bytes(template.snapshot), resolve,
                                   lambda new_id, ext: f"{board_id}/{new_id}.{ext}")
        return copied.state, template, board_asset_rows(copied.images, board_id, user_id)

    @staticmethod
    async def copy_preview(template: BoardTemplateModel | None, board: BoardModel) -> None:
        """Best effort: start the new board with the template's preview."""
        if template is None or not template.thumbnail_key:
            return
        key = thumbnail_key(board.id, uuid.uuid4())
        if await storage_service.copy(template.thumbnail_key, key):
            await BoardModel.filter(id=board.id).update(thumbnail_key=key)
            board.thumbnail_key = key
