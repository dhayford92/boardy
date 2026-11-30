"""
Secure generators for URL tokens and slugs. Always `secrets`, never `random`: these values
guard invites, share links and password resets.
"""
import hashlib
import re
import secrets
import unicodedata


class CodeGenerators:
    @staticmethod
    def generate_url_token() -> tuple[str, str]:
        """Return (raw_token, sha256_hex). Store only the hash; the raw token goes in the URL."""
        raw = secrets.token_urlsafe(32)
        return raw, CodeGenerators.hash_token(raw)

    @staticmethod
    def hash_token(raw: str) -> str:
        return hashlib.sha256(raw.encode()).hexdigest()

    @staticmethod
    def generate_slug(name: str, max_base: int = 40) -> str:
        """'Denzel's Team' -> 'denzels-team-x7k2qp' (6-char random suffix avoids collisions)."""
        ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
        base = re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")[:max_base].strip("-")
        suffix = "".join(secrets.choice("abcdefghijkmnpqrstuvwxyz23456789") for _ in range(6))
        return f"{base or 'workspace'}-{suffix}"


code_generators = CodeGenerators()
