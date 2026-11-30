"""
Test harness. Runs against real Postgres + Redis (compose locally, service containers in CI):
- a throwaway database `<db>_test` is recreated per session and built by running the real
  Aerich migrations (so the migrations themselves are tested);
- Redis DB 15 is flushed per session;
- rate limiting is off, email goes to an in-memory outbox, GitHub OAuth is "enabled" with
  fake credentials (provider HTTP calls are monkeypatched in the tests).
The environment MUST be set before anything imports `configs`, hence the top of this file.
"""
import asyncio
import os
import re
from urllib.parse import urlsplit, urlunsplit

_BASE_DB = os.environ.get("DATABASE_URL", "postgres://boardy:boardy@localhost:5432/boardy")
_parts = urlsplit(_BASE_DB)
TEST_DB_NAME = f"{_parts.path.lstrip('/')}_test"
TEST_DATABASE_URL = urlunsplit(_parts._replace(path=f"/{TEST_DB_NAME}"))
_redis_base = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

os.environ.update({
    "DEBUG": "true",
    "DATABASE_URL": TEST_DATABASE_URL,
    "REDIS_URL": re.sub(r"/\d+$", "/15", _redis_base),
    "RATE_LIMIT_ENABLED": "false",
    "BCRYPT_ROUNDS": "4",  # production default is 12; tests only need correctness
    "MAIL_BACKEND": "console",
    "FRONTEND_BASE_URL": "http://frontend.test",
    "GITHUB_CLIENT_ID": "test-github-id",
    "GITHUB_CLIENT_SECRET": "test-github-secret",
    "GOOGLE_CLIENT_ID": "",
    "GOOGLE_CLIENT_SECRET": "",
    # Object storage: the compose SeaweedFS (or CI's) with a separate test bucket.
    "BUCKET_ENDPOINT": os.environ.get("BUCKET_ENDPOINT", "http://localhost:8333"),
    "BUCKET_PUBLIC_ENDPOINT": "",
    "BUCKET_KEY": os.environ.get("BUCKET_KEY", "boardy"),
    "BUCKET_SECRET": os.environ.get("BUCKET_SECRET", "boardy-dev-storage-secret"),
    "BUCKET_NAME": "boardy-test",
})

import asyncpg  # noqa: E402
import pytest  # noqa: E402
import redis as sync_redis  # noqa: E402
from aerich import Command  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from tortoise import Tortoise  # noqa: E402

from configs.database import tortoise_config  # noqa: E402
from configs.settings import settings  # noqa: E402
from src.services.email.email_service import EmailService  # noqa: E402


async def _recreate_database() -> None:
    admin_url = urlunsplit(_parts._replace(path="/postgres"))
    conn = await asyncpg.connect(admin_url)
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{TEST_DB_NAME}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{TEST_DB_NAME}"')
    finally:
        await conn.close()
    command = Command(tortoise_config=tortoise_config, app="models",
                      location=os.path.join(os.path.dirname(__file__), "..", "migrations"))
    await command.init()
    await command.upgrade(run_in_transaction=True)
    await Tortoise.close_connections()


@pytest.fixture(scope="session", autouse=True)
def _test_infrastructure():
    asyncio.run(_recreate_database())
    sync_redis.from_url(settings.REDIS_URL).flushdb()
    yield


@pytest.fixture(scope="session")
def client(_test_infrastructure):
    from main import app
    with TestClient(app) as c:  # runs the lifespan once for the whole session
        yield c


class Outbox(list):
    def last_link(self, marker: str) -> str:
        """Return the URL containing `marker` from the most recent matching email."""
        for mail in reversed(self):
            match = re.search(rf'href="([^"]*{re.escape(marker)}[^"]*)"', mail["html"])
            if match:
                return match.group(1)
        raise AssertionError(f"no email with a link containing {marker!r}")


@pytest.fixture
def outbox(monkeypatch) -> Outbox:
    sent = Outbox()

    async def _capture(self, to, subject, html):
        sent.append({"to": to, "subject": subject, "html": html})

    monkeypatch.setattr(EmailService, "_deliver", _capture)
    return sent
