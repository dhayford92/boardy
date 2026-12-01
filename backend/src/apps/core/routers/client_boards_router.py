"""
Board routers. Final paths: /core/api/v1/client/boards/...
"""
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status

from configs.rate_limiting import RateLimitConfig, limiter
from src.apps.core.controllers.board_controller import BoardController
from src.apps.core.controllers.sharing_controller import SharingController
from src.apps.core.controllers.template_controller import TemplateController
from src.apps.core.controllers.thumbnail_controller import ThumbnailController
from src.libs.auth import CurrentVerifiedUser
from src.schemas.core.board_schemas import (
    BoardDetailSchema,
    BoardListSchema,
    CompleteThumbnailSchema,
    CreateBoardSchema,
    ThumbnailSchema,
    ThumbnailUploadSchema,
    UpdateBoardSchema,
)
from src.schemas.core.template_schemas import (
    SaveAsTemplateSchema,
    SavedTemplateSchema,
    TemplateListSchema,
)
from src.schemas.shared.base import PaginationParams
from src.schemas.shared.responses import SuccessResponse

router = APIRouter(prefix="/client/boards", tags=["Boards"])
template_router = APIRouter(prefix="/client/templates", tags=["Templates"])


@router.get("", response_model=BoardListSchema)
async def list_boards(
    auth: CurrentVerifiedUser,
    params: Annotated[PaginationParams, Depends()],
    workspace_id: UUID,
    search: Annotated[str | None, Query(max_length=120)] = None,
    favorites: bool = False,
):
    """Boards in a workspace I can see; optional title search and favourites filter."""
    return await BoardController.list_boards(auth, workspace_id, search, favorites, params)


@router.get("/shared-with-me", response_model=BoardListSchema)
async def shared_with_me(auth: CurrentVerifiedUser, params: Annotated[PaginationParams, Depends()]):
    """Boards shared with me outside my workspaces. Declared before /{board_id}."""
    return await SharingController.shared_with_me(auth, params)


@router.post("", response_model=BoardDetailSchema, status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def create_board(request: Request, auth: CurrentVerifiedUser, body: CreateBoardSchema):
    return await BoardController.create_board(auth, body, request)


@router.get("/{board_id}", response_model=BoardDetailSchema)
async def get_board(auth: CurrentVerifiedUser, board_id: UUID):
    return await BoardController.get_board(auth, board_id)


@router.patch("/{board_id}", response_model=BoardDetailSchema)
async def update_board(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                       body: UpdateBoardSchema):
    """Rename (editor) or change visibility (creator / workspace admin)."""
    return await BoardController.update_board(auth, board_id, body, request)


@router.delete("/{board_id}", response_model=SuccessResponse)
async def delete_board(request: Request, auth: CurrentVerifiedUser, board_id: UUID):
    """Soft-delete (creator / workspace admin)."""
    return await BoardController.delete_board(auth, board_id, request)


@router.post("/{board_id}/duplicate", response_model=BoardDetailSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def duplicate_board(request: Request, auth: CurrentVerifiedUser, board_id: UUID):
    return await BoardController.duplicate_board(auth, board_id, request)


@router.post("/{board_id}/favorite", response_model=SuccessResponse)
async def favorite_board(auth: CurrentVerifiedUser, board_id: UUID):
    return await BoardController.set_favorite(auth, board_id, favorite=True)


@router.delete("/{board_id}/favorite", response_model=SuccessResponse)
async def unfavorite_board(auth: CurrentVerifiedUser, board_id: UUID):
    return await BoardController.set_favorite(auth, board_id, favorite=False)


@router.post("/{board_id}/thumbnail", response_model=ThumbnailUploadSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.THUMBNAIL_UPLOAD)
async def create_thumbnail_upload(request: Request, auth: CurrentVerifiedUser, board_id: UUID):
    """Presigned PUT for the board's preview PNG (editor)."""
    return await ThumbnailController.create_upload(auth, board_id)


@router.post("/{board_id}/thumbnail/complete", response_model=ThumbnailSchema)
async def complete_thumbnail_upload(auth: CurrentVerifiedUser, board_id: UUID,
                                    body: CompleteThumbnailSchema):
    """Verify the uploaded PNG and make it the board's preview (editor)."""
    return await ThumbnailController.complete(auth, board_id, body)


# ==== templates (ADR-019) =====================================================

@router.post("/{board_id}/save-as-template", response_model=SavedTemplateSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def save_as_template(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                           body: SaveAsTemplateSchema):
    """Copy the board into a workspace template (editor + workspace member). Images are left out."""
    return await TemplateController.save_as_template(auth, board_id, body, request)


@template_router.get("", response_model=TemplateListSchema)
async def list_templates(auth: CurrentVerifiedUser, workspace_id: UUID):
    """Built-in templates + this workspace's templates (member)."""
    return await TemplateController.list_templates(auth, workspace_id)


@template_router.delete("/{template_id}", response_model=SuccessResponse)
async def delete_template(request: Request, auth: CurrentVerifiedUser, template_id: UUID):
    """Delete a workspace template (its creator or a workspace admin)."""
    return await TemplateController.delete_template(auth, template_id, request)
