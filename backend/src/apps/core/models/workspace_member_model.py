"""
Membership of a user in a workspace, with their workspace role.
Removal is a hard delete (re-inviting creates a fresh row); deleted_at is unused here.
"""
from tortoise import fields

from src.apps.core.models.core_enum import WorkspaceRole
from src.libs.base_model import TimestampedModel


class WorkspaceMemberModel(TimestampedModel):
    workspace = fields.ForeignKeyField("models.WorkspaceModel", related_name="members",
                                       on_delete=fields.CASCADE)
    user = fields.ForeignKeyField("models.UserModel", related_name="workspace_memberships",
                                  on_delete=fields.CASCADE, db_index=True)
    role = fields.CharEnumField(WorkspaceRole, max_length=20, default=WorkspaceRole.MEMBER)

    class Meta:
        table = "workspace_members"
        ordering = ["created_at"]
        unique_together = (("workspace", "user"),)
