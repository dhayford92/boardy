"""
Workspace, member and invite routers. Final paths: /core/api/v1/client/workspaces/... and
/core/api/v1/client/invites/{token}.
"""
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, status

from configs.rate_limiting import RateLimitConfig, limiter
from src.apps.core.controllers.workspace_controller import WorkspaceController
from src.libs.auth import CurrentVerifiedUser
from src.schemas.core.workspace_schemas import (
    CreateInvitesSchema,
    CreateWorkspaceSchema,
    InvitePreviewSchema,
    InviteTableSchema,
    UpdateMemberSchema,
    UpdateWorkspaceSchema,
    WorkspaceMemberTableSchema,
    WorkspaceTableSchema,
)
from src.schemas.shared.base import PaginatedResponse, PaginationParams
from src.schemas.shared.responses import SuccessResponse

router = APIRouter(prefix="/client/workspaces", tags=["Workspaces"])
invite_router = APIRouter(prefix="/client/invites", tags=["Invites"])

Pagination = Annotated[PaginationParams, Depends()]


# ==== Workspaces =============================================================

@router.get("", response_model=PaginatedResponse[WorkspaceTableSchema])
async def list_workspaces(auth: CurrentVerifiedUser, params: Pagination):
    """Workspaces I belong to, with my role in each."""
    return await WorkspaceController.list_workspaces(auth, params)


@router.post("", response_model=WorkspaceTableSchema, status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def create_workspace(request: Request, auth: CurrentVerifiedUser,
                           body: CreateWorkspaceSchema):
    """Create a workspace; I become its owner."""
    return await WorkspaceController.create_workspace(auth, body, request)


@router.get("/{workspace_id}", response_model=WorkspaceTableSchema)
async def get_workspace(auth: CurrentVerifiedUser, workspace_id: UUID):
    return await WorkspaceController.get_workspace(auth, workspace_id)


@router.patch("/{workspace_id}", response_model=WorkspaceTableSchema)
async def update_workspace(request: Request, auth: CurrentVerifiedUser, workspace_id: UUID,
                           body: UpdateWorkspaceSchema):
    """Rename (admin+)."""
    return await WorkspaceController.update_workspace(auth, workspace_id, body, request)


@router.delete("/{workspace_id}", response_model=SuccessResponse)
async def delete_workspace(request: Request, auth: CurrentVerifiedUser, workspace_id: UUID):
    """Soft-delete (owner only; not the personal workspace)."""
    return await WorkspaceController.delete_workspace(auth, workspace_id, request)


# ==== Members ================================================================

@router.get("/{workspace_id}/members",
            response_model=PaginatedResponse[WorkspaceMemberTableSchema])
async def list_members(auth: CurrentVerifiedUser, workspace_id: UUID, params: Pagination):
    return await WorkspaceController.list_members(auth, workspace_id, params)


@router.patch("/{workspace_id}/members/{user_id}", response_model=SuccessResponse)
async def update_member(request: Request, auth: CurrentVerifiedUser, workspace_id: UUID,
                        user_id: UUID, body: UpdateMemberSchema):
    """Change a role; role=owner transfers ownership."""
    return await WorkspaceController.update_member(auth, workspace_id, user_id, body, request)


@router.delete("/{workspace_id}/members/{user_id}", response_model=SuccessResponse)
async def remove_member(request: Request, auth: CurrentVerifiedUser, workspace_id: UUID,
                        user_id: UUID):
    return await WorkspaceController.remove_member(auth, workspace_id, user_id, request)


@router.post("/{workspace_id}/leave", response_model=SuccessResponse)
async def leave_workspace(request: Request, auth: CurrentVerifiedUser, workspace_id: UUID):
    return await WorkspaceController.leave(auth, workspace_id, request)


# ==== Invites ================================================================

@router.get("/{workspace_id}/invites", response_model=PaginatedResponse[InviteTableSchema])
async def list_invites(auth: CurrentVerifiedUser, workspace_id: UUID, params: Pagination):
    """Pending invitations (admin+)."""
    return await WorkspaceController.list_invites(auth, workspace_id, params)


@router.post("/{workspace_id}/invites", response_model=list[InviteTableSchema],
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def create_invites(request: Request, auth: CurrentVerifiedUser, workspace_id: UUID,
                         body: CreateInvitesSchema, background_tasks: BackgroundTasks):
    """Invite up to 20 emails (admin+). Returns each invite URL once."""
    return await WorkspaceController.create_invites(auth, workspace_id, body, request,
                                                    background_tasks)


@router.delete("/{workspace_id}/invites/{invite_id}", response_model=SuccessResponse)
async def revoke_invite(request: Request, auth: CurrentVerifiedUser, workspace_id: UUID,
                        invite_id: UUID):
    return await WorkspaceController.revoke_invite(auth, workspace_id, invite_id, request)


@invite_router.get("/{token}", response_model=InvitePreviewSchema)
@limiter.limit(RateLimitConfig.OTP_VERIFICATION)
async def preview_invite(request: Request, auth: CurrentVerifiedUser, token: str):
    """Who invited me to what (shown before accepting)."""
    return await WorkspaceController.preview_invite(auth, token)


@invite_router.post("/{token}/accept", response_model=WorkspaceTableSchema)
@limiter.limit(RateLimitConfig.OTP_VERIFICATION)
async def accept_invite(request: Request, auth: CurrentVerifiedUser, token: str):
    """Join the workspace (the signed-in email must match the invite)."""
    return await WorkspaceController.accept_invite(auth, token, request)
