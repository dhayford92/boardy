"""
Password service — bcrypt hashing/verification (cost factor 12).

Use the *_async variants from request handlers: a cost-12 hash takes ~250 ms of CPU and
would otherwise block the event loop (which also serves realtime WebSockets).
"""
import asyncio

import bcrypt

from configs.settings import settings

_BCRYPT_MAX_BYTES = 72  # bcrypt>=5 raises ValueError beyond this instead of truncating


class PasswordService:
    _dummy_hash: str | None = None

    @staticmethod
    def hash_password(password: str) -> str:
        salt = bcrypt.gensalt(rounds=settings.BCRYPT_ROUNDS)  # 12 by default (convention)
        return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")

    @staticmethod
    def verify_password(password: str, hashed_password: str) -> bool:
        try:
            return bcrypt.checkpw(password.encode("utf-8"), hashed_password.encode("utf-8"))
        except Exception:
            return False

    @staticmethod
    async def hash_password_async(password: str) -> str:
        return await asyncio.to_thread(PasswordService.hash_password, password)

    @staticmethod
    async def verify_password_async(password: str, hashed_password: str | None) -> bool:
        """Constant-ish time: with no stored hash, still burn a real check against a dummy hash
        so response timing doesn't reveal which emails have password accounts."""
        if hashed_password is None:
            if PasswordService._dummy_hash is None:
                PasswordService._dummy_hash = await PasswordService.hash_password_async(
                    "dummy-password-for-timing")
            await asyncio.to_thread(PasswordService.verify_password, password,
                                    PasswordService._dummy_hash)
            return False
        return await asyncio.to_thread(PasswordService.verify_password, password, hashed_password)

    @staticmethod
    def is_password_strong(password: str) -> tuple[bool, str | None]:
        if len(password) < 8:
            return False, "Password must be at least 8 characters"
        if len(password.encode("utf-8")) > _BCRYPT_MAX_BYTES:
            return False, "Password must be at most 72 bytes"
        if not any(c.isupper() for c in password):
            return False, "Password must contain at least one uppercase letter"
        if not any(c.islower() for c in password):
            return False, "Password must contain at least one lowercase letter"
        if not any(c.isdigit() for c in password):
            return False, "Password must contain at least one digit"
        return True, None
