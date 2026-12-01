"""
Board preview thumbnails against real S3-compatible storage (SeaweedFS): presigned PUT,
verification, replacement, permissions, duplicate and purge.
"""
import uuid

import httpx

from configs.settings import settings
from tests.helpers import BOARDS, WORKSPACES, register

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
SHARE = "/core/api/v1/client/share-links"


def _board(client, owner) -> dict:
    ws_id = client.get(WORKSPACES, headers=owner["headers"]).json()["data"][0]["id"]
    return client.post(BOARDS, headers=owner["headers"], json={"workspace_id": ws_id}).json()


def _put(client, headers, board_id, body: bytes) -> dict:
    res = client.post(f"{BOARDS}/{board_id}/thumbnail", headers=headers)
    assert res.status_code == 201, res.text
    ticket = res.json()
    put = httpx.put(ticket["upload_url"], content=body, headers=ticket["upload_headers"])
    assert put.status_code == 200, put.text
    return ticket


def _complete(client, headers, board_id, thumbnail_id):
    return client.post(f"{BOARDS}/{board_id}/thumbnail/complete", headers=headers,
                       json={"thumbnail_id": thumbnail_id})


def _key(board_id, thumbnail_id) -> str:
    return f"{board_id}/thumbnails/{thumbnail_id}.png"


def _head(client, key):
    from src.services.storage.storage_service import storage_service
    return client.portal.call(storage_service.head, key)


def test_upload_shows_in_lists_and_replaces_the_old_one(client, outbox):
    owner = register(client)
    board = _board(client, owner)
    assert board["thumbnail_url"] is None

    first = _put(client, owner["headers"], board["id"], PNG)
    assert first["max_bytes"] == settings.THUMBNAIL_MAX_BYTES
    done = _complete(client, owner["headers"], board["id"], first["thumbnail_id"])
    assert done.status_code == 200, done.text
    assert httpx.get(done.json()["thumbnail_url"]).content == PNG
    again = _complete(client, owner["headers"], board["id"], first["thumbnail_id"])
    assert again.status_code == 200  # idempotent

    detail = client.get(f"{BOARDS}/{board['id']}", headers=owner["headers"]).json()
    assert httpx.get(detail["thumbnail_url"]).content == PNG
    listed = client.get(BOARDS, headers=owner["headers"],
                        params={"workspace_id": board["workspace_id"]}).json()["data"]
    assert next(b for b in listed if b["id"] == board["id"])["thumbnail_url"]
    assert detail["updated_at"] == board["updated_at"]  # a preview isn't a metadata edit

    newer = PNG + b"\x01"
    second = _put(client, owner["headers"], board["id"], newer)
    assert _complete(client, owner["headers"], board["id"], second["thumbnail_id"]).status_code == 200
    detail = client.get(f"{BOARDS}/{board['id']}", headers=owner["headers"]).json()
    assert httpx.get(detail["thumbnail_url"]).content == newer
    assert _head(client, _key(board["id"], first["thumbnail_id"])) is None  # old object deleted


def test_non_png_and_missing_uploads_are_rejected(client, outbox):
    owner = register(client)
    board = _board(client, owner)
    good = _put(client, owner["headers"], board["id"], PNG)
    _complete(client, owner["headers"], board["id"], good["thumbnail_id"])

    bad = _put(client, owner["headers"], board["id"], b"<svg onload=alert(1)></svg>")
    res = _complete(client, owner["headers"], board["id"], bad["thumbnail_id"])
    assert res.status_code == 400 and res.headers["X-Error-Code"] == "ASSET_TYPE_NOT_ALLOWED"
    assert _head(client, _key(board["id"], bad["thumbnail_id"])) is None

    missing = _complete(client, owner["headers"], board["id"], str(uuid.uuid4()))
    assert missing.status_code == 400 and missing.headers["X-Error-Code"] == "INVALID_INPUT"

    detail = client.get(f"{BOARDS}/{board['id']}", headers=owner["headers"]).json()
    assert httpx.get(detail["thumbnail_url"]).content == PNG  # the good preview survived


def test_too_large_is_rejected(client, outbox, monkeypatch):
    owner = register(client)
    board = _board(client, owner)
    monkeypatch.setattr(settings, "THUMBNAIL_MAX_BYTES", 100)
    ticket = _put(client, owner["headers"], board["id"], PNG)
    res = _complete(client, owner["headers"], board["id"], ticket["thumbnail_id"])
    assert res.status_code == 400 and res.headers["X-Error-Code"] == "ASSET_TOO_LARGE"


def test_only_editors_upload_viewers_see_it(client, outbox):
    owner, viewer, outsider = register(client), register(client), register(client)
    board = _board(client, owner)
    ticket = _put(client, owner["headers"], board["id"], PNG)
    link = client.post(f"{BOARDS}/{board['id']}/share-links", headers=owner["headers"],
                       json={"role": "viewer"}).json()
    client.post(f"{SHARE}/{link['url'].rsplit('/', 1)[1]}/join", headers=viewer["headers"])

    assert client.post(f"{BOARDS}/{board['id']}/thumbnail", headers=viewer["headers"]).status_code == 403
    assert _complete(client, viewer["headers"], board["id"], ticket["thumbnail_id"]).status_code == 403
    assert client.post(f"{BOARDS}/{board['id']}/thumbnail", headers=outsider["headers"]).status_code == 404

    _complete(client, owner["headers"], board["id"], ticket["thumbnail_id"])
    shared = client.get(f"{BOARDS}/shared-with-me", headers=viewer["headers"]).json()["data"]
    assert next(b for b in shared if b["id"] == board["id"])["thumbnail_url"]


def test_duplicate_copies_and_purge_removes_everything(client, outbox):
    from datetime import UTC, datetime, timedelta

    from src.apps.core.models.board_model import BoardModel
    from src.services.realtime.realtime_scheduler import RealtimeScheduler

    owner = register(client)
    board = _board(client, owner)
    done = _put(client, owner["headers"], board["id"], PNG)
    _complete(client, owner["headers"], board["id"], done["thumbnail_id"])
    abandoned = _put(client, owner["headers"], board["id"], PNG)  # never completed

    copy = client.post(f"{BOARDS}/{board['id']}/duplicate", headers=owner["headers"]).json()
    assert httpx.get(copy["thumbnail_url"]).content == PNG
    copy_key = client.portal.call(lambda: BoardModel.get(id=copy["id"])).thumbnail_key
    assert copy_key.startswith(f"{copy['id']}/thumbnails/")  # its own object, not shared

    async def purge():
        old = datetime.now(UTC) - timedelta(days=settings.BOARD_PURGE_AFTER_DAYS + 1)
        await BoardModel.filter(id=board["id"]).update(deleted_at=old)
        await RealtimeScheduler.purge_deleted_boards()

    client.portal.call(purge)
    assert _head(client, _key(board["id"], done["thumbnail_id"])) is None
    assert _head(client, _key(board["id"], abandoned["thumbnail_id"])) is None
    assert _head(client, copy_key) is not None  # the copy keeps its preview
