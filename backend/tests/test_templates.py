"""
Board templates (ADR-019): built-in templates, save-as-template (images left out), creating
boards from templates, previews, permissions and deletion.
"""
import uuid

import httpx

from src.services.templates.template_docs import SYSTEM_TEMPLATES, build_state
from tests.helpers import BOARDS, WORKSPACES, register
from tests.test_comments import _guest
from tests.test_realtime import ORIGIN, YClient, _ticket
from tests.test_thumbnails import PNG
from tests.test_thumbnails import _complete as complete_thumbnail
from tests.test_thumbnails import _put as put_thumbnail

TEMPLATES = "/core/api/v1/client/templates"
CONTENT = [
    {"id": "r1", "type": "rectangle", "x": 0, "y": 0, "width": 120, "height": 80, "fill": "#60a5fa"},
    {"id": "n1", "type": "note", "x": 200, "y": 0, "width": 160, "height": 160, "fill": "#fbbf24", "value": "Hi"},
    {"id": "img", "type": "image", "asset_id": str(uuid.uuid4()), "x": 0, "y": 200, "width": 50, "height": 50,
     "fill": "#ffffff"},
    {"id": "c1", "type": "connector", "from_id": "r1", "to_id": "n1", "fill": "#1f2937"},
    {"id": "c2", "type": "connector", "from_id": "img", "to_id": "n1", "fill": "#1f2937"},
]


def _workspace_id(client, user) -> str:
    return client.get(WORKSPACES, headers=user["headers"]).json()["data"][0]["id"]


def _board(client, user, **extra) -> dict:
    res = client.post(BOARDS, headers=user["headers"], json={"workspace_id": _workspace_id(client, user), **extra})
    assert res.status_code == 201, res.text
    return res.json()


def _fill(client, board_id: str, layers: list[dict]) -> None:
    from src.services.realtime.document_store import DocumentStore
    client.portal.call(DocumentStore.compact, uuid.UUID(board_id), build_state(layers), [])


def _layers(client, user, board_id: str) -> dict:
    """The board's document as a fresh client sees it."""
    ticket = _ticket(client, user["headers"], board_id)["ticket"]
    with client.websocket_connect(f"{BOARDS}/{board_id}/ws?ticket={ticket}", headers=ORIGIN) as ws:
        return {k: dict(v) for k, v in YClient(ws).handshake().layers.items()}


def test_builtin_templates_listed_and_usable(client, outbox):
    me = register(client)
    listed = client.get(TEMPLATES, headers=me["headers"], params={"workspace_id": _workspace_id(client, me)}).json()
    assert [t["id"] for t in listed["system"]] == [t.id for t in SYSTEM_TEMPLATES]
    assert listed["workspace"] == []
    kanban = next(t for t in listed["system"] if t["id"] == "system:kanban")
    assert kanban["layers"] and all("id" in layer for layer in kanban["layers"])

    board = _board(client, me, title="Sprint", template_id="system:kanban")
    layers = _layers(client, me, board["id"])
    assert len(layers) == len(kanban["layers"])
    assert {layer["title"] for layer in layers.values() if layer["type"] == "frame"} == {"To do", "Doing", "Done"}


def test_save_as_template_and_create_from_it(client, outbox):
    me = register(client)
    source = _board(client, me, title="Team ritual")
    _fill(client, source["id"], CONTENT)

    res = client.post(f"{BOARDS}/{source['id']}/save-as-template", headers=me["headers"], json={})
    assert res.status_code == 201, res.text
    saved = res.json()
    assert saved["title"] == "Team ritual" and saved["images_removed"] == 1
    assert saved["layer_count"] == 3  # rectangle, note, connector between them
    assert saved["can_delete"] and saved["thumbnail_url"] is None

    listed = client.get(TEMPLATES, headers=me["headers"], params={"workspace_id": source["workspace_id"]}).json()
    assert [t["id"] for t in listed["workspace"]] == [saved["id"]]

    board = _board(client, me, template_id=saved["id"])
    layers = _layers(client, me, board["id"])
    assert set(layers) == {"r1", "n1", "c1"}
    assert layers["n1"]["value"] == "Hi"
    # Templates aren't boards: they never show up in board lists.
    titles = [b["title"] for b in client.get(BOARDS, headers=me["headers"],
                                              params={"workspace_id": source["workspace_id"]}).json()["data"]]
    assert sorted(titles) == ["Team ritual", "Untitled"]


def test_preview_is_copied_when_nothing_was_removed(client, outbox):
    me = register(client)
    source = _board(client, me)
    _fill(client, source["id"], CONTENT[:2])
    ticket = put_thumbnail(client, me["headers"], source["id"], PNG)
    complete_thumbnail(client, me["headers"], source["id"], ticket["thumbnail_id"])

    saved = client.post(f"{BOARDS}/{source['id']}/save-as-template", headers=me["headers"],
                        json={"title": "With preview"}).json()
    assert saved["title"] == "With preview" and httpx.get(saved["thumbnail_url"]).content == PNG
    board = _board(client, me, template_id=saved["id"])
    assert httpx.get(board["thumbnail_url"]).content == PNG

    from src.services.storage.storage_service import storage_service
    key = f"templates/{source['workspace_id']}/{saved['id']}.png"
    assert client.portal.call(storage_service.head, key) is not None
    assert client.delete(f"{TEMPLATES}/{saved['id']}", headers=me["headers"]).status_code == 200
    assert client.portal.call(storage_service.head, key) is None
    assert client.post(BOARDS, headers=me["headers"],
                       json={"workspace_id": source["workspace_id"], "template_id": saved["id"]}).status_code == 404


def test_rules_and_errors(client, outbox):
    me, other = register(client), register(client)
    empty = _board(client, me)
    res = client.post(f"{BOARDS}/{empty['id']}/save-as-template", headers=me["headers"], json={})
    assert res.status_code == 400

    only_image = _board(client, me)
    _fill(client, only_image["id"], [CONTENT[2]])
    res = client.post(f"{BOARDS}/{only_image['id']}/save-as-template", headers=me["headers"], json={})
    assert res.status_code == 400 and "images" in res.json()["detail"]

    source = _board(client, me)
    _fill(client, source["id"], CONTENT[:2])
    guest_editor = _guest(client, me, source["id"], "editor")
    assert client.post(f"{BOARDS}/{source['id']}/save-as-template", headers=guest_editor["headers"],
                       json={}).status_code == 403
    viewer = _guest(client, me, source["id"], "viewer")
    assert client.post(f"{BOARDS}/{source['id']}/save-as-template", headers=viewer["headers"],
                       json={}).status_code == 403
    saved = client.post(f"{BOARDS}/{source['id']}/save-as-template", headers=me["headers"], json={}).json()

    # Another workspace can't list, use or delete it.
    other_ws = _workspace_id(client, other)
    assert client.get(TEMPLATES, headers=other["headers"],
                      params={"workspace_id": source["workspace_id"]}).status_code == 404
    assert client.post(BOARDS, headers=other["headers"],
                       json={"workspace_id": other_ws, "template_id": saved["id"]}).status_code == 404
    assert client.delete(f"{TEMPLATES}/{saved['id']}", headers=other["headers"]).status_code == 404

    for bad in ["system:nope", str(uuid.uuid4()), "not-a-uuid"]:
        assert client.post(BOARDS, headers=me["headers"],
                           json={"workspace_id": source["workspace_id"], "template_id": bad}).status_code == 404
