"""
Abstract base for every domain model (opt-in per conventions; accepted in ADR-008).
Gives UUID PK, UTC timestamps and the soft-delete marker. There is no global soft-delete
filter: queries that must exclude deleted rows filter `deleted_at=None` explicitly.
"""
from tortoise import fields
from tortoise.models import Model


class TimestampedModel(Model):
    id = fields.UUIDField(primary_key=True)
    created_at = fields.DatetimeField(auto_now_add=True)
    updated_at = fields.DatetimeField(auto_now=True)
    deleted_at = fields.DatetimeField(null=True)

    class Meta:
        abstract = True

    @property
    def is_deleted(self) -> bool:
        return self.deleted_at is not None
