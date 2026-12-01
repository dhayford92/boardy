"""
Template content (ADR-019): built-in ("system") templates defined here as layer lists, and the
Yjs plumbing to turn layers into a board document, or to clean a saved board for reuse.

Document shape (must match the web client, frontend/lib/board/store.ts):
  layers: Map<layer_id, Map<field, value>>   layer_order: Array<layer_id> (back → front)
pycrdt stores numbers as doubles, so the browser reads plain JS numbers.
"""
from dataclasses import dataclass, field
from functools import cache

from pycrdt import Array, Doc, Map

LAYERS = "layers"
ORDER = "layer_order"

AMBER, RED, GREEN, BLUE, PURPLE, PINK, INK, WHITE = (
    "#fbbf24", "#f87171", "#4ade80", "#60a5fa", "#c084fc", "#f472b6", "#1f2937", "#ffffff")


@dataclass(frozen=True)
class SystemTemplate:
    id: str  # "system:<slug>"
    title: str
    description: str
    layers: list[dict] = field(default_factory=list)  # each with "id"; z-order = list order


def _frame(lid, x, y, w, h, title):
    return {"id": lid, "type": "frame", "x": x, "y": y, "width": w, "height": h, "fill": WHITE, "title": title}


def _note(lid, x, y, value, fill=AMBER):
    return {"id": lid, "type": "note", "x": x, "y": y, "width": 160, "height": 160, "fill": fill, "value": value}


def _text(lid, x, y, w, h, value, fill=INK):
    return {"id": lid, "type": "text", "x": x, "y": y, "width": w, "height": h, "fill": fill, "value": value}


def _box(lid, kind, x, y, w, h, fill):
    return {"id": lid, "type": kind, "x": x, "y": y, "width": w, "height": h, "fill": fill}


def _arrow(lid, a, b):
    return {"id": lid, "type": "connector", "from_id": a, "to_id": b, "fill": INK}


def _columns(prefix: str, titles: list[str], notes: list[list[tuple[str, str]]]) -> list[dict]:
    layers: list[dict] = []
    for i, title in enumerate(titles):
        x = i * 440
        layers.append(_frame(f"{prefix}-f{i}", x, 0, 400, 560, title))
    for i, column in enumerate(notes):
        for j, (value, fill) in enumerate(column):
            layers.append(_note(f"{prefix}-n{i}-{j}", i * 440 + 24 + (j % 2) * 184, 24 + (j // 2) * 184, value, fill))
    return layers


SYSTEM_TEMPLATES: list[SystemTemplate] = [
    SystemTemplate(
        "system:kanban", "Kanban", "Track work across To do, Doing and Done.",
        _columns("kb", ["To do", "Doing", "Done"], [
            [("Write the brief", AMBER), ("Collect feedback", AMBER)],
            [("Design review", BLUE)],
            [("Kick-off meeting", GREEN)],
        ]),
    ),
    SystemTemplate(
        "system:retrospective", "Retrospective", "What went well, what to improve, and actions.",
        _columns("retro", ["Went well", "To improve", "Action items"], [
            [("Shipped on time", GREEN)],
            [("Too many meetings", RED)],
            [("Owner + due date for each action", PURPLE)],
        ]),
    ),
    SystemTemplate(
        "system:brainstorm", "Brainstorm", "A central topic with ideas around it.",
        [
            _box("bs-topic", "ellipse", 280, 200, 240, 160, BLUE),
            _text("bs-topic-label", 300, 256, 200, 48, "Topic"),
            _note("bs-1", 0, 0, "Idea", AMBER),
            _note("bs-2", 640, 0, "Idea", PINK),
            _note("bs-3", 0, 400, "Idea", GREEN),
            _note("bs-4", 640, 400, "Idea", PURPLE),
            _arrow("bs-a1", "bs-topic", "bs-1"),
            _arrow("bs-a2", "bs-topic", "bs-2"),
            _arrow("bs-a3", "bs-topic", "bs-3"),
            _arrow("bs-a4", "bs-topic", "bs-4"),
        ],
    ),
    SystemTemplate(
        "system:flowchart", "Flowchart", "Steps and a decision, connected.",
        [
            _box("fc-start", "ellipse", 0, 40, 160, 80, GREEN),
            _text("fc-start-label", 0, 56, 160, 48, "Start"),
            _box("fc-step", "rectangle", 240, 40, 180, 80, BLUE),
            _text("fc-step-label", 240, 56, 180, 48, "Do the thing"),
            _box("fc-decide", "rectangle", 500, 30, 180, 100, AMBER),
            _text("fc-decide-label", 500, 56, 180, 48, "Done?"),
            _box("fc-end", "ellipse", 760, 40, 160, 80, RED),
            _text("fc-end-label", 760, 56, 160, 48, "End"),
            _arrow("fc-a1", "fc-start", "fc-step"),
            _arrow("fc-a2", "fc-step", "fc-decide"),
            _arrow("fc-a3", "fc-decide", "fc-end"),
        ],
    ),
]
SYSTEM_BY_ID = {t.id: t for t in SYSTEM_TEMPLATES}


def _numbers_as_floats(value):
    # bool is an int subclass: keep it a bool
    return float(value) if isinstance(value, int) and not isinstance(value, bool) else value


def build_state(layers: list[dict]) -> bytes:
    """A complete Yjs update for a document holding `layers` (in z-order)."""
    doc = Doc()
    lmap = doc.get(LAYERS, type=Map)
    order = doc.get(ORDER, type=Array)
    with doc.transaction():
        for layer in layers:
            fields = {k: _numbers_as_floats(v) for k, v in layer.items() if k != "id"}
            lmap[layer["id"]] = Map(fields)
            order.append(layer["id"])
    return doc.get_update()


# Built-in layouts start at (0, 0); new boards open with the camera at the origin, where the
# toolbar (left) and the board bar (top) would cover the first column and the frame titles.
SYSTEM_ORIGIN = (120.0, 120.0)


@cache
def system_state(template_id: str) -> bytes:
    dx, dy = SYSTEM_ORIGIN
    layers = [{**layer, "x": layer["x"] + dx, "y": layer["y"] + dy} if "x" in layer else layer
              for layer in SYSTEM_BY_ID[template_id].layers]
    return build_state(layers)


def strip_images(state: bytes) -> tuple[bytes, int, int]:
    """Remove image layers (and connectors attached to them) from a board's state.
    Returns (new state, images removed, layers left). Image assets belong to their source
    board, so a board made from a template couldn't load them (ADR-019)."""
    doc = Doc()
    doc.apply_update(state)
    lmap = doc.get(LAYERS, type=Map)
    order = doc.get(ORDER, type=Array)
    images = {lid for lid, layer in lmap.items() if isinstance(layer, Map) and layer.get("type") == "image"}
    doomed = set(images) | {
        lid for lid, layer in lmap.items()
        if isinstance(layer, Map) and layer.get("type") == "connector"
        and (layer.get("from_id") in images or layer.get("to_id") in images)
    }
    with doc.transaction():
        for lid in doomed:
            del lmap[lid]
        for i in reversed(range(len(order))):
            if order[i] in doomed:
                del order[i]
    return doc.get_update(), len(images), len(lmap)
