"""
Board version history routers (ADR-029, editors only). Final paths:
  GET  /core/api/v1/client/boards/{board_id}/versions
  POST /core/api/v1/client/boards/{board_id}/versions
  GET  /core/api/v1/client/boards/{board_id}/versions/{version_id}/state   (application/octet-stream)
"""
from uuid import UUID

from fastapi import APIRouter, Request, status
from fastapi.responses import Response

from configs.rate_limiting import RateLimitConfig, limiter
from src.apps.core.controllers.version_controller import VersionController
from src.libs.auth import CurrentVerifiedUser
from src.schemas.core.version_schemas import CreateVersionSchema, VersionListSchema, VersionSchema

router = APIRouter(prefix="/client/boards", tags=["Versions"])


@router.get("/{board_id}/versions", response_model=VersionListSchema)
async def list_versions(auth: CurrentVerifiedUser, board_id: UUID):
    """Saved versions, newest first (editor)."""
    return await VersionController.list_versions(auth, board_id)


@router.post("/{board_id}/versions", response_model=VersionSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def create_version(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                         body: CreateVersionSchema):
    """Save the board as it is now, with a name; `kind: restore` marks a restore point (editor)."""
    return await VersionController.create_version(auth, board_id, body, request)


@router.get("/{board_id}/versions/{version_id}/state", response_class=Response,
            responses={200: {"content": {"application/octet-stream": {}}}})
async def version_state(auth: CurrentVerifiedUser, board_id: UUID, version_id: UUID):
    """The version's Yjs state, to preview or restore in the browser (editor)."""
    return await VersionController.version_state(auth, board_id, version_id)
