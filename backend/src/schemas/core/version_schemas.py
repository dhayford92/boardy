"""
Board version history schemas (core domain, ADR-029).
"""
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, StringConstraints

from src.apps.core.models.core_enum import VersionKind
from src.schemas.shared.base import BaseSchema

VersionName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


# ── Requests ─────────────────────────────────────────────────────────────────

class CreateVersionSchema(BaseModel):
    """Save the board as it is now. `restore`: the point taken just before a restore.
    Auto versions are only ever saved by the server."""
    name: VersionName
    kind: Literal["named", "restore"] = "named"


# ── Responses ────────────────────────────────────────────────────────────────

class VersionUserSchema(BaseSchema):
    id: UUID
    full_name: str


class VersionSchema(BaseSchema):
    id: UUID
    kind: VersionKind
    name: str | None  # null for auto versions
    created_at: datetime
    created_by: VersionUserSchema | None  # null for auto versions (or a deleted account)
    size_bytes: int


class VersionListSchema(BaseSchema):
    data: list[VersionSchema]
