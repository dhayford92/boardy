"""
Verification for browser-rendered PNG uploads (board thumbnails, avatars).

The browser PUTs straight to storage with a presigned URL, so the API never sees the bytes on
the way in. Before a key is stored anywhere, the object must exist, fit the size limit and
start with the PNG signature; anything else is deleted (trust bytes, not declared types).
"""
from fastapi import HTTPException, status

from src.schemas.shared.base import ErrorCodes
from src.services.storage.storage_service import storage_service

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def _rejected(detail: str, code: str) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, detail=detail, headers={"X-Error-Code": code})


async def verify_png_upload(key: str, max_bytes: int, label: str) -> None:
    """Raise 400 (and delete the object) unless `key` holds a PNG of at most `max_bytes`."""
    head = await storage_service.head(key)
    if head is None:
        raise _rejected(f"{label} upload not found", ErrorCodes.INVALID_INPUT)
    problem = None
    if int(head.get("ContentLength", 0)) > max_bytes:
        problem = _rejected(f"{label} is too large", ErrorCodes.ASSET_TOO_LARGE)
    elif not (await storage_service.read_prefix(key)).startswith(PNG_MAGIC):
        problem = _rejected(f"{label} must be a PNG image", ErrorCodes.ASSET_TYPE_NOT_ALLOWED)
    if problem:
        await storage_service.delete(key)
        raise problem
