"""
Board version history (M5d3, ADR-029). Each row is a full Yjs state of the board at one moment:
an auto-save (room closed, or every VERSION_AUTO_INTERVAL_SECONDS while edited), a version an
editor saved with a name, or the restore point taken just before a restore.

Append-only apart from pruning: only `auto` rows beyond VERSION_AUTO_KEEP per board are deleted.
Rows go with the board (FK cascade).
"""
from tortoise import fields
from tortoise.models import Model

from src.apps.core.models.core_enum import VersionKind


class BoardVersionModel(Model):
    id = fields.UUIDField(primary_key=True)
    board = fields.ForeignKeyField("models.BoardModel", related_name="versions",
                                   on_delete=fields.CASCADE)
    kind = fields.CharEnumField(VersionKind, max_length=20)
    name = fields.CharField(max_length=80, null=True)
    state = fields.BinaryField()  # a full Yjs update (what DocumentStore.load returns)
    size_bytes = fields.IntField()
    created_by = fields.ForeignKeyField("models.UserModel", related_name="board_versions",
                                        on_delete=fields.SET_NULL, null=True)  # null = automatic
    created_at = fields.DatetimeField(auto_now_add=True)

    class Meta:
        table = "board_versions"
        ordering = ["-created_at"]
        indexes = (("board", "created_at"),)
