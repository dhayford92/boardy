"""
Comment thread schemas (core domain, ADR-018).
"""
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, model_validator

from src.schemas.shared.base import BaseSchema

Coordinate = Annotated[float, Field(ge=-10_000_000, le=10_000_000, allow_inf_nan=False)]
CommentBody = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
ThreadStatus = Literal["open", "resolved", "all"]


# ── Requests ─────────────────────────────────────────────────────────────────

class AnchorSchema(BaseModel):
    """Canvas position; with `layer_id`, an offset from that layer's top-left corner."""
    x: Coordinate
    y: Coordinate
    layer_id: Annotated[str, StringConstraints(min_length=1, max_length=64)] | None = None
    dx: Coordinate | None = None
    dy: Coordinate | None = None

    @model_validator(mode="after")
    def _offset_with_layer(self) -> "AnchorSchema":
        if (self.layer_id is None) != (self.dx is None or self.dy is None):
            raise ValueError("layer_id, dx and dy go together")
        return self


class CreateThreadSchema(BaseModel):
    anchor: AnchorSchema
    body: CommentBody


class UpdateThreadSchema(BaseModel):
    resolved: bool | None = None
    anchor: AnchorSchema | None = None


class CreateCommentSchema(BaseModel):
    body: CommentBody


class UpdateCommentSchema(BaseModel):
    body: CommentBody


# ── Responses ────────────────────────────────────────────────────────────────

class CommentUserSchema(BaseSchema):
    id: UUID
    full_name: str
    avatar_url: str | None


class CommentSchema(BaseSchema):
    id: UUID
    author: CommentUserSchema
    body: str
    created_at: datetime
    edited_at: datetime | None
    can_edit: bool  # the caller wrote it (and may still comment)
    can_delete: bool  # the caller wrote it, or is an editor of the board


class ThreadSchema(BaseSchema):
    id: UUID
    board_id: UUID
    anchor: AnchorSchema
    created_by: CommentUserSchema
    created_at: datetime
    resolved_at: datetime | None
    resolved_by: CommentUserSchema | None
    comments: list[CommentSchema]  # oldest first; never empty


class ThreadListSchema(BaseModel):
    data: list[ThreadSchema]
