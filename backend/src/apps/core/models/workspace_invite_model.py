"""
Pending invitation to a workspace. Only the SHA-256 of the token is stored; the raw token
exists only in the invite URL.
"""
from tortoise import fields

from src.apps.core.models.core_enum import WorkspaceRole
from src.libs.base_model import TimestampedModel


class WorkspaceInviteModel(TimestampedModel):
    workspace = fields.ForeignKeyField("models.WorkspaceModel", related_name="invites",
                                       on_delete=fields.CASCADE)
    invited_by = fields.ForeignKeyField("models.UserModel", related_name="sent_invites",
                                        on_delete=fields.CASCADE)
    email = fields.CharField(max_length=320)
    role = fields.CharEnumField(WorkspaceRole, max_length=20, default=WorkspaceRole.MEMBER)
    token_hash = fields.CharField(max_length=64, unique=True)
    expires_at = fields.DatetimeField()
    accepted_at = fields.DatetimeField(null=True)
    revoked_at = fields.DatetimeField(null=True)

    class Meta:
        table = "workspace_invites"
        ordering = ["-created_at"]
        indexes = (("workspace", "email"),)
