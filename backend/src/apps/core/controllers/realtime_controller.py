"""
Realtime: issue WS tickets and admit WebSocket connections into board rooms.
"""
import logging
from uuid import UUID

from fastapi import HTTPException, WebSocket

from configs.settings import settings
from src.apps.users.models.user_model import UserModel
from src.schemas.core.realtime_schemas import RealtimeTicketSchema
from src.services.access.access_service import BoardAccessService
from src.services.realtime.room_manager import CLOSE_ACCESS_REVOKED, CLOSE_BOARD_GONE, room_manager
from src.services.realtime.ticket_service import Ticket, TicketService

logger = logging.getLogger(__name__)

CLOSE_BAD_TICKET = 4401
WS_PATH = "/core/api/v1/client/boards"


def _ws_base_url() -> str:
    base = settings.PUBLIC_API_URL.rstrip("/")
    scheme = "wss://" if base.startswith("https://") else "ws://"
    return scheme + base.split("://", 1)[-1] + WS_PATH


def _allowed_origins() -> set[str]:
    origins = {settings.FRONTEND_BASE_URL.rstrip("/")}
    if settings.DEBUG:
        origins.add("http://localhost:3000")
    return origins


class RealtimeController:
    @staticmethod
    async def issue_ticket(auth, board_id: UUID) -> RealtimeTicketSchema:
        _, role, _ = await BoardAccessService.require(board_id, auth.user_id)
        user = await UserModel.get(id=auth.user_id)
        return RealtimeTicketSchema(
            ticket=TicketService.issue(auth.user_id, board_id, role, user.full_name),
            expires_in=settings.REALTIME_TICKET_SECONDS, role=role, ws_url=_ws_base_url())

    @staticmethod
    async def connect(ws: WebSocket, board_id: UUID, ticket_token: str | None) -> None:
        # Accept first: close codes only reach the browser after the handshake, and the client
        # needs them to tell "fetch a new ticket" (4401) from "stop" (4403/4404).
        await ws.accept()
        origin = (ws.headers.get("origin") or "").rstrip("/")
        if origin not in _allowed_origins():
            await ws.close(code=CLOSE_ACCESS_REVOKED, reason="Origin not allowed")
            return
        ticket = await TicketService.redeem(ticket_token or "", board_id)
        if ticket is None:
            await ws.close(code=CLOSE_BAD_TICKET, reason="Invalid or expired ticket")
            return
        try:  # access may have changed since the ticket was minted
            board, role, _ = await BoardAccessService.require(board_id, ticket.user_id)
        except HTTPException:
            await ws.close(code=CLOSE_BOARD_GONE, reason="Board not available")
            return
        fresh = Ticket(user_id=ticket.user_id, board_id=board_id, role=role,
                       full_name=ticket.full_name)
        await room_manager.serve(ws, fresh, board)
