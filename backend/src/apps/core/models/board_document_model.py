"""
Persistent Yjs state per board (docs/ARCHITECTURE.md section 5, ADR-002/007).

- BoardDocumentModel: one row per board holding the compacted snapshot (a full Yjs update).
- BoardDocumentUpdateModel: append-only log of incremental updates since the snapshot.
  Yjs updates merge commutatively, so row order never matters for correctness.
Load = merge(snapshot, *updates). Compaction folds the log into the snapshot.
"""
from tortoise import fields
from tortoise.models import Model

from src.libs.base_model import TimestampedModel


class BoardDocumentModel(TimestampedModel):
    board = fields.OneToOneField("models.BoardModel", related_name="document",
                                 on_delete=fields.CASCADE)
    snapshot = fields.BinaryField()
    snapshot_version = fields.IntField(default=0)  # +1 per compaction (observability)
    compacted_at = fields.DatetimeField(null=True)

    class Meta:
        table = "board_documents"
        ordering = ["-created_at"]


class BoardDocumentUpdateModel(Model):
    """Append-only (like activity_logs): no updated_at / soft delete."""
    id = fields.UUIDField(primary_key=True)
    board = fields.ForeignKeyField("models.BoardModel", related_name="document_updates",
                                   on_delete=fields.CASCADE)
    update = fields.BinaryField()
    size_bytes = fields.IntField()
    created_at = fields.DatetimeField(auto_now_add=True)

    class Meta:
        table = "board_document_updates"
        ordering = ["created_at"]
        indexes = (("board", "created_at"),)
