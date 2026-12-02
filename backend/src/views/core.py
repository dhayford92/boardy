"""
Core sub-app — mounted at /core. Routers included with the /api/v1 prefix.
"""
from fastapi import FastAPI

from configs.settings import settings

app = FastAPI(
    title=f"{settings.APP_NAME} | Core",
    version=settings.APP_VERSION,
    description="Core domain resources",
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/",
    openapi_url="/openapi.json" if settings.DEBUG else None,
)

API_V1 = settings.API_PREFIX  # "/api/v1"

from src.apps.core.routers.client_board_realtime_router import router as client_realtime_router
from src.apps.core.routers.client_board_sharing_router import asset_router as client_asset_router
from src.apps.core.routers.client_board_sharing_router import router as client_sharing_router
from src.apps.core.routers.client_board_sharing_router import (
    share_link_router as client_share_link_router,
)
from src.apps.core.routers.client_board_versions_router import router as client_versions_router
from src.apps.core.routers.client_boards_router import router as client_boards_router
from src.apps.core.routers.client_boards_router import template_router as client_template_router
from src.apps.core.routers.client_comments_router import router as client_comments_router
from src.apps.core.routers.client_workspaces_router import invite_router as client_invite_router
from src.apps.core.routers.client_workspaces_router import router as client_workspaces_router

app.include_router(client_workspaces_router, prefix=API_V1)
app.include_router(client_invite_router, prefix=API_V1)
app.include_router(client_boards_router, prefix=API_V1)
app.include_router(client_realtime_router, prefix=API_V1)
app.include_router(client_sharing_router, prefix=API_V1)
app.include_router(client_share_link_router, prefix=API_V1)
app.include_router(client_asset_router, prefix=API_V1)
app.include_router(client_comments_router, prefix=API_V1)
app.include_router(client_template_router, prefix=API_V1)
app.include_router(client_versions_router, prefix=API_V1)
