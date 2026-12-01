"""
Board schemas (core domain).
"""
from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from src.apps.core.models.core_enum import BoardRole, BoardVisibility
from src.schemas.shared.base import BaseSchema, PaginatedResponse

BoardTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1,
                                              max_length=120)]


# ── Requests ─────────────────────────────────────────────────────────────────

class CreateBoardSchema(BaseModel):
    workspace_id: UUID
    title: BoardTitle = "Untitled"
    visibility: BoardVisibility = BoardVisibility.WORKSPACE
    # "system:<slug>" (built-in) or a workspace template's UUID (ADR-019)
    template_id: str | None = Field(default=None, max_length=64)


class UpdateBoardSchema(BaseModel):
    title: BoardTitle | None = None
    visibility: BoardVisibility | None = None


# ── Responses ────────────────────────────────────────────────────────────────

class BoardAuthorSchema(BaseSchema):
    id: UUID
    full_name: str


class BoardTableSchema(BaseSchema):
    id: UUID
    workspace_id: UUID
    title: str
    visibility: BoardVisibility
    thumbnail_url: str | None = None  # short-lived presigned GET; null until first preview
    author: BoardAuthorSchema
    is_favorite: bool
    role: BoardRole  # the caller's effective role
    created_at: datetime
    updated_at: datetime


class BoardDetailSchema(BoardTableSchema):
    workspace_name: str
    workspace_slug: str


class BoardListSchema(PaginatedResponse[BoardTableSchema]):
    pass


# ── Thumbnails ───────────────────────────────────────────────────────────────

class CompleteThumbnailSchema(BaseModel):
    thumbnail_id: UUID


class ThumbnailUploadSchema(BaseSchema):
    thumbnail_id: UUID
    upload_url: str  # presigned PUT, PNG only
    upload_headers: dict[str, str]
    expires_in: int
    max_bytes: int


class ThumbnailSchema(BaseSchema):
    thumbnail_url: str
