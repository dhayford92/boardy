"""
Avatar storage keys and the URL every API response shows for a user (ADR-016).

An uploaded avatar (`users.avatar_key`) wins over the OAuth provider's picture
(`users.avatar_url`). Uploaded avatars live in the private bucket, so responses carry a
presigned GET that lasts AVATAR_READ_URL_SECONDS. The UI falls back to initials if it lapses.
"""
from uuid import UUID

from configs.settings import settings
from src.services.storage.storage_service import storage_service


def avatar_key(user_id: UUID, avatar_id: UUID) -> str:
    """Built from two UUIDs only, so a client-supplied id can't point anywhere else."""
    return f"avatars/{user_id}/{avatar_id}.png"


def avatar_url(user) -> str | None:
    """What clients should render for `user` (pure signing, no network)."""
    if user.avatar_key:
        return storage_service.read_url(user.avatar_key, settings.AVATAR_READ_URL_SECONDS)
    return user.avatar_url
