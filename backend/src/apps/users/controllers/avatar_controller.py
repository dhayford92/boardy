"""
Profile picture upload (ADR-016). Same shape as board thumbnails: the browser crops and
resizes the photo to a 256x256 PNG (which also drops EXIF data such as GPS), PUTs it straight
to storage, then asks the API to verify it.

1. POST   /profile/avatar           → presigned PUT for `avatars/{user_id}/{uuid}.png`
2. POST   /profile/avatar/complete  → size + PNG check, swap `users.avatar_key`, delete the old one
3. DELETE /profile/avatar           → remove the picture (uploaded and OAuth): initials again
"""
import logging
import uuid

from fastapi import Request
from tortoise.transactions import in_transaction

from configs.settings import settings
from src.apps.users.controllers.auth_controller import user_detail
from src.apps.users.models.user_enum import AccountStatus, ActivityAction
from src.apps.users.models.user_model import UserModel
from src.schemas.users.auth_schemas import (
    AvatarUploadSchema,
    CompleteAvatarSchema,
    UserDetailSchema,
)
from src.services.activity.activity_service import ActivityService
from src.services.storage.avatars import avatar_key
from src.services.storage.storage_service import storage_service
from src.services.storage.uploads import verify_png_upload

logger = logging.getLogger(__name__)


async def _locked_me(conn, user_id) -> UserModel:
    return await UserModel.select_for_update().using_db(conn).get(
        id=user_id, deleted_at=None, status=AccountStatus.ACTIVE)


class AvatarController:

    @staticmethod
    async def create_upload(auth) -> AvatarUploadSchema:
        avatar_id = uuid.uuid4()
        return AvatarUploadSchema(
            avatar_id=avatar_id,
            upload_url=storage_service.upload_url(avatar_key(auth.user_id, avatar_id), "image/png"),
            upload_headers={"Content-Type": "image/png"},
            expires_in=settings.ASSET_UPLOAD_URL_SECONDS,
            max_bytes=settings.AVATAR_MAX_BYTES,
        )

    @staticmethod
    async def complete(auth, body: CompleteAvatarSchema, request: Request) -> UserDetailSchema:
        key = avatar_key(auth.user_id, body.avatar_id)
        current = await UserModel.get(id=auth.user_id)
        if current.avatar_key == key:
            return user_detail(current)  # idempotent

        await verify_png_upload(key, settings.AVATAR_MAX_BYTES, "Avatar")
        # Row lock: two tabs finishing at once must not orphan each other's upload.
        async with in_transaction() as conn:
            user = await _locked_me(conn, auth.user_id)
            old = user.avatar_key
            user.avatar_key = key
            await user.save(using_db=conn, update_fields=["avatar_key", "updated_at"])
        if old and old != key:
            await storage_service.delete(old)
        await ActivityService.log(user.id, ActivityAction.UPDATE, "user", user.id,
                                  metadata={"fields": ["avatar"]}, request=request)
        return user_detail(user)

    @staticmethod
    async def remove(auth, request: Request) -> UserDetailSchema:
        async with in_transaction() as conn:
            user = await _locked_me(conn, auth.user_id)
            old = user.avatar_key
            user.avatar_key = None
            user.avatar_url = None  # also hide the OAuth picture: "remove" means initials
            await user.save(using_db=conn, update_fields=["avatar_key", "avatar_url", "updated_at"])
        if old:
            await storage_service.delete(old)
        await ActivityService.log(user.id, ActivityAction.UPDATE, "user", user.id,
                                  metadata={"fields": ["avatar"]}, request=request)
        return user_detail(user)

    @staticmethod
    async def delete_files(user_id) -> None:
        """Account deletion: remove every avatar object, including abandoned uploads."""
        await storage_service.delete_prefix(f"avatars/{user_id}/")
