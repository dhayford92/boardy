"""
Workspace board templates (ADR-019): a frozen copy of a board's Yjs document that new boards
start from. Not a board: templates never appear in board lists, search, sharing or realtime.
Built-in templates aren't rows at all; they're defined in src/services/templates.
Images travel with the template as board_template_assets (ADR-021).
"""
from tortoise import fields

from src.libs.base_model import TimestampedModel


class BoardTemplateModel(TimestampedModel):
    workspace = fields.ForeignKeyField("models.WorkspaceModel", related_name="templates",
                                       on_delete=fields.CASCADE)
    created_by = fields.ForeignKeyField("models.UserModel", related_name="created_templates",
                                        on_delete=fields.CASCADE)
    title = fields.CharField(max_length=120)
    snapshot = fields.BinaryField()  # complete Yjs update; image layers → board_template_assets
    layer_count = fields.IntField(default=0)
    thumbnail_key = fields.CharField(max_length=255, null=True)  # templates/{ws}/{id}.png

    class Meta:
        table = "board_templates"
        ordering = ["-created_at"]
        indexes = (("workspace", "deleted_at"),)


class BoardTemplateAssetModel(TimestampedModel):
    """An image copied into a template (ADR-021). Image layers in the template's snapshot
    reference these ids; creating a board copies them into ordinary board `assets`. Never
    served directly: only template previews (thumbnails) are."""
    template = fields.ForeignKeyField("models.BoardTemplateModel", related_name="assets",
                                      on_delete=fields.CASCADE)
    storage_key = fields.CharField(max_length=255, unique=True)  # templates/{ws}/{tid}/{id}.{ext}
    content_type = fields.CharField(max_length=50)
    size_bytes = fields.IntField()
    width = fields.IntField(null=True)
    height = fields.IntField(null=True)

    class Meta:
        table = "board_template_assets"
        ordering = ["created_at"]
        indexes = (("template",),)
