"""
Application Settings using Pydantic Settings.
All configuration is loaded from environment variables with .env support.
UPPER_CASE field names double as the env var names (case_sensitive=False).
"""
from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEFAULT_SECRET = "change-me-in-production"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ──────────────────────────────────────────────────────────
    APP_NAME: str = Field(default="Boardy API", description="Application name")
    APP_VERSION: str = Field(default="0.1.0", description="Application version")
    DEBUG: bool = Field(default=False, description="Debug mode (enables docs)")
    RELOAD: bool = Field(default=False, description="Auto-reload for development")
    LOG_LEVEL: str = Field(default="INFO", description="Logging level")
    API_PREFIX: str = Field(default="/api/v1", description="Version prefix")

    # ── Database (PostgreSQL) ────────────────────────────────────────────────
    DATABASE_URL: str = Field(
        default="postgres://boardy:boardy@localhost:5432/boardy",
        description="Database connection string",
    )
    DATABASE_POOL_SIZE: int = Field(default=20)
    DATABASE_POOL_MAX_OVERFLOW: int = Field(default=10)

    # ── Redis ────────────────────────────────────────────────────────────────
    REDIS_URL: str = Field(default="redis://localhost:6379/0")
    REDIS_MAX_CONNECTIONS: int = Field(default=50)

    # ── JWT ──────────────────────────────────────────────────────────────────
    API_SECRET_KEY: str = Field(default=_DEFAULT_SECRET,
                                description="JWT signing secret (256-bit hex)")
    API_ALGORITHM: str = Field(default="HS256", description="JWT algorithm")
    JWT_ISSUER: str = Field(default="boardy-api")
    JWT_AUDIENCE: str = Field(default="boardy-web")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=60, description="Access token TTL (min)")
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=30, description="Refresh token TTL (days)")
    BCRYPT_ROUNDS: int = Field(default=12, ge=4, le=15,
                               description="bcrypt cost; >=10 enforced when DEBUG=false")

    # ── Frontend ─────────────────────────────────────────────────────────────
    FRONTEND_BASE_URL: str = Field(default="http://localhost:3000")
    PUBLIC_API_URL: str = Field(default="http://localhost:8000",
                                description="API base as the BROWSER reaches it (for ws:// URLs)")

    # ── Realtime (Yjs over WebSocket) ────────────────────────────────────────
    REALTIME_TICKET_SECONDS: int = Field(default=60)
    REALTIME_MAX_MESSAGE_BYTES: int = Field(default=1_048_576)
    REALTIME_MAX_CONNECTIONS_PER_USER: int = Field(default=50)
    REALTIME_FLUSH_INTERVAL_SECONDS: float = Field(default=1.0)
    REALTIME_ROOM_GRACE_SECONDS: float = Field(default=30.0,
                                               description="Keep an empty room before compacting")
    REALTIME_MAX_DOC_BYTES: int = Field(default=20_000_000, description="Soft limit (logged)")
    BOARD_PURGE_AFTER_DAYS: int = Field(default=30)
    # Version history (ADR-029)
    VERSION_AUTO_INTERVAL_SECONDS: float = Field(
        default=1800.0, description="Auto-save a version of a board being edited this often")
    VERSION_AUTO_KEEP: int = Field(default=50, description="Auto versions kept per board")

    # ── Email (pluggable: console | smtp | resend) ───────────────────────────
    MAIL_BACKEND: Literal["console", "smtp", "resend"] = Field(
        default="console", description="console logs emails (dev only), smtp, or resend")
    MAIL_API_KEY: str = Field(default="", description="Resend API key (MAIL_BACKEND=resend)")
    MAIL_FROM: str = Field(default="noreply@boardy.local")
    MAIL_FROM_NAME: str = Field(default="Boardy")
    SMTP_HOST: str = Field(default="localhost")
    SMTP_PORT: int = Field(default=1025)
    SMTP_USERNAME: str = Field(default="")
    SMTP_PASSWORD: str = Field(default="")
    SMTP_STARTTLS: bool = Field(default=False, description="Upgrade with STARTTLS")
    SMTP_USE_TLS: bool = Field(default=False, description="Implicit TLS (port 465)")

    # ── Accounts ─────────────────────────────────────────────────────────────
    REQUIRE_EMAIL_VERIFICATION: bool = Field(
        default=False, description="Block workspace/board APIs until email is verified")
    EMAIL_VERIFY_TOKEN_HOURS: int = Field(default=24)
    PASSWORD_RESET_TOKEN_MINUTES: int = Field(default=30)
    INVITE_EXPIRE_DAYS: int = Field(default=7)

    # ── OAuth (a provider is enabled only when both values are set) ──────────
    GITHUB_CLIENT_ID: str = Field(default="")
    GITHUB_CLIENT_SECRET: str = Field(default="")
    GOOGLE_CLIENT_ID: str = Field(default="")
    GOOGLE_CLIENT_SECRET: str = Field(default="")

    # ── Object storage (any S3-compatible: SeaweedFS in compose, S3, R2, Spaces) ──
    # The bucket is PRIVATE: browsers get short-lived presigned URLs (ADR-008/015).
    BUCKET_ENDPOINT: str = Field(default="http://localhost:8333",
                                 description="Endpoint the API uses (e.g. http://seaweedfs:8333)")
    BUCKET_PUBLIC_ENDPOINT: str = Field(default="",
                                        description="Endpoint the BROWSER uses in presigned URLs "
                                                    "(defaults to BUCKET_ENDPOINT)")
    BUCKET_KEY: str = Field(default="")
    BUCKET_SECRET: str = Field(default="")
    BUCKET_NAME: str = Field(default="boardy")
    BUCKET_REGION: str = Field(default="us-east-1")
    ASSET_MAX_BYTES: int = Field(default=10 * 1024 * 1024)
    ASSET_UPLOAD_URL_SECONDS: int = Field(default=300)
    ASSET_READ_URL_SECONDS: int = Field(default=300)
    THUMBNAIL_MAX_BYTES: int = Field(default=1024 * 1024)  # board preview PNG
    AVATAR_MAX_BYTES: int = Field(default=512 * 1024)  # 256x256 PNG made in the browser
    AVATAR_READ_URL_SECONDS: int = Field(default=3600)  # avatars sit in long-lived UI

    # ── Rate limiting ────────────────────────────────────────────────────────
    RATE_LIMIT_ENABLED: bool = Field(default=True)
    RATE_LIMIT_DEFAULT: str = Field(default="100/minute")

    # ── Monitoring ───────────────────────────────────────────────────────────
    SENTRY_DSN: str | None = Field(default=None, description="Sentry DSN (init only if set)")

    # ── Boot validation ──────────────────────────────────────────────────────
    @model_validator(mode="after")
    def _refuse_weak_secret_in_production(self) -> "Settings":
        # Self-hosters often deploy with the sample config; a known JWT secret would let
        # anyone forge tokens. DEBUG (local dev) keeps the convenience default.
        if not self.DEBUG and (self.API_SECRET_KEY == _DEFAULT_SECRET or len(self.API_SECRET_KEY) < 32):
            raise ValueError(
                "API_SECRET_KEY must be set to a random value of at least 32 characters when "
                "DEBUG=false. Generate one with: python -c \"import secrets; print(secrets.token_hex(32))\""
            )
        return self

    @model_validator(mode="after")
    def _console_mail_is_dev_only(self) -> "Settings":
        # The console backend logs full emails (including verification/reset links).
        if not self.DEBUG and self.MAIL_BACKEND == "console":
            raise ValueError("MAIL_BACKEND=console is for development only; use smtp or resend "
                             "when DEBUG=false.")
        return self

    @model_validator(mode="after")
    def _strong_bcrypt_in_production(self) -> "Settings":
        # Low costs exist only to keep the test suite fast.
        if not self.DEBUG and self.BCRYPT_ROUNDS < 10:
            raise ValueError("BCRYPT_ROUNDS must be at least 10 when DEBUG=false.")
        return self

    # ── Computed properties ──────────────────────────────────────────────────
    @property
    def access_token_ttl_seconds(self) -> int:
        return self.ACCESS_TOKEN_EXPIRE_MINUTES * 60

    @property
    def oauth_providers(self) -> list[str]:
        enabled = []
        if self.GITHUB_CLIENT_ID and self.GITHUB_CLIENT_SECRET:
            enabled.append("github")
        if self.GOOGLE_CLIENT_ID and self.GOOGLE_CLIENT_SECRET:
            enabled.append("google")
        return enabled

    @property
    def refresh_token_ttl_seconds(self) -> int:
        return self.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60


@lru_cache
def get_settings() -> Settings:
    """Cached settings — loaded once per process."""
    return Settings()


settings = get_settings()
