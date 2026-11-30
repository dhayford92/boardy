"""
Realtime routers. Final paths:
  POST /core/api/v1/client/boards/{board_id}/realtime-ticket
  WS   /core/api/v1/client/boards/{board_id}/ws?ticket=...
"""
from uuid import UUID

from fastapi import APIRouter, Request, WebSocket

from configs.rate_limiting import RateLimitConfig, limiter
from src.apps.core.controllers.realtime_controller import RealtimeController
from src.libs.auth import CurrentVerifiedUser
from src.schemas.core.realtime_schemas import RealtimeTicketSchema

router = APIRouter(prefix="/client/boards", tags=["Realtime"])


@router.post("/{board_id}/realtime-ticket", response_model=RealtimeTicketSchema)
@limiter.limit(RateLimitConfig.REALTIME_TICKET)
async def realtime_ticket(request: Request, auth: CurrentVerifiedUser, board_id: UUID):
    """Short-lived, single-use ticket for the board's WebSocket."""
    return await RealtimeController.issue_ticket(auth, board_id)


@router.websocket("/{board_id}/ws")
async def board_socket(websocket: WebSocket, board_id: UUID, ticket: str | None = None):
    """Yjs sync + awareness (y-websocket protocol)."""
    await RealtimeController.connect(websocket, board_id, ticket)
