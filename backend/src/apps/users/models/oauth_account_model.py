"""
Link between a user and an external OAuth identity (GitHub / Google).
"""
from tortoise import fields

from src.apps.users.models.user_enum import OAuthProvider
from src.libs.base_model import TimestampedModel


class OAuthAccountModel(TimestampedModel):
    user = fields.ForeignKeyField("models.UserModel", related_name="oauth_accounts",
                                  on_delete=fields.CASCADE)
    provider = fields.CharEnumField(OAuthProvider, max_length=20)
    provider_account_id = fields.CharField(max_length=255)
    email = fields.CharField(max_length=320, null=True)

    class Meta:
        table = "oauth_accounts"
        ordering = ["-created_at"]
        unique_together = (("provider", "provider_account_id"),)
