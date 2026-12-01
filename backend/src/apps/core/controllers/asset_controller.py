"""
Image assets: presigned direct-to-storage upload, server-side verification, presigned reads.

1. POST /boards/{id}/assets       → pending row + presigned PUT (browser uploads directly)
2. POST /assets/{id}/complete     → HEAD + magic-byte check; mismatch deletes the object
3. GET  /assets/{id}              → short-lived presigned GET (any viewer of the board)
"""
import logging
import uuid
from uuid import UUID

from fastapi import HTTPException, Request, status

from configs.settings import settings
from src.apps.core.models.asset_model import AssetModel
from src.apps.core.models.core_enum import AssetStatus, BoardRole
from src.apps.users.models.user_enum import ActivityAction
from src.schemas.core.sharing_schemas import (
    AssetDetailSchema,
    AssetReadSchema,
    AssetUploadSchema,
    CompleteAssetSchema,
    CopiedAssetsSchema,
    CopyAssetsSchema,
    CreateAssetSchema,
)
from src.schemas.shared.base import ErrorCodes
from src.services.access.access_service import BoardAccessService
from src.services.activity.activity_service import ActivityService
from src.services.boards.board_copy import CopiedImage, board_asset_resolver, board_asset_rows
from src.services.storage.storage_service import storage_service

logger = logging.getLogger(__name__)

EXTENSIONS = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif"}


def _magic_matches(content_type: str, head: bytes) -> bool:
    """Trust bytes, not the declared type: a renamed HTML/SVG file must not become an 'image'."""
    if content_type == "image/png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if content_type == "image/jpeg":
        return head.startswith(b"\xff\xd8\xff")
    if content_type == "image/gif":
        return head[:6] in (b"GIF87a", b"GIF89a")
    if content_type == "image/webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    return False


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, detail="Asset not found",
                         headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})


def _rejected(detail: str, code: str = ErrorCodes.ASSET_TYPE_NOT_ALLOWED) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, detail=detail, headers={"X-Error-Code": code})


class AssetController:

    @staticmethod
    async def create_upload(auth, board_id: UUID, body: CreateAssetSchema,
                            request: Request) -> AssetUploadSchema:
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        if body.size_bytes > settings.ASSET_MAX_BYTES:
            raise _rejected(f"Images can be at most {settings.ASSET_MAX_BYTES // (1024 * 1024)} MB",
                            ErrorCodes.ASSET_TOO_LARGE)
        asset_id = uuid.uuid4()
        key = f"{board.id}/{asset_id}.{EXTENSIONS[body.content_type]}"  # never the user's filename
        await AssetModel.create(id=asset_id, board=board, uploaded_by_id=auth.user_id,
                                storage_key=key, content_type=body.content_type,
                                size_bytes=body.size_bytes)
        return AssetUploadSchema(asset_id=asset_id,
                                 upload_url=storage_service.upload_url(key, body.content_type),
                                 upload_headers={"Content-Type": body.content_type},
                                 expires_in=settings.ASSET_UPLOAD_URL_SECONDS)

    @staticmethod
    async def complete(auth, asset_id: UUID, body: CompleteAssetSchema,
                       request: Request) -> AssetDetailSchema:
        asset = await AssetModel.get_or_none(id=asset_id, uploaded_by_id=auth.user_id, deleted_at=None)
        if asset is None:
            raise _not_found()
        await BoardAccessService.require(asset.board_id, auth.user_id, BoardRole.EDITOR)
        if asset.status == AssetStatus.READY:
            return AssetDetailSchema.model_validate(asset)  # idempotent

        head = await storage_service.head(asset.storage_key)
        if head is None:
            raise _rejected("Upload not found. Please try again.", ErrorCodes.INVALID_INPUT)
        size = int(head.get("ContentLength", 0))
        problem = None
        if size > settings.ASSET_MAX_BYTES:
            problem = _rejected("Image is too large", ErrorCodes.ASSET_TOO_LARGE)
        elif not _magic_matches(asset.content_type, await storage_service.read_prefix(asset.storage_key)):
            problem = _rejected("That file isn't a valid image of the declared type")
        if problem:
            await storage_service.delete(asset.storage_key)
            await asset.delete()
            raise problem

        asset.size_bytes = size
        asset.width, asset.height = body.width, body.height
        asset.status = AssetStatus.READY
        await asset.save()
        await ActivityService.log(auth.user_id, ActivityAction.CREATE, "asset", asset.id,
                                  metadata={"board_id": str(asset.board_id), "bytes": size},
                                  request=request)
        return AssetDetailSchema.model_validate(asset)

    @staticmethod
    async def read(auth, asset_id: UUID) -> AssetReadSchema:
        asset = await AssetModel.get_or_none(id=asset_id, status=AssetStatus.READY, deleted_at=None)
        if asset is None:
            raise _not_found()
        try:  # board access decides; 404 either way so asset ids leak nothing
            await BoardAccessService.require(asset.board_id, auth.user_id)
        except HTTPException:
            raise _not_found() from None
        return AssetReadSchema(url=storage_service.read_url(asset.storage_key),
                               expires_in=settings.ASSET_READ_URL_SECONDS)

    @staticmethod
    async def copy_into(auth, board_id: UUID, body: CopyAssetsSchema) -> CopiedAssetsSchema:
        """Pasting layers from another board (ADR-024): give this board its own copies of the
        images, so its viewers can see them. Only images the caller may open are copied (the
        same rule as duplicate); others are left out of the mapping."""
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        resolve = board_asset_resolver(board.id, auth.user_id)
        mapping: dict[str, str] = {}
        rows: list[AssetModel] = []
        for asset_id in dict.fromkeys(str(a) for a in body.asset_ids):  # unique, in order
            source = await resolve(asset_id)
            if source is None:
                continue
            new_id = uuid.uuid4()
            key = f"{board.id}/{new_id}.{source.ext}"
            if not await storage_service.copy(source.storage_key, key):
                continue
            mapping[asset_id] = str(new_id)
            rows.extend(board_asset_rows([CopiedImage(id=new_id, storage_key=key, source=source)],
                                         board.id, auth.user_id))
        if rows:
            await AssetModel.bulk_create(rows)
        return CopiedAssetsSchema(assets=mapping)
