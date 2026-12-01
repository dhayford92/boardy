"""
Workspaces, members and invites. Authorization via WorkspaceAccessService (ADR-008).
"""
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, Request, status
from tortoise.transactions import in_transaction

from configs.settings import settings
from src.apps.core.models.core_enum import WorkspaceRole
from src.apps.core.models.workspace_invite_model import WorkspaceInviteModel
from src.apps.core.models.workspace_member_model import WorkspaceMemberModel
from src.apps.core.models.workspace_model import WorkspaceModel
from src.apps.users.models.user_enum import ActivityAction
from src.apps.users.models.user_model import UserModel
from src.libs.generators import code_generators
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
from src.schemas.shared.base import (
    ErrorCodes,
    PaginatedResponse,
    PaginationParams,
    create_paginated_response,
)
from src.schemas.shared.responses import SuccessResponse
from src.services.access.access_service import WorkspaceAccessService
from src.services.activity.activity_service import ActivityService
from src.services.email.email_service import email_service
from src.services.realtime.room_manager import room_manager
from src.services.storage.avatars import avatar_url
from src.services.workspace.workspace_service import WorkspaceService

logger = logging.getLogger(__name__)


def _table(ws: WorkspaceModel, role: WorkspaceRole) -> WorkspaceTableSchema:
    return WorkspaceTableSchema(id=ws.id, name=ws.name, slug=ws.slug, is_personal=ws.is_personal,
                                role=role, created_at=ws.created_at)


def _forbidden(detail: str, code: str = ErrorCodes.AUTH_FORBIDDEN) -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, detail=detail, headers={"X-Error-Code": code})


def _invite_gone() -> HTTPException:
    return HTTPException(status.HTTP_410_GONE, detail="This invitation has expired or was revoked",
                         headers={"X-Error-Code": ErrorCodes.INVITE_EXPIRED})


async def _usable_invite(token: str) -> WorkspaceInviteModel:
    invite = await WorkspaceInviteModel.get_or_none(
        token_hash=code_generators.hash_token(token), workspace__deleted_at=None,
    ).prefetch_related("workspace", "invited_by")
    if invite is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Invitation not found",
                            headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
    if invite.revoked_at or invite.accepted_at or invite.expires_at <= datetime.now(UTC):
        raise _invite_gone()
    return invite


class WorkspaceController:

    # ==== Workspaces =========================================================

    @staticmethod
    async def list_workspaces(auth, params: PaginationParams) -> PaginatedResponse[WorkspaceTableSchema]:
        query = WorkspaceMemberModel.filter(user_id=auth.user_id, workspace__deleted_at=None)
        total = await query.count()
        rows = await query.order_by("created_at").offset(params.offset).limit(params.limit) \
            .prefetch_related("workspace")
        return create_paginated_response([_table(m.workspace, m.role) for m in rows],
                                         params.page, params.limit, total)

    @staticmethod
    async def create_workspace(auth, body: CreateWorkspaceSchema,
                               request: Request) -> WorkspaceTableSchema:
        user = await UserModel.get(id=auth.user_id)
        async with in_transaction():
            ws = await WorkspaceService.create_with_owner(body.name, user)
            await ActivityService.log(auth.user_id, ActivityAction.CREATE, "workspace", ws.id,
                                      ws.name, request=request)
        return _table(ws, WorkspaceRole.OWNER)

    @staticmethod
    async def get_workspace(auth, workspace_id: UUID) -> WorkspaceTableSchema:
        ws, membership = await WorkspaceAccessService.require_member(workspace_id, auth.user_id)
        return _table(ws, membership.role)

    @staticmethod
    async def update_workspace(auth, workspace_id: UUID, body: UpdateWorkspaceSchema,
                               request: Request) -> WorkspaceTableSchema:
        ws, membership = await WorkspaceAccessService.require_member(
            workspace_id, auth.user_id, WorkspaceRole.ADMIN)
        if body.name is not None and body.name != ws.name:
            ws.name = body.name
            await ws.save(update_fields=["name", "updated_at"])
            await ActivityService.log(auth.user_id, ActivityAction.UPDATE, "workspace", ws.id,
                                      ws.name, metadata={"fields": ["name"]}, request=request)
        return _table(ws, membership.role)

    @staticmethod
    async def delete_workspace(auth, workspace_id: UUID, request: Request) -> SuccessResponse:
        ws, _ = await WorkspaceAccessService.require_member(
            workspace_id, auth.user_id, WorkspaceRole.OWNER)
        if ws.is_personal:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                detail="Your personal workspace can't be deleted",
                                headers={"X-Error-Code": ErrorCodes.INVALID_INPUT})
        ws.deleted_at = datetime.now(UTC)  # boards become unreachable via workspace__deleted_at
        await ws.save(update_fields=["deleted_at", "updated_at"])
        await ActivityService.log(auth.user_id, ActivityAction.DELETE, "workspace", ws.id, ws.name,
                                  request=request)
        await room_manager.revalidate_workspace(ws.id)
        return SuccessResponse(message="Workspace deleted")

    # ==== Members ============================================================

    @staticmethod
    async def list_members(auth, workspace_id: UUID,
                           params: PaginationParams) -> PaginatedResponse[WorkspaceMemberTableSchema]:
        await WorkspaceAccessService.require_member(workspace_id, auth.user_id)
        query = WorkspaceMemberModel.filter(workspace_id=workspace_id)
        total = await query.count()
        rows = await query.order_by("created_at").offset(params.offset).limit(params.limit) \
            .prefetch_related("user")
        data = [WorkspaceMemberTableSchema(
            user_id=m.user.id, full_name=m.user.full_name, email=m.user.email,
            avatar_url=avatar_url(m.user), role=m.role, joined_at=m.created_at) for m in rows]
        return create_paginated_response(data, params.page, params.limit, total)

    @staticmethod
    async def update_member(auth, workspace_id: UUID, user_id: UUID, body: UpdateMemberSchema,
                            request: Request) -> SuccessResponse:
        """Change a member's role. role=owner transfers ownership (owner only)."""
        ws, me = await WorkspaceAccessService.require_member(
            workspace_id, auth.user_id, WorkspaceRole.ADMIN)
        if user_id == auth.user_id:
            raise _forbidden("You can't change your own role")
        target = await WorkspaceMemberModel.get_or_none(workspace_id=workspace_id, user_id=user_id)
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Member not found",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
        if target.role == WorkspaceRole.OWNER:
            raise _forbidden("The owner's role changes only through an ownership transfer",
                             ErrorCodes.WORKSPACE_OWNER_REQUIRED)
        if body.role == WorkspaceRole.OWNER or target.role == WorkspaceRole.ADMIN:
            if me.role != WorkspaceRole.OWNER:
                raise _forbidden("Only the owner can do this", ErrorCodes.WORKSPACE_OWNER_REQUIRED)
        async with in_transaction():
            if body.role == WorkspaceRole.OWNER:
                me.role = WorkspaceRole.ADMIN
                await me.save(update_fields=["role", "updated_at"])
            target.role = body.role
            await target.save(update_fields=["role", "updated_at"])
            await ActivityService.log(auth.user_id, ActivityAction.UPDATE, "workspace_member",
                                      ws.id, ws.name,
                                      metadata={"user_id": str(user_id), "role": body.role.value},
                                      request=request)
        await room_manager.revalidate_user(user_id)  # e.g. admin→member loses private boards
        if body.role == WorkspaceRole.OWNER:
            await room_manager.revalidate_user(auth.user_id)
        return SuccessResponse(message="Role updated")

    @staticmethod
    async def remove_member(auth, workspace_id: UUID, user_id: UUID,
                            request: Request) -> SuccessResponse:
        ws, me = await WorkspaceAccessService.require_member(
            workspace_id, auth.user_id, WorkspaceRole.ADMIN)
        if user_id == auth.user_id:
            raise _forbidden("Use 'leave workspace' to remove yourself")
        target = await WorkspaceMemberModel.get_or_none(workspace_id=workspace_id, user_id=user_id)
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Member not found",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
        if target.role == WorkspaceRole.OWNER or (
                target.role == WorkspaceRole.ADMIN and me.role != WorkspaceRole.OWNER):
            raise _forbidden("Only the owner can remove admins, and the owner can't be removed",
                             ErrorCodes.WORKSPACE_OWNER_REQUIRED)
        await target.delete()
        await ActivityService.log(auth.user_id, ActivityAction.REVOKE, "workspace_member", ws.id,
                                  ws.name, metadata={"user_id": str(user_id)}, request=request)
        await room_manager.revalidate_user(user_id)
        return SuccessResponse(message="Member removed")

    @staticmethod
    async def leave(auth, workspace_id: UUID, request: Request) -> SuccessResponse:
        ws, me = await WorkspaceAccessService.require_member(workspace_id, auth.user_id)
        if me.role == WorkspaceRole.OWNER:
            raise HTTPException(status.HTTP_409_CONFLICT,
                                detail="Transfer ownership before leaving this workspace",
                                headers={"X-Error-Code": ErrorCodes.WORKSPACE_OWNER_REQUIRED})
        await me.delete()
        await ActivityService.log(auth.user_id, ActivityAction.REVOKE, "workspace_member", ws.id,
                                  ws.name, metadata={"user_id": str(auth.user_id), "left": True},
                                  request=request)
        await room_manager.revalidate_user(auth.user_id)
        return SuccessResponse(message="You left the workspace")

    # ==== Invites ============================================================

    @staticmethod
    async def list_invites(auth, workspace_id: UUID,
                           params: PaginationParams) -> PaginatedResponse[InviteTableSchema]:
        await WorkspaceAccessService.require_member(workspace_id, auth.user_id, WorkspaceRole.ADMIN)
        query = WorkspaceInviteModel.filter(workspace_id=workspace_id, accepted_at=None,
                                            revoked_at=None, expires_at__gt=datetime.now(UTC))
        total = await query.count()
        rows = await query.offset(params.offset).limit(params.limit).prefetch_related("invited_by")
        data = [InviteTableSchema(id=i.id, email=i.email, role=i.role,
                                  invited_by_name=i.invited_by.full_name,
                                  expires_at=i.expires_at, created_at=i.created_at) for i in rows]
        return create_paginated_response(data, params.page, params.limit, total)

    @staticmethod
    async def create_invites(auth, workspace_id: UUID, body: CreateInvitesSchema,
                             request: Request,
                             background_tasks: BackgroundTasks) -> list[InviteTableSchema]:
        """Invite emails (existing members skipped; a re-invite replaces the pending one).
        The raw invite URL is returned once so admins can also share it directly."""
        ws, _ = await WorkspaceAccessService.require_member(
            workspace_id, auth.user_id, WorkspaceRole.ADMIN)
        inviter = await UserModel.get(id=auth.user_id)
        emails = sorted({e.lower() for e in body.emails})
        member_emails = set(await WorkspaceMemberModel.filter(
            workspace_id=workspace_id, user__email__in=emails).values_list("user__email", flat=True))
        now = datetime.now(UTC)
        expires_at = now + timedelta(days=settings.INVITE_EXPIRE_DAYS)
        created: list[InviteTableSchema] = []
        async with in_transaction():
            for email in emails:
                if email in member_emails:
                    continue
                await WorkspaceInviteModel.filter(workspace_id=workspace_id, email=email,
                                                  accepted_at=None, revoked_at=None) \
                    .update(revoked_at=now)
                raw, token_hash = code_generators.generate_url_token()
                invite = await WorkspaceInviteModel.create(
                    workspace=ws, invited_by=inviter, email=email, role=body.role,
                    token_hash=token_hash, expires_at=expires_at)
                url = f"{settings.FRONTEND_BASE_URL.rstrip('/')}/invite/{raw}"
                created.append(InviteTableSchema(
                    id=invite.id, email=email, role=invite.role, invited_by_name=inviter.full_name,
                    expires_at=invite.expires_at, created_at=invite.created_at, invite_url=url))
                background_tasks.add_task(
                    email_service.send_email, to=email,
                    subject=f"{inviter.full_name} invited you to {ws.name}",
                    template_name="workspace_invite.html",
                    body={"inviter_name": inviter.full_name, "workspace_name": ws.name,
                          "role": body.role.value, "invite_url": url,
                          "expires_days": settings.INVITE_EXPIRE_DAYS})
            if created:
                await ActivityService.log(auth.user_id, ActivityAction.SHARE, "workspace_invite",
                                          ws.id, ws.name, metadata={"count": len(created),
                                                                    "role": body.role.value},
                                          request=request)
        return created

    @staticmethod
    async def revoke_invite(auth, workspace_id: UUID, invite_id: UUID,
                            request: Request) -> SuccessResponse:
        ws, _ = await WorkspaceAccessService.require_member(
            workspace_id, auth.user_id, WorkspaceRole.ADMIN)
        updated = await WorkspaceInviteModel.filter(
            id=invite_id, workspace_id=workspace_id, accepted_at=None, revoked_at=None,
        ).update(revoked_at=datetime.now(UTC))
        if not updated:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Invitation not found",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
        await ActivityService.log(auth.user_id, ActivityAction.REVOKE, "workspace_invite", ws.id,
                                  ws.name, metadata={"invite_id": str(invite_id)}, request=request)
        return SuccessResponse(message="Invitation revoked")

    @staticmethod
    async def preview_invite(auth, token: str) -> InvitePreviewSchema:
        invite = await _usable_invite(token)
        return InvitePreviewSchema(
            workspace_id=invite.workspace.id, workspace_name=invite.workspace.name,
            inviter_name=invite.invited_by.full_name, email=invite.email, role=invite.role,
            expires_at=invite.expires_at)

    @staticmethod
    async def accept_invite(auth, token: str, request: Request) -> WorkspaceTableSchema:
        invite = await _usable_invite(token)
        user = await UserModel.get(id=auth.user_id)
        if user.email != invite.email:
            raise _forbidden("This invitation was sent to a different email address",
                             ErrorCodes.INVITE_EMAIL_MISMATCH)
        async with in_transaction():
            membership, created = await WorkspaceMemberModel.get_or_create(
                workspace_id=invite.workspace.id, user_id=user.id,
                defaults={"role": invite.role})
            invite.accepted_at = datetime.now(UTC)
            await invite.save(update_fields=["accepted_at", "updated_at"])
            if created:
                await ActivityService.log(user.id, ActivityAction.CREATE, "workspace_member",
                                          invite.workspace.id, invite.workspace.name,
                                          metadata={"role": invite.role.value, "via": "invite"},
                                          request=request)
        return _table(invite.workspace, membership.role)
