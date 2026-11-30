"""
Workspace: the tenant that owns boards. Every user gets a personal workspace on sign-up.
"""
from tortoise import fields

from src.libs.base_model import TimestampedModel


class WorkspaceModel(TimestampedModel):
    name = fields.CharField(max_length=80)
    slug = fields.CharField(max_length=100, unique=True)
    is_personal = fields.BooleanField(default=False)
    created_by = fields.ForeignKeyField("models.UserModel", related_name="created_workspaces",
                                        on_delete=fields.RESTRICT)

    class Meta:
        table = "workspaces"
        ordering = ["-created_at"]
