"""
WebSocket tickets: the browser never holds a session JWT (httpOnly cookies), so a server action
mints a short-lived, single-use, board-bound ticket for the WS handshake (?ticket=).
"""
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from jose import JWTError

from configs.lifespan import get_redis_client
from configs.settings import settings
from src.apps.core.models.core_enum import BoardRole
from src.services.auth import JWTService

WS_TICKET = "ws_ticket"


@dataclass(frozen=True)
class Ticket:
    user_id: UUID
    board_id: UUID
    role: BoardRole
    full_name: str


class TicketService:
    @staticmethod
    def issue(user_id: UUID, board_id: UUID, role: BoardRole, full_name: str) -> str:
        token, _, _ = JWTService.create_purpose_token(
            user_id, WS_TICKET, timedelta(seconds=settings.REALTIME_TICKET_SECONDS),
            claims={"board_id": str(board_id), "role": role.value, "name": full_name})
        return token

    @staticmethod
    async def redeem(token: str, board_id: UUID) -> Ticket | None:
        """Verify signature/expiry/board and burn the ticket. None if anything is off."""
        try:
            payload = JWTService.verify_token(token, token_type=WS_TICKET)
        except JWTError:
            return None
        if payload.get("board_id") != str(board_id):
            return None
        # Single use: SET NX on the jti; a replayed URL (logs, history) is useless.
        claimed = await get_redis_client().set(f"ws_ticket:used:{payload['jti']}", "1",
                                               nx=True, ex=settings.REALTIME_TICKET_SECONDS + 5)
        if not claimed:
            return None
        return Ticket(user_id=UUID(payload["sub"]), board_id=board_id,
                      role=BoardRole(payload["role"]), full_name=payload.get("name", ""))
