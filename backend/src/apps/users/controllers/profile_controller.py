"""
The signed-in user's own profile: read, rename, change password, delete account.
"""
import logging
from datetime import UTC, datetime

from fastapi import HTTPException, Request, status
from tortoise.transactions import in_transaction

from src.apps.core.models.core_enum import WorkspaceRole
from src.apps.core.models.workspace_member_model import WorkspaceMemberModel
from src.apps.core.models.workspace_model import WorkspaceModel
from src.apps.users.controllers.auth_controller import user_detail
from src.apps.users.controllers.avatar_controller import AvatarController
from src.apps.users.models.oauth_account_model import OAuthAccountModel
from src.apps.users.models.user_enum import AccountStatus, ActivityAction
from src.apps.users.models.user_model import UserModel
from src.schemas.shared.base import ErrorCodes
from src.schemas.shared.responses import SuccessResponse
from src.schemas.users.auth_schemas import (
    ChangePasswordSchema,
    UpdateProfileSchema,
    UserDetailSchema,
)
from src.services.activity.activity_service import ActivityService
from src.services.auth import PasswordService, token_denylist
from src.services.realtime.room_manager import room_manager

logger = logging.getLogger(__name__)


async def _me(user_id) -> UserModel:
    user = await UserModel.get_or_none(id=user_id, deleted_at=None, status=AccountStatus.ACTIVE)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found",
                            headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
    return user


class ProfileController:

    @staticmethod
    async def get_profile(auth) -> UserDetailSchema:
        return user_detail(await _me(auth.user_id))

    @staticmethod
    async def update_profile(auth, body: UpdateProfileSchema, request: Request) -> UserDetailSchema:
        user = await _me(auth.user_id)
        changes = body.model_dump(exclude_unset=True, exclude_none=True)
        if changes:
            user.update_from_dict(changes)
            await user.save()
            await ActivityService.log(user.id, ActivityAction.UPDATE, "user", user.id,
                                      metadata={"fields": sorted(changes)}, request=request)
        return user_detail(user)

    @staticmethod
    async def change_password(auth, body: ChangePasswordSchema, request: Request) -> SuccessResponse:
        """Requires the current password when one is set (OAuth-only users may set a first one)."""
        user = await _me(auth.user_id)
        if user.password_hash is not None and not await PasswordService.verify_password_async(
                body.current_password or "", user.password_hash):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect",
                                headers={"X-Error-Code": ErrorCodes.AUTH_INVALID_CREDENTIALS})
        ok, reason = PasswordService.is_password_strong(body.new_password)
        if not ok:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=reason,
                                headers={"X-Error-Code": ErrorCodes.WEAK_PASSWORD})
        user.password_hash = await PasswordService.hash_password_async(body.new_password)
        await user.save(update_fields=["password_hash", "updated_at"])
        await ActivityService.log(user.id, ActivityAction.UPDATE, "user", user.id,
                                  metadata={"field": "password"}, request=request)
        return SuccessResponse(message="Password updated")

    @staticmethod
    async def delete_account(auth, request: Request) -> SuccessResponse:
        """Soft-delete + anonymise. Refused while the user owns a workspace others belong to."""
        user = await _me(auth.user_id)
        owned_ids = await WorkspaceMemberModel.filter(
            user_id=user.id, role=WorkspaceRole.OWNER, workspace__deleted_at=None,
        ).values_list("workspace_id", flat=True)
        shared = await WorkspaceMemberModel.filter(
            workspace_id__in=owned_ids).exclude(user_id=user.id).exists() if owned_ids else False
        if shared:
            raise HTTPException(status.HTTP_409_CONFLICT,
                                detail="Transfer ownership of your shared workspaces first",
                                headers={"X-Error-Code": ErrorCodes.WORKSPACE_OWNER_REQUIRED})
        now = datetime.now(UTC)
        async with in_transaction():
            if owned_ids:
                await WorkspaceModel.filter(id__in=owned_ids).update(deleted_at=now)
            await WorkspaceMemberModel.filter(user_id=user.id).delete()
            await OAuthAccountModel.filter(user_id=user.id).delete()
            # Free the email for re-registration; keep the row for FK integrity (boards).
            user.email = f"deleted+{user.id}@deleted.invalid"
            user.full_name = "Deleted user"
            user.password_hash = None
            user.avatar_url = None
            user.avatar_key = None
            user.deleted_at = now
            await user.save()
            await ActivityService.log(user.id, ActivityAction.DELETE, "user", user.id,
                                      request=request)
        await AvatarController.delete_files(user.id)  # storage: after the commit
        await token_denylist.revoke_tokens_issued_before_now(user.id)
        await room_manager.revalidate_user(user.id)
        return SuccessResponse(message="Account deleted")
