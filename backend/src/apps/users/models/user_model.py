"""
User account. Email is stored lower-cased; password_hash is null for OAuth-only accounts.
"""
from tortoise import fields

from src.apps.users.models.user_enum import AccountStatus
from src.libs.base_model import TimestampedModel


class UserModel(TimestampedModel):
    email = fields.CharField(max_length=320, unique=True)
    full_name = fields.CharField(max_length=120)
    password_hash = fields.CharField(max_length=255, null=True)
    avatar_url = fields.TextField(null=True)  # OAuth provider avatar (external URL)
    avatar_key = fields.CharField(max_length=255, null=True)  # uploaded avatar; wins over avatar_url
    is_email_verified = fields.BooleanField(default=False)
    status = fields.CharEnumField(AccountStatus, max_length=20, default=AccountStatus.ACTIVE)
    last_login_at = fields.DatetimeField(null=True)

    class Meta:
        table = "users"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"User({self.id})"
