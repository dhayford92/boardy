"""
Workspace board templates (ADR-019): a frozen copy of a board's Yjs document that new boards
start from. Not a board: templates never appear in board lists, search, sharing or realtime.
Built-in templates aren't rows at all; they're defined in src/services/templates.
"""
from tortoise import fields

from src.libs.base_model import TimestampedModel


class BoardTemplateModel(TimestampedModel):
    workspace = fields.ForeignKeyField("models.WorkspaceModel", related_name="templates",
                                       on_delete=fields.CASCADE)
    created_by = fields.ForeignKeyField("models.UserModel", related_name="created_templates",
                                        on_delete=fields.CASCADE)
    title = fields.CharField(max_length=120)
    snapshot = fields.BinaryField()  # complete Yjs update (images stripped)
    layer_count = fields.IntField(default=0)
    thumbnail_key = fields.CharField(max_length=255, null=True)  # templates/{ws}/{id}.png

    class Meta:
        table = "board_templates"
        ordering = ["-created_at"]
        indexes = (("workspace", "deleted_at"),)
