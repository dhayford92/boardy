"""
Explicit per-board access (guests from share links, or a raised role for a workspace member).
Effective role = max(workspace-derived role, this row) — see BoardAccessService.
"""
from tortoise import fields

from src.apps.core.models.core_enum import BoardRole
from src.libs.base_model import TimestampedModel


class BoardMemberModel(TimestampedModel):
    board = fields.ForeignKeyField("models.BoardModel", related_name="members",
                                   on_delete=fields.CASCADE)
    user = fields.ForeignKeyField("models.UserModel", related_name="board_memberships",
                                  on_delete=fields.CASCADE, db_index=True)
    role = fields.CharEnumField(BoardRole, max_length=20, default=BoardRole.VIEWER)
    added_by = fields.ForeignKeyField("models.UserModel", related_name="added_board_members",
                                      on_delete=fields.SET_NULL, null=True)

    class Meta:
        table = "board_members"
        ordering = ["created_at"]
        unique_together = (("board", "user"),)
