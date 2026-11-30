"""
Uploaded file (images on boards). The object lives in the private bucket under storage_key
`{board_id}/{asset_id}.{ext}`; it's only ever served through short-lived presigned URLs.
"""
from tortoise import fields

from src.apps.core.models.core_enum import AssetStatus
from src.libs.base_model import TimestampedModel


class AssetModel(TimestampedModel):
    board = fields.ForeignKeyField("models.BoardModel", related_name="assets",
                                   on_delete=fields.CASCADE)
    uploaded_by = fields.ForeignKeyField("models.UserModel", related_name="uploaded_assets",
                                         on_delete=fields.CASCADE)
    storage_key = fields.CharField(max_length=255, unique=True)
    content_type = fields.CharField(max_length=50)
    size_bytes = fields.IntField()
    width = fields.IntField(null=True)
    height = fields.IntField(null=True)
    status = fields.CharEnumField(AssetStatus, max_length=20, default=AssetStatus.PENDING)

    class Meta:
        table = "assets"
        ordering = ["-created_at"]
        indexes = (("board", "status"),)
