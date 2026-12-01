"""
Boards: list/search/favourites, CRUD, duplicate (copies the Yjs document).
Authorization via BoardAccessService; access changes are pushed to open sockets.
"""
import logging
import uuid
from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException, Request, status
from tortoise.expressions import Q
from tortoise.transactions import in_transaction

from src.apps.core.controllers.template_controller import TemplateController
from src.apps.core.controllers.thumbnail_controller import ThumbnailController, thumbnail_url
from src.apps.core.models.asset_model import AssetModel
from src.apps.core.models.board_document_model import BoardDocumentModel
from src.apps.core.models.board_favorite_model import BoardFavoriteModel
from src.apps.core.models.board_model import BoardModel
from src.apps.core.models.core_enum import BoardRole, BoardVisibility, WorkspaceRole
from src.apps.users.models.user_enum import ActivityAction
from src.schemas.core.board_schemas import (
    BoardAuthorSchema,
    BoardDetailSchema,
    BoardListSchema,
    BoardTableSchema,
    CreateBoardSchema,
    UpdateBoardSchema,
)
from src.schemas.shared.base import ErrorCodes, PaginationParams
from src.schemas.shared.responses import SuccessResponse
from src.services.access.access_service import BoardAccessService, WorkspaceAccessService
from src.services.activity.activity_service import ActivityService
from src.services.boards.board_copy import BoardCopier
from src.services.realtime.room_manager import room_manager

logger = logging.getLogger(__name__)


def _row(board: BoardModel, role: BoardRole, is_favorite: bool) -> dict:
    return {
        "id": board.id, "workspace_id": board.workspace_id, "title": board.title,
        "visibility": board.visibility, "thumbnail_url": thumbnail_url(board.thumbnail_key),
        "author": BoardAuthorSchema(id=board.created_by.id, full_name=board.created_by.full_name),
        "is_favorite": is_favorite, "role": role,
        "created_at": board.created_at, "updated_at": board.updated_at,
    }


async def _detail(board: BoardModel, role: BoardRole, user_id: UUID) -> BoardDetailSchema:
    await board.fetch_related("created_by", "workspace")
    is_favorite = await BoardFavoriteModel.exists(user_id=user_id, board_id=board.id)
    return BoardDetailSchema(
        **_row(board, role, is_favorite),
        workspace_name=board.workspace.name,
        workspace_slug=board.workspace.slug
    )


def _forbidden(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, detail=detail,
                         headers={"X-Error-Code": ErrorCodes.AUTH_FORBIDDEN})


class BoardController:

    @staticmethod
    async def list_boards(
        auth, workspace_id: UUID, 
        search: str | None, 
        favorites: bool,
        params: PaginationParams
    ) -> BoardListSchema:
        _, membership = await WorkspaceAccessService.require_member(workspace_id, auth.user_id)
        query = BoardModel.filter(workspace_id=workspace_id, deleted_at=None)
        if membership.role == WorkspaceRole.MEMBER:  # owners/admins see private boards too
            query = query.filter(
                Q(visibility=BoardVisibility.WORKSPACE) | Q(created_by_id=auth.user_id)
            )
        if search and search.strip():
            # icontains -> UPPER(CAST(title AS VARCHAR)) LIKE ..., served by idx_boards_title_trgm
            query = query.filter(title__icontains=search.strip()[:120])
        if favorites:
            query = query.filter(favorited_by__user_id=auth.user_id)
        total = await query.count()
        boards = await query.order_by("-created_at").offset(params.offset).limit(params.limit) \
            .prefetch_related("created_by")
        favorite_ids = set(await BoardFavoriteModel.filter(
            user_id=auth.user_id, board_id__in=[b.id for b in boards],
        ).values_list("board_id", flat=True)) if boards else set()
        data = []
        for b in boards:
            role = BoardAccessService.effective_role(b, auth.user_id, membership)
            data.append(BoardTableSchema(**_row(b, role, b.id in favorite_ids)))
        return BoardListSchema(
            data=data, 
            current_page=params.page, 
            page_limit=params.limit,
            total_count=total
        )
    

    @staticmethod
    async def create_board(auth, body: CreateBoardSchema, request: Request) -> BoardDetailSchema:
        await WorkspaceAccessService.require_member(body.workspace_id, auth.user_id)
        board_id = uuid.uuid4()
        state, template, asset_rows = None, None, []
        if body.template_id:
            # Template images become this board's own assets (ADR-021): storage first.
            state, template, asset_rows = await TemplateController.materialize(
                body.template_id, body.workspace_id, board_id, auth.user_id)
        try:
            async with in_transaction():
                board = await BoardModel.create(
                    id=board_id,
                    workspace_id=body.workspace_id,
                    created_by_id=auth.user_id,
                    title=body.title,
                    visibility=body.visibility
                )
                if state:
                    await BoardDocumentModel.create(board=board, snapshot=state, snapshot_version=1,
                                                    compacted_at=datetime.now(UTC))
                if asset_rows:
                    await AssetModel.bulk_create(asset_rows)
                await ActivityService.log(
                    auth.user_id, ActivityAction.CREATE, "board", board.id, board.title,
                    metadata={"template": body.template_id} if body.template_id else None,
                    request=request
                )
        except Exception:
            if asset_rows:
                await BoardCopier.discard(board_id)
            raise
        await TemplateController.copy_preview(template, board)  # storage call: outside the tx
        return await _detail(board, BoardRole.EDITOR, auth.user_id)

    @staticmethod
    async def get_board(auth, board_id: UUID) -> BoardDetailSchema:
        board, role, _ = await BoardAccessService.require(board_id, auth.user_id)
        return await _detail(board, role, auth.user_id)


    @staticmethod
    async def update_board(
        auth, board_id: UUID, 
        body: UpdateBoardSchema,
        request: Request
    ) -> BoardDetailSchema:
    # Update board
        board, role, membership = await BoardAccessService.require(
            board_id, auth.user_id, BoardRole.EDITOR)
        changes = body.model_dump(exclude_unset=True, exclude_none=True)
        if "visibility" in changes and not BoardAccessService.can_manage(
            board, auth.user_id, membership
        ):
            raise _forbidden("Only the board's creator or a workspace admin can change visibility")
        if changes:
            board.update_from_dict(changes)
            await board.save()
            await ActivityService.log(
                auth.user_id, ActivityAction.UPDATE, "board", board.id,
                board.title, metadata={"fields": sorted(changes)},
                request=request
                )
            if "visibility" in changes:
                await room_manager.revalidate_board(board.id)
        return await _detail(board, role, auth.user_id)


    @staticmethod
    async def delete_board(auth, board_id: UUID, request: Request) -> SuccessResponse:
        board, _, membership = await BoardAccessService.require(board_id, auth.user_id)
        if not BoardAccessService.can_manage(board, auth.user_id, membership):
            raise _forbidden("Only the board's creator or a workspace admin can delete it")
        board.deleted_at = datetime.now(UTC)  # purged after 30 days (job lands with M2 docs)
        await board.save(update_fields=["deleted_at", "updated_at"])
        await ActivityService.log(auth.user_id, ActivityAction.DELETE, "board", board.id,
                                  board.title, request=request)
        await room_manager.close_board(board.id)
        return SuccessResponse(message="Board deleted")


    @staticmethod
    async def duplicate_board(auth, board_id: UUID, request: Request) -> BoardDetailSchema:
        board, _, membership = await BoardAccessService.require(board_id, auth.user_id)
        if membership is None:  # M3: board-only guests may view but not copy out
            raise _forbidden("Only workspace members can duplicate boards")
        title = f"{board.title} (copy)"
        if len(title) > 120:
            title = f"{board.title[:113]} (copy)"
        await room_manager.flush_board(board.id)  # include the last second of live edits
        # Images get their own copies (storage first, outside the transaction).
        copy_id = uuid.uuid4()
        prepared, asset_rows = await BoardCopier.prepare(board.id, copy_id, auth.user_id)
        try:
            async with in_transaction():
                copy = await BoardModel.create(
                    id=copy_id,
                    workspace_id=board.workspace_id,
                    created_by_id=auth.user_id, title=title,
                    visibility=board.visibility
                )
                if prepared.state:
                    await BoardDocumentModel.create(board=copy, snapshot=prepared.state,
                                                    snapshot_version=1, compacted_at=datetime.now(UTC))
                if asset_rows:
                    await AssetModel.bulk_create(asset_rows)
                await ActivityService.log(auth.user_id, ActivityAction.CREATE, "board", copy.id,
                                          copy.title, metadata={"duplicated_from": str(board.id),
                                                                "images_copied": len(asset_rows)},
                                          request=request)
        except Exception:
            await BoardCopier.discard(copy_id)
            raise
        if prepared.unavailable:
            logger.info("Duplicate %s: %d image layer(s) left uncopied", copy_id, prepared.unavailable)
        await ThumbnailController.copy_for_duplicate(board, copy)  # storage call: outside the tx
        return await _detail(copy, BoardRole.EDITOR, auth.user_id)

    @staticmethod
    async def set_favorite(auth, board_id: UUID, favorite: bool) -> SuccessResponse:
        """Idempotent: favouriting twice or un-favouriting a non-favourite is fine."""
        await BoardAccessService.require(board_id, auth.user_id)
        if favorite:
            await BoardFavoriteModel.get_or_create(user_id=auth.user_id, board_id=board_id)
            return SuccessResponse(message="Added to favourites")
        await BoardFavoriteModel.filter(user_id=auth.user_id, board_id=board_id).delete()
        return SuccessResponse(message="Removed from favourites")
