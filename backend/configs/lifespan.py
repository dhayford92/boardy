"""
Application lifespan: database, Redis, and the APScheduler background scheduler.
"""
import logging
from contextlib import asynccontextmanager

import redis.asyncio as aioredis
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import FastAPI

from configs.database import close_db, init_db
from configs.rate_limiting import limiter
from configs.settings import settings

logger = logging.getLogger(__name__)

# Global Redis client (imported as `from configs import redis_client`)
redis_client: aioredis.Redis | None = None

# Background job scheduler
scheduler = AsyncIOScheduler()


async def init_redis() -> aioredis.Redis:
    """Initialize the global Redis connection."""
    global redis_client
    redis_client = await aioredis.from_url(
        settings.REDIS_URL,
        max_connections=settings.REDIS_MAX_CONNECTIONS,
        encoding="utf-8",
        decode_responses=True,
    )
    logger.info("Redis connection established")
    return redis_client


def get_redis_client() -> aioredis.Redis | None:
    """Return the live Redis client (None before startup / after shutdown).

    Import this function, not the module attribute: `configs/__init__.py` re-exports the
    `lifespan` function, which shadows the `configs.lifespan` module on the package, so
    `import configs.lifespan as m` resolves to the function, not this module.
    """
    return redis_client


async def close_redis() -> None:
    global redis_client
    if redis_client:
        await redis_client.aclose()
        logger.info("Redis connection closed")


def _register_scheduled_jobs() -> None:
    """Periodic jobs (docs/ARCHITECTURE.md section 10). Single process, so they run once."""
    from src.services.realtime.realtime_scheduler import RealtimeScheduler

    scheduler.add_job(RealtimeScheduler.compact_idle_documents, trigger="interval", minutes=5,
                      id="compact_idle_documents", replace_existing=True)
    scheduler.add_job(RealtimeScheduler.purge_deleted_boards, trigger="cron", hour=3, minute=0,
                      id="purge_deleted_boards", replace_existing=True)
    scheduler.add_job(RealtimeScheduler.purge_pending_assets, trigger="cron", hour=3, minute=30,
                      id="purge_pending_assets", replace_existing=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting {settings.APP_NAME} v{settings.APP_VERSION}")

    # Optional Sentry init (only when DSN is set)
    if settings.SENTRY_DSN:
        import sentry_sdk
        sentry_sdk.init(
            dsn=settings.SENTRY_DSN,
            traces_sample_rate=0.1,
            environment="development" if settings.DEBUG else "production",
        )
        logger.info("Sentry initialized")

    await init_db()
    logger.info("Database connection established")

    await init_redis()

    app.state.limiter = limiter

    _register_scheduled_jobs()
    scheduler.start()
    logger.info("Scheduler started with %d jobs", len(scheduler.get_jobs()))

    from src.services.realtime.room_manager import room_manager
    room_manager.start()

    from src.services.storage.storage_service import storage_service
    await storage_service.ensure_bucket()  # never raises; problems surface in /health

    yield

    logger.info("Shutting down...")
    scheduler.shutdown(wait=False)
    await room_manager.shutdown()  # flush + compact live boards before the DB closes
    await close_redis()
    await close_db()
    logger.info("Database connection closed")
