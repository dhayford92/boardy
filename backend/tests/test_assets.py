"""
Image assets against real S3-compatible storage (SeaweedFS): presigned PUT straight to storage,
server-side verification, presigned reads, and the permission rules.
"""
import httpx

from configs.settings import settings
from tests.helpers import BOARDS, WORKSPACES, register

ASSETS = "/core/api/v1/client/assets"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
SHARE = "/core/api/v1/client/share-links"


def _board(client, owner) -> dict:
    ws_id = client.get(WORKSPACES, headers=owner["headers"]).json()["data"][0]["id"]
    return client.post(BOARDS, headers=owner["headers"], json={"workspace_id": ws_id}).json()


def _upload(client, headers, board_id, body: bytes, content_type="image/png", declared=None) -> dict:
    res = client.post(f"{BOARDS}/{board_id}/assets", headers=headers,
                      json={"content_type": content_type, "size_bytes": declared or len(body)})
    assert res.status_code == 201, res.text
    ticket = res.json()
    put = httpx.put(ticket["upload_url"], content=body, headers=ticket["upload_headers"])
    assert put.status_code == 200, put.text
    return ticket


def test_upload_verify_and_read_back(client, outbox):
    owner = register(client)
    board = _board(client, owner)
    ticket = _upload(client, owner["headers"], board["id"], PNG)
    assert ticket["expires_in"] == settings.ASSET_UPLOAD_URL_SECONDS
    done = client.post(f"{ASSETS}/{ticket['asset_id']}/complete", headers=owner["headers"],
                       json={"width": 640, "height": 480})
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "ready" and done.json()["size_bytes"] == len(PNG)
    again = client.post(f"{ASSETS}/{ticket['asset_id']}/complete", headers=owner["headers"], json={})
    assert again.status_code == 200  # idempotent

    read = client.get(f"{ASSETS}/{ticket['asset_id']}", headers=owner["headers"]).json()
    assert httpx.get(read["url"]).content == PNG


def test_file_that_lies_about_its_type_is_rejected_and_deleted(client, outbox):
    owner = register(client)
    board = _board(client, owner)
    html = b"<html><script>alert(1)</script></html>"
    ticket = _upload(client, owner["headers"], board["id"], html)
    res = client.post(f"{ASSETS}/{ticket['asset_id']}/complete", headers=owner["headers"], json={})
    assert res.status_code == 400 and res.headers["X-Error-Code"] == "ASSET_TYPE_NOT_ALLOWED"
    assert client.get(f"{ASSETS}/{ticket['asset_id']}", headers=owner["headers"]).status_code == 404


def test_size_and_type_limits(client, outbox):
    owner = register(client)
    board = _board(client, owner)
    too_big = client.post(f"{BOARDS}/{board['id']}/assets", headers=owner["headers"],
                          json={"content_type": "image/png", "size_bytes": settings.ASSET_MAX_BYTES + 1})
    assert too_big.status_code == 400 and too_big.headers["X-Error-Code"] == "ASSET_TOO_LARGE"
    svg = client.post(f"{BOARDS}/{board['id']}/assets", headers=owner["headers"],
                      json={"content_type": "image/svg+xml", "size_bytes": 10})
    assert svg.status_code == 422


def test_unfinished_upload_is_not_readable(client, outbox):
    owner = register(client)
    board = _board(client, owner)
    ticket = client.post(f"{BOARDS}/{board['id']}/assets", headers=owner["headers"],
                         json={"content_type": "image/png", "size_bytes": 10}).json()
    assert client.get(f"{ASSETS}/{ticket['asset_id']}", headers=owner["headers"]).status_code == 404
    missing = client.post(f"{ASSETS}/{ticket['asset_id']}/complete", headers=owner["headers"], json={})
    assert missing.status_code == 400  # nothing was uploaded


def test_permissions_viewer_reads_outsider_sees_nothing(client, outbox):
    owner, viewer, outsider = register(client), register(client), register(client)
    board = _board(client, owner)
    ticket = _upload(client, owner["headers"], board["id"], PNG)
    client.post(f"{ASSETS}/{ticket['asset_id']}/complete", headers=owner["headers"], json={})
    link = client.post(f"{BOARDS}/{board['id']}/share-links", headers=owner["headers"],
                       json={"role": "viewer"}).json()
    client.post(f"{SHARE}/{link['url'].rsplit('/', 1)[1]}/join", headers=viewer["headers"])

    assert client.get(f"{ASSETS}/{ticket['asset_id']}", headers=viewer["headers"]).status_code == 200
    assert client.post(f"{BOARDS}/{board['id']}/assets", headers=viewer["headers"],
                       json={"content_type": "image/png", "size_bytes": 10}).status_code == 403
    assert client.get(f"{ASSETS}/{ticket['asset_id']}", headers=outsider["headers"]).status_code == 404
    other = client.post(f"{ASSETS}/{ticket['asset_id']}/complete", headers=viewer["headers"], json={})
    assert other.status_code == 404  # only the uploader completes


def test_purge_jobs_remove_rows_and_storage_objects(client, outbox):
    from datetime import UTC, datetime, timedelta

    from src.apps.core.models.asset_model import AssetModel
    from src.apps.core.models.board_model import BoardModel
    from src.services.realtime.realtime_scheduler import RealtimeScheduler
    from src.services.storage.storage_service import storage_service

    owner = register(client)
    board = _board(client, owner)
    ready = _upload(client, owner["headers"], board["id"], PNG)
    client.post(f"{ASSETS}/{ready['asset_id']}/complete", headers=owner["headers"], json={})
    abandoned = _upload(client, owner["headers"], board["id"], PNG)  # never completed

    async def scenario():
        old = datetime.now(UTC) - timedelta(days=settings.BOARD_PURGE_AFTER_DAYS + 1)
        await AssetModel.filter(id=abandoned["asset_id"]).update(created_at=old)
        abandoned_key = (await AssetModel.get(id=abandoned["asset_id"])).storage_key
        await RealtimeScheduler.purge_pending_assets()
        pending_gone = (not await AssetModel.exists(id=abandoned["asset_id"])
                        and await storage_service.head(abandoned_key) is None)

        ready_key = (await AssetModel.get(id=ready["asset_id"])).storage_key
        await BoardModel.filter(id=board["id"]).update(deleted_at=old)
        await RealtimeScheduler.purge_deleted_boards()
        board_gone = not await BoardModel.exists(id=board["id"])
        object_gone = await storage_service.head(ready_key) is None
        return pending_gone, board_gone, object_gone

    assert client.portal.call(scenario) == (True, True, True)
