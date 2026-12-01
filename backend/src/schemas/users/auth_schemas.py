"""
Auth + profile request/response schemas (users domain).
"""
from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, StringConstraints

from src.schemas.shared.base import BaseSchema

FullName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
# Upper bound: bcrypt only uses the first 72 bytes; 128 chars stops abuse of the hasher.
Password = Annotated[str, Field(min_length=8, max_length=128)]


# ── Requests ─────────────────────────────────────────────────────────────────

class RegisterSchema(BaseModel):
    email: EmailStr
    password: Password
    full_name: FullName


class LoginSchema(BaseModel):
    email: EmailStr
    password: Annotated[str, Field(min_length=1, max_length=128)]


class LogoutSchema(BaseModel):
    refresh_token: str | None = None  # also revoked when sent


class TokenSchema(BaseModel):
    token: Annotated[str, Field(min_length=1, max_length=2048)]


class ForgotPasswordSchema(BaseModel):
    email: EmailStr


class ResetPasswordSchema(BaseModel):
    token: Annotated[str, Field(min_length=1, max_length=2048)]
    password: Password


class OAuthCallbackSchema(BaseModel):
    code: Annotated[str, Field(min_length=1, max_length=2048)]
    state: Annotated[str, Field(min_length=1, max_length=256)]


class UpdateProfileSchema(BaseModel):
    full_name: FullName | None = None


class CompleteAvatarSchema(BaseModel):
    avatar_id: UUID


class AvatarUploadSchema(BaseModel):
    avatar_id: UUID
    upload_url: str  # presigned PUT, PNG only
    upload_headers: dict[str, str]
    expires_in: int
    max_bytes: int


class ChangePasswordSchema(BaseModel):
    current_password: str | None = Field(default=None, max_length=128)  # omit if none set
    new_password: Password


# ── Responses ────────────────────────────────────────────────────────────────

class UserDetailSchema(BaseSchema):
    id: UUID
    email: str
    full_name: str
    avatar_url: str | None
    is_email_verified: bool
    has_password: bool
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserDetailSchema


class OAuthAuthorizeResponse(BaseModel):
    authorization_url: str
    state: str
