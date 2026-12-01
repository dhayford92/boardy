"""
y-protocols framing helpers (the wire format y-websocket speaks), on top of pycrdt.

Message = [type: varuint][...]:
  SYNC (0)            [0][subtype][len][payload]  subtype: STEP1=0 (state vector),
                                                  STEP2=1 / UPDATE=2 (document update)
  AWARENESS (1)       [1][len][awareness update]
                      awareness update = [count] then per client [client_id][clock][json state]
  QUERY_AWARENESS (3) [3]                         client asks for all awareness states
pycrdt's handle_sync_message() takes the SYNC message *without* its leading type byte.
"""
from dataclasses import dataclass

from pycrdt import Decoder, Encoder, YMessageType, YSyncMessageType, create_awareness_message

MESSAGE_QUERY_AWARENESS = 3
# Boardy's own server → client event (ADR-018): no payload, it only means "comments on this
# board changed, refetch them". y-websocket lets clients register handlers per type.
MESSAGE_COMMENTS_CHANGED = 100


@dataclass(frozen=True)
class AwarenessEntry:
    client_id: int
    clock: int
    state: str  # JSON text; "null" means the client went away


def message_type(message: bytes) -> int | None:
    return message[0] if message else None


def sync_subtype(message: bytes) -> int | None:
    return message[1] if len(message) > 1 and message[0] == YMessageType.SYNC else None


def is_document_write(message: bytes) -> bool:
    """STEP2 and UPDATE carry document changes; STEP1 only asks for state."""
    return sync_subtype(message) in (YSyncMessageType.SYNC_STEP2, YSyncMessageType.SYNC_UPDATE)


def sync_payload(message: bytes) -> bytes:
    """The update bytes inside a STEP2/UPDATE message."""
    decoder = Decoder(message[2:])
    payload = decoder.read_message()
    return payload or b""


def parse_awareness(message: bytes) -> list[AwarenessEntry]:
    """Parse a full AWARENESS message ([1][len][update]). Raises on malformed input."""
    outer = Decoder(message[1:])
    update = outer.read_message()
    if update is None:
        return []
    decoder = Decoder(update)
    entries = []
    for _ in range(decoder.read_var_uint()):
        client_id = decoder.read_var_uint()
        clock = decoder.read_var_uint()
        entries.append(AwarenessEntry(client_id, clock, decoder.read_var_string()))
    return entries


def encode_awareness(entries: list[AwarenessEntry]) -> bytes:
    """Build a full AWARENESS message from entries."""
    encoder = Encoder()
    encoder.write_var_uint(len(entries))
    for e in entries:
        encoder.write_var_uint(e.client_id)
        encoder.write_var_uint(e.clock)
        # Not encoder.write_var_string(): pycrdt prefixes len(text) (characters), but the
        # protocol needs the UTF-8 *byte* length; non-ASCII names would corrupt the frame.
        state = e.state.encode("utf-8")
        encoder.write_var_uint(len(state))
        encoder.stream.append(state)
    return create_awareness_message(encoder.to_bytes())
