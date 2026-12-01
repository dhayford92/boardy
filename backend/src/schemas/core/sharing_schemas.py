"""
Board sharing (members + share links) and asset schemas (core domain, M3).
"""
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from src.apps.core.models.core_enum import AssetStatus, BoardRole
from src.schemas.shared.base import BaseSchema

# ── Board members ────────────────────────────────────────────────────────────

class BoardMemberTableSchema(BaseSchema):
    user_id: UUID
    full_name: str
    email: str
    avatar_url: str | None
    role: BoardRole
    added_at: datetime


class UpdateBoardMemberSchema(BaseModel):
    role: BoardRole


# ── Share links ──────────────────────────────────────────────────────────────

class CreateShareLinkSchema(BaseModel):
    role: BoardRole = BoardRole.VIEWER
    expires_in_days: Annotated[int, Field(ge=1, le=365)] | None = None  # None = never


class ShareLinkTableSchema(BaseSchema):
    id: UUID
    role: BoardRole
    created_by_name: str
    expires_at: datetime | None
    created_at: datetime
    url: str | None = None  # only returned once, when the link is created


class ShareLinkPreviewSchema(BaseSchema):
    board_id: UUID
    board_title: str
    workspace_name: str
    role: BoardRole
    created_by_name: str


# ── Assets ───────────────────────────────────────────────────────────────────

ImageType = Literal["image/png", "image/jpeg", "image/webp", "image/gif"]  # no SVG (scripts)


class CreateAssetSchema(BaseModel):
    content_type: ImageType
    size_bytes: Annotated[int, Field(ge=1)]


class AssetUploadSchema(BaseModel):
    asset_id: UUID
    upload_url: str
    upload_headers: dict[str, str]  # send exactly these with the PUT (signature covers them)
    expires_in: int


class CompleteAssetSchema(BaseModel):
    width: Annotated[int, Field(ge=1, le=20000)] | None = None
    height: Annotated[int, Field(ge=1, le=20000)] | None = None


class AssetDetailSchema(BaseSchema):
    id: UUID
    board_id: UUID
    content_type: str
    size_bytes: int
    width: int | None
    height: int | None
    status: AssetStatus


class CopyAssetsSchema(BaseModel):
    asset_ids: Annotated[list[UUID], Field(min_length=1, max_length=100)]


class CopiedAssetsSchema(BaseModel):
    assets: dict[str, str]  # source asset id -> new asset id on this board (copyable ones only)


class AssetReadSchema(BaseModel):
    url: str  # presigned GET, short-lived
    expires_in: int
