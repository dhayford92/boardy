"""
Object storage (S3-compatible) behind a PRIVATE bucket (ADR-008/015).

Two boto3 clients because a presigned URL's signature covers its host:
- `_internal` talks to BUCKET_ENDPOINT from inside the network (head/read/delete/bucket setup);
- `_public` only *signs* URLs for BUCKET_PUBLIC_ENDPOINT, the host the browser can reach.
boto3 is synchronous; network calls run in a thread so they never block the event loop.
"""
import asyncio
import logging

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from configs.settings import settings

logger = logging.getLogger(__name__)


def _client(endpoint: str):
    return boto3.client(
        "s3", endpoint_url=endpoint, region_name=settings.BUCKET_REGION,
        aws_access_key_id=settings.BUCKET_KEY or None,
        aws_secret_access_key=settings.BUCKET_SECRET or None,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"},
                      connect_timeout=3, read_timeout=10, retries={"max_attempts": 2}),
    )


class StorageService:
    def __init__(self) -> None:
        self._internal = _client(settings.BUCKET_ENDPOINT)
        self._public = _client(settings.BUCKET_PUBLIC_ENDPOINT or settings.BUCKET_ENDPOINT)
        self.bucket = settings.BUCKET_NAME

    # ── setup / health ───────────────────────────────────────────────────────
    async def ensure_bucket(self) -> None:
        """Create the bucket if missing and try to set CORS for browser uploads. Never raises:
        storage problems show up in /health instead of preventing startup."""
        def _setup() -> None:
            try:
                self._internal.head_bucket(Bucket=self.bucket)
            except ClientError:
                self._internal.create_bucket(Bucket=self.bucket)
                logger.info("Created storage bucket %s", self.bucket)
            try:
                self._internal.put_bucket_cors(Bucket=self.bucket, CORSConfiguration={"CORSRules": [{
                    "AllowedOrigins": [settings.FRONTEND_BASE_URL.rstrip("/")],
                    "AllowedMethods": ["PUT", "GET", "HEAD"], "AllowedHeaders": ["*"],
                    "MaxAgeSeconds": 3600}]})
            except ClientError as e:
                # SeaweedFS answers NotImplemented and already allows any origin; on S3/R2/Spaces
                # a failure here means browser uploads will be blocked: say so loudly.
                logger.warning("Could not set bucket CORS (%s). Browser uploads need CORS for %s.",
                               e.response.get("Error", {}).get("Code"), settings.FRONTEND_BASE_URL)
        try:
            await asyncio.to_thread(_setup)
        except Exception as e:  # noqa: BLE001
            logger.error("Storage bucket setup failed: %s", e)

    async def ping(self) -> bool:
        try:
            await asyncio.to_thread(self._internal.head_bucket, Bucket=self.bucket)
            return True
        except Exception:  # noqa: BLE001
            return False

    # ── presigned URLs (pure signing, no network) ────────────────────────────
    def upload_url(self, key: str, content_type: str) -> str:
        """Presigned PUT; the browser must send exactly this Content-Type."""
        return self._public.generate_presigned_url(
            "put_object", Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type},
            ExpiresIn=settings.ASSET_UPLOAD_URL_SECONDS)

    def read_url(self, key: str) -> str:
        return self._public.generate_presigned_url(
            "get_object", Params={"Bucket": self.bucket, "Key": key},
            ExpiresIn=settings.ASSET_READ_URL_SECONDS)

    # ── object operations ────────────────────────────────────────────────────
    async def head(self, key: str) -> dict | None:
        try:
            return await asyncio.to_thread(self._internal.head_object, Bucket=self.bucket, Key=key)
        except ClientError:
            return None

    async def read_prefix(self, key: str, length: int = 16) -> bytes:
        def _read() -> bytes:
            obj = self._internal.get_object(Bucket=self.bucket, Key=key, Range=f"bytes=0-{length - 1}")
            return obj["Body"].read()
        return await asyncio.to_thread(_read)

    async def delete(self, key: str) -> None:
        try:
            await asyncio.to_thread(self._internal.delete_object, Bucket=self.bucket, Key=key)
        except ClientError as e:
            logger.warning("Storage delete failed for %s: %s", key, e)


storage_service = StorageService()
