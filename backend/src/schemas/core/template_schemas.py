"""
Board template schemas (core domain, ADR-019).
"""
from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel

from src.schemas.core.board_schemas import BoardTitle
from src.schemas.shared.base import BaseSchema


class SaveAsTemplateSchema(BaseModel):
    title: BoardTitle | None = None  # defaults to the board's title


class TemplateAuthorSchema(BaseSchema):
    id: UUID
    full_name: str


class SystemTemplateSchema(BaseModel):
    id: str  # "system:<slug>"
    title: str
    description: str
    layers: list[dict[str, Any]]  # for the client-side preview


class WorkspaceTemplateSchema(BaseSchema):
    id: UUID
    title: str
    created_by: TemplateAuthorSchema
    created_at: datetime
    layer_count: int
    thumbnail_url: str | None
    can_delete: bool  # the creator, or a workspace admin/owner


class TemplateListSchema(BaseModel):
    system: list[SystemTemplateSchema]
    workspace: list[WorkspaceTemplateSchema]


class SavedTemplateSchema(WorkspaceTemplateSchema):
    images_removed: int  # image layers aren't included in templates (yet)
