"""
Realtime ticket schema (core domain).
"""
from pydantic import BaseModel

from src.apps.core.models.core_enum import BoardRole


class RealtimeTicketSchema(BaseModel):
    ticket: str
    expires_in: int
    role: BoardRole
    ws_url: str  # base URL; the client connects to f"{ws_url}/{board_id}/ws?ticket=..."
