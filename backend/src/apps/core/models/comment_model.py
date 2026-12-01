"""
Comments (M4, ADR-018). They live in Postgres, not in the Yjs document: they're queryable,
permissioned per role (commenters can comment without being able to edit), and could notify
people later. Clients learn about changes through a tiny WebSocket event and refetch.

anchor (JSON): {"x", "y"} = last known canvas position, plus optional {"layer_id", "dx", "dy"}
when pinned to a shape; the pin follows the shape and falls back to (x, y) if it's deleted.
"""
from tortoise import fields

from src.libs.base_model import TimestampedModel


class CommentThreadModel(TimestampedModel):
    board = fields.ForeignKeyField("models.BoardModel", related_name="threads", on_delete=fields.CASCADE)
    created_by = fields.ForeignKeyField("models.UserModel", related_name="created_threads", on_delete=fields.CASCADE)
    anchor = fields.JSONField()
    resolved_at = fields.DatetimeField(null=True)
    resolved_by = fields.ForeignKeyField(
        "models.UserModel", 
        related_name="resolved_threads", 
        null=True, on_delete=fields.SET_NULL
    )

    class Meta:
        table = "comment_threads"
        ordering = ["created_at"]
        indexes = (("board", "resolved_at"),)


class CommentModel(TimestampedModel):
    thread = fields.ForeignKeyField("models.CommentThreadModel", related_name="comments", on_delete=fields.CASCADE)
    author = fields.ForeignKeyField("models.UserModel", related_name="comments", on_delete=fields.CASCADE)
    body = fields.TextField()  # max 5 000 chars (schema); rendered as text, never HTML
    edited_at = fields.DatetimeField(null=True)

    class Meta:
        table = "comments"
        ordering = ["created_at"]
        indexes = (("thread", "created_at"),)
