"""
Board preview thumbnails (ADR-015). The browser renders the board to a PNG and uploads it
straight to storage, the same way image assets are uploaded:

1. POST /boards/{id}/thumbnail           → presigned PUT for `{board_id}/thumbnails/{uuid}.png`
2. POST /boards/{id}/thumbnail/complete  → HEAD + size + PNG magic check, then point
                                           `boards.thumbnail_key` at it and delete the old one

A fresh key per upload means `thumbnail_key` only ever names a verified object, and a bad or
abandoned upload never replaces a good preview. Objects that are uploaded but never completed
stay until the board is purged (the purge deletes the whole `{board_id}/` prefix).
"""
import logging
import uuid
from uuid import UUID

from fastapi import HTTPException, status
from tortoise.transactions import in_transaction

from configs.settings import settings
from src.apps.core.models.board_model import BoardModel
from src.apps.core.models.core_enum import BoardRole
from src.schemas.core.board_schemas import (
    CompleteThumbnailSchema,
    ThumbnailSchema,
    ThumbnailUploadSchema,
)
from src.schemas.shared.base import ErrorCodes
from src.services.access.access_service import BoardAccessService
from src.services.storage.storage_service import storage_service

logger = logging.getLogger(__name__)

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def thumbnail_key(board_id: UUID, thumbnail_id: UUID) -> str:
    """Built from two UUIDs only, so a client-supplied id can't point anywhere else."""
    return f"{board_id}/thumbnails/{thumbnail_id}.png"


def thumbnail_url(key: str | None) -> str | None:
    """Presigned GET for a board's preview (pure signing, no network)."""
    return storage_service.read_url(key) if key else None


def _rejected(detail: str, code: str = ErrorCodes.ASSET_TYPE_NOT_ALLOWED) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, detail=detail, headers={"X-Error-Code": code})


class ThumbnailController:

    @staticmethod
    async def create_upload(auth, board_id: UUID) -> ThumbnailUploadSchema:
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        thumbnail_id = uuid.uuid4()
        return ThumbnailUploadSchema(
            thumbnail_id=thumbnail_id,
            upload_url=storage_service.upload_url(thumbnail_key(board.id, thumbnail_id), "image/png"),
            upload_headers={"Content-Type": "image/png"},
            expires_in=settings.ASSET_UPLOAD_URL_SECONDS,
            max_bytes=settings.THUMBNAIL_MAX_BYTES,
        )

    @staticmethod
    async def complete(auth, board_id: UUID, body: CompleteThumbnailSchema) -> ThumbnailSchema:
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        key = thumbnail_key(board.id, body.thumbnail_id)
        if board.thumbnail_key == key:
            return ThumbnailSchema(thumbnail_url=thumbnail_url(key))  # idempotent

        head = await storage_service.head(key)
        if head is None:
            raise _rejected("Thumbnail upload not found", ErrorCodes.INVALID_INPUT)
        problem = None
        if int(head.get("ContentLength", 0)) > settings.THUMBNAIL_MAX_BYTES:
            problem = _rejected("Thumbnail is too large", ErrorCodes.ASSET_TOO_LARGE)
        elif not (await storage_service.read_prefix(key)).startswith(PNG_MAGIC):
            problem = _rejected("Thumbnail must be a PNG image")
        if problem:
            await storage_service.delete(key)
            raise problem

        # Lock the row so two editors finishing at once can't both keep the same "old" key
        # and orphan one another's upload. update() leaves updated_at alone: a new preview
        # isn't an edit to the board's metadata.
        async with in_transaction() as conn:
            locked = await BoardModel.select_for_update().using_db(conn).get(id=board.id)
            old = locked.thumbnail_key
            await BoardModel.filter(id=board.id).using_db(conn).update(thumbnail_key=key)
        if old and old != key:
            await storage_service.delete(old)
        return ThumbnailSchema(thumbnail_url=thumbnail_url(key))

    @staticmethod
    async def copy_for_duplicate(source: BoardModel, copy: BoardModel) -> None:
        """Give a duplicated board its source's preview. Best effort: the next edit of the
        copy uploads a fresh one anyway."""
        if not source.thumbnail_key:
            return
        key = thumbnail_key(copy.id, uuid.uuid4())
        if await storage_service.copy(source.thumbnail_key, key):
            await BoardModel.filter(id=copy.id).update(thumbnail_key=key)
            copy.thumbnail_key = key
