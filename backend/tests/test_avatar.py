"""
Profile picture upload against real S3-compatible storage (SeaweedFS): presigned PUT,
verification, replacement, removal, and cleanup on account deletion.
"""
import uuid

import httpx

from configs.settings import settings
from tests.helpers import PROFILE, register

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200


def _put(client, headers, body: bytes) -> dict:
    res = client.post(f"{PROFILE}/avatar", headers=headers)
    assert res.status_code == 201, res.text
    ticket = res.json()
    put = httpx.put(ticket["upload_url"], content=body, headers=ticket["upload_headers"])
    assert put.status_code == 200, put.text
    return ticket


def _complete(client, headers, avatar_id):
    return client.post(f"{PROFILE}/avatar/complete", headers=headers, json={"avatar_id": avatar_id})


def _head(client, key):
    from src.services.storage.storage_service import storage_service
    return client.portal.call(storage_service.head, key)


def _key(user_id, avatar_id) -> str:
    return f"avatars/{user_id}/{avatar_id}.png"


def test_upload_replace_and_shown_to_others(client, outbox):
    me = register(client)
    assert me["user"]["avatar_url"] is None

    first = _put(client, me["headers"], PNG)
    assert first["max_bytes"] == settings.AVATAR_MAX_BYTES
    done = _complete(client, me["headers"], first["avatar_id"])
    assert done.status_code == 200, done.text
    assert httpx.get(done.json()["avatar_url"]).content == PNG
    assert _complete(client, me["headers"], first["avatar_id"]).status_code == 200  # idempotent

    profile = client.get(PROFILE, headers=me["headers"]).json()
    assert httpx.get(profile["avatar_url"]).content == PNG

    newer = PNG + b"\x01"
    second = _put(client, me["headers"], newer)
    assert _complete(client, me["headers"], second["avatar_id"]).status_code == 200
    assert httpx.get(client.get(PROFILE, headers=me["headers"]).json()["avatar_url"]).content == newer
    assert _head(client, _key(me["user"]["id"], first["avatar_id"])) is None  # old object deleted

    # Members lists use the same URL logic.
    ws_id = client.get("/core/api/v1/client/workspaces", headers=me["headers"]).json()["data"][0]["id"]
    members = client.get(f"/core/api/v1/client/workspaces/{ws_id}/members", headers=me["headers"]).json()
    assert httpx.get(members["data"][0]["avatar_url"]).content == newer


def test_rejects_non_png_missing_and_other_users_ids(client, outbox, monkeypatch):
    me, other = register(client), register(client)
    bad = _put(client, me["headers"], b"<svg onload=alert(1)></svg>")
    res = _complete(client, me["headers"], bad["avatar_id"])
    assert res.status_code == 400 and res.headers["X-Error-Code"] == "ASSET_TYPE_NOT_ALLOWED"
    assert _head(client, _key(me["user"]["id"], bad["avatar_id"])) is None

    missing = _complete(client, me["headers"], str(uuid.uuid4()))
    assert missing.status_code == 400 and missing.headers["X-Error-Code"] == "INVALID_INPUT"

    # Keys are built from the caller's own id, so someone else's upload id finds nothing.
    mine = _put(client, me["headers"], PNG)
    stolen = _complete(client, other["headers"], mine["avatar_id"])
    assert stolen.status_code == 400 and stolen.headers["X-Error-Code"] == "INVALID_INPUT"

    monkeypatch.setattr(settings, "AVATAR_MAX_BYTES", 100)
    big = _complete(client, me["headers"], mine["avatar_id"])
    assert big.status_code == 400 and big.headers["X-Error-Code"] == "ASSET_TOO_LARGE"
    assert client.get(PROFILE, headers=me["headers"]).json()["avatar_url"] is None


def test_remove_goes_back_to_initials(client, outbox):
    me = register(client)
    ticket = _put(client, me["headers"], PNG)
    _complete(client, me["headers"], ticket["avatar_id"])
    res = client.delete(f"{PROFILE}/avatar", headers=me["headers"])
    assert res.status_code == 200 and res.json()["avatar_url"] is None
    assert _head(client, _key(me["user"]["id"], ticket["avatar_id"])) is None
    assert client.delete(f"{PROFILE}/avatar", headers=me["headers"]).status_code == 200  # idempotent


def test_account_deletion_removes_avatar_files(client, outbox):
    me = register(client)
    done = _put(client, me["headers"], PNG)
    _complete(client, me["headers"], done["avatar_id"])
    abandoned = _put(client, me["headers"], PNG)  # never completed
    assert client.delete(PROFILE, headers=me["headers"]).status_code == 200
    assert _head(client, _key(me["user"]["id"], done["avatar_id"])) is None
    assert _head(client, _key(me["user"]["id"], abandoned["avatar_id"])) is None
