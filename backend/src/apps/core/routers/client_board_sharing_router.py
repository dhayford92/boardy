"""
Board sharing + assets routers (M3). Final paths:
  /core/api/v1/client/boards/{board_id}/members[/{user_id}]
  /core/api/v1/client/boards/{board_id}/share-links[/{link_id}]
  /core/api/v1/client/share-links/{token}[/join]
  /core/api/v1/client/boards/{board_id}/assets
  /core/api/v1/client/assets/{asset_id}[/complete]
"""
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from configs.rate_limiting import RateLimitConfig, limiter
from src.apps.core.controllers.asset_controller import AssetController
from src.apps.core.controllers.sharing_controller import SharingController
from src.libs.auth import CurrentVerifiedUser
from src.schemas.core.board_schemas import BoardDetailSchema
from src.schemas.core.sharing_schemas import (
    AssetDetailSchema,
    AssetReadSchema,
    AssetUploadSchema,
    BoardMemberTableSchema,
    CompleteAssetSchema,
    CopiedAssetsSchema,
    CopyAssetsSchema,
    CreateAssetSchema,
    CreateShareLinkSchema,
    ShareLinkPreviewSchema,
    ShareLinkTableSchema,
    UpdateBoardMemberSchema,
)
from src.schemas.shared.base import PaginatedResponse, PaginationParams
from src.schemas.shared.responses import SuccessResponse

router = APIRouter(prefix="/client/boards", tags=["Board sharing"])
share_link_router = APIRouter(prefix="/client/share-links", tags=["Board sharing"])
asset_router = APIRouter(prefix="/client/assets", tags=["Assets"])

Pagination = Annotated[PaginationParams, Depends()]


# ==== members =================================================================

@router.get("/{board_id}/members", response_model=PaginatedResponse[BoardMemberTableSchema])
async def list_board_members(auth: CurrentVerifiedUser, board_id: UUID, params: Pagination):
    """People with explicit access (guests / raised roles)."""
    return await SharingController.list_members(auth, board_id, params)


@router.patch("/{board_id}/members/{user_id}", response_model=SuccessResponse)
async def update_board_member(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                              user_id: UUID, body: UpdateBoardMemberSchema):
    """Change a member's board role (editor)."""
    return await SharingController.update_member(auth, board_id, user_id, body, request)


@router.delete("/{board_id}/members/{user_id}", response_model=SuccessResponse)
async def remove_board_member(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                              user_id: UUID):
    """Remove a member (editor), or leave a shared board (yourself)."""
    return await SharingController.remove_member(auth, board_id, user_id, request)


# ==== share links =============================================================

@router.get("/{board_id}/share-links", response_model=list[ShareLinkTableSchema])
async def list_share_links(auth: CurrentVerifiedUser, board_id: UUID):
    """Active links (editor)."""
    return await SharingController.list_links(auth, board_id)


@router.post("/{board_id}/share-links", response_model=ShareLinkTableSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def create_share_link(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                            body: CreateShareLinkSchema):
    """Create a link (editor). The URL is returned once."""
    return await SharingController.create_link(auth, board_id, body, request)


@router.delete("/{board_id}/share-links/{link_id}", response_model=SuccessResponse)
async def revoke_share_link(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                            link_id: UUID):
    return await SharingController.revoke_link(auth, board_id, link_id, request)


@share_link_router.get("/{token}", response_model=ShareLinkPreviewSchema)
@limiter.limit(RateLimitConfig.OTP_VERIFICATION)
async def preview_share_link(request: Request, auth: CurrentVerifiedUser, token: str):
    return await SharingController.preview_link(auth, token)


@share_link_router.post("/{token}/join", response_model=BoardDetailSchema)
@limiter.limit(RateLimitConfig.OTP_VERIFICATION)
async def join_share_link(request: Request, auth: CurrentVerifiedUser, token: str):
    """Gain the link's role on the board."""
    return await SharingController.join_link(auth, token, request)


# ==== assets ==================================================================

@router.post("/{board_id}/assets", response_model=AssetUploadSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def create_asset_upload(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                              body: CreateAssetSchema):
    """Presigned PUT for an image (editor). PNG/JPEG/WebP/GIF only, size-limited."""
    return await AssetController.create_upload(auth, board_id, body, request)


@asset_router.post("/{asset_id}/complete", response_model=AssetDetailSchema)
async def complete_asset_upload(request: Request, auth: CurrentVerifiedUser, asset_id: UUID,
                                body: CompleteAssetSchema):
    """Verify the uploaded object (uploader only)."""
    return await AssetController.complete(auth, asset_id, body, request)


@asset_router.get("/{asset_id}", response_model=AssetReadSchema)
async def read_asset(auth: CurrentVerifiedUser, asset_id: UUID):
    """Short-lived presigned GET (any viewer of the asset's board)."""
    return await AssetController.read(auth, asset_id)


@router.post("/{board_id}/assets/copy", response_model=CopiedAssetsSchema)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def copy_assets(request: Request, auth: CurrentVerifiedUser, board_id: UUID, body: CopyAssetsSchema):
    """Copy images from other boards into this one (editor), for pasting layers across boards."""
    return await AssetController.copy_into(auth, board_id, body)
