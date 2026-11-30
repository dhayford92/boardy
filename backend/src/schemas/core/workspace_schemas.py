"""
Workspace, member and invite schemas (core domain).
"""
from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, StringConstraints, field_validator

from src.apps.core.models.core_enum import WorkspaceRole
from src.schemas.shared.base import BaseSchema

WorkspaceName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1,
                                                 max_length=80)]


# ── Requests ─────────────────────────────────────────────────────────────────

class CreateWorkspaceSchema(BaseModel):
    name: WorkspaceName


class UpdateWorkspaceSchema(BaseModel):
    name: WorkspaceName | None = None


class UpdateMemberSchema(BaseModel):
    role: WorkspaceRole  # `owner` = transfer ownership (owner only)


class CreateInvitesSchema(BaseModel):
    emails: Annotated[list[EmailStr], Field(min_length=1, max_length=20)]
    role: WorkspaceRole = WorkspaceRole.MEMBER

    @field_validator("role")
    @classmethod
    def _no_owner_invites(cls, v: WorkspaceRole) -> WorkspaceRole:
        if v == WorkspaceRole.OWNER:
            raise ValueError("Invite as member or admin; transfer ownership after they join")
        return v


# ── Responses ────────────────────────────────────────────────────────────────

class WorkspaceTableSchema(BaseSchema):
    id: UUID
    name: str
    slug: str
    is_personal: bool
    role: WorkspaceRole  # the caller's role
    created_at: datetime


class WorkspaceMemberTableSchema(BaseSchema):
    user_id: UUID
    full_name: str
    email: str
    avatar_url: str | None
    role: WorkspaceRole
    joined_at: datetime


class InviteTableSchema(BaseSchema):
    id: UUID
    email: str
    role: WorkspaceRole
    invited_by_name: str
    expires_at: datetime
    created_at: datetime
    invite_url: str | None = None  # only returned once, when the invite is created


class InvitePreviewSchema(BaseSchema):
    workspace_id: UUID
    workspace_name: str
    inviter_name: str
    email: str
    role: WorkspaceRole
    expires_at: datetime
