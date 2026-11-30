"""
Shareable board link. Only the SHA-256 of the token is stored. Opening it (signed in) grants a
board_members row with the link's role; revoking stops new joins, not existing members.
"""
from tortoise import fields

from src.apps.core.models.core_enum import BoardRole
from src.libs.base_model import TimestampedModel


class BoardShareLinkModel(TimestampedModel):
    board = fields.ForeignKeyField("models.BoardModel", related_name="share_links",
                                   on_delete=fields.CASCADE)
    created_by = fields.ForeignKeyField("models.UserModel", related_name="created_share_links",
                                        on_delete=fields.CASCADE)
    token_hash = fields.CharField(max_length=64, unique=True)
    role = fields.CharEnumField(BoardRole, max_length=20, default=BoardRole.VIEWER)
    expires_at = fields.DatetimeField(null=True)
    revoked_at = fields.DatetimeField(null=True)

    class Meta:
        table = "board_share_links"
        ordering = ["-created_at"]
