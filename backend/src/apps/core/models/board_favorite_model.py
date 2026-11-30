"""
A user's favourite boards (per user, across workspaces).
"""
from tortoise import fields

from src.libs.base_model import TimestampedModel


class BoardFavoriteModel(TimestampedModel):
    user = fields.ForeignKeyField("models.UserModel", related_name="favorites",
                                  on_delete=fields.CASCADE)
    board = fields.ForeignKeyField("models.BoardModel", related_name="favorited_by",
                                   on_delete=fields.CASCADE)

    class Meta:
        table = "board_favorites"
        ordering = ["-created_at"]
        unique_together = (("user", "board"),)
