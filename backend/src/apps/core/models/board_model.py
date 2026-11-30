"""
Board metadata. Canvas content lives in the Yjs document tables (M2), not here.
A trigram GIN index on title (raw SQL in the migration) backs ILIKE search.
"""
from tortoise import fields

from src.apps.core.models.core_enum import BoardVisibility
from src.libs.base_model import TimestampedModel


class BoardModel(TimestampedModel):
    workspace = fields.ForeignKeyField("models.WorkspaceModel", related_name="boards",
                                       on_delete=fields.CASCADE)
    created_by = fields.ForeignKeyField("models.UserModel", related_name="created_boards",
                                        on_delete=fields.RESTRICT)
    title = fields.CharField(max_length=120)
    visibility = fields.CharEnumField(BoardVisibility, max_length=20,
                                      default=BoardVisibility.WORKSPACE)
    thumbnail_key = fields.CharField(max_length=255, null=True)  # set in M3

    class Meta:
        table = "boards"
        ordering = ["-created_at"]
        indexes = (("workspace", "deleted_at"),)
