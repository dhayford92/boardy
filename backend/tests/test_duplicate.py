"""
Duplicating a board copies its images: the copy gets its own objects and asset rows, and the
ids in its document are rewritten, so it doesn't depend on access to (or survival of) the source.
"""
import uuid

import httpx

from tests.helpers import BOARDS, INVITES, WORKSPACES, register
from tests.test_assets import ASSETS, PNG, _upload
from tests.test_templates import _fill, _layers


def _member(client, owner) -> dict:
    """A second workspace member (invited + accepted)."""
    member = register(client)
    ws_id = client.get(WORKSPACES, headers=owner["headers"]).json()["data"][0]["id"]
    invite = client.post(f"{WORKSPACES}/{ws_id}/invites", headers=owner["headers"],
                         json={"emails": [member["user"]["email"]]}).json()[0]
    client.post(f"{INVITES}/{invite['invite_url'].rsplit('/', 1)[1]}/accept", headers=member["headers"])
    return member


def _board(client, user, **extra) -> dict:
    ws_id = client.get(WORKSPACES, headers=user["headers"]).json()["data"][0]["id"]
    return client.post(BOARDS, headers=user["headers"], json={"workspace_id": ws_id, **extra}).json()


def _image(client, user, board_id) -> str:
    ticket = _upload(client, user["headers"], board_id, PNG)
    client.post(f"{ASSETS}/{ticket['asset_id']}/complete", headers=user["headers"], json={"width": 8, "height": 8})
    return ticket["asset_id"]


def _layers_with(asset_id: str) -> list[dict]:
    return [
        {"id": "pic", "type": "image", "asset_id": asset_id, "x": 0, "y": 0, "width": 8, "height": 8, "fill": "#fff"},
        {"id": "pic2", "type": "image", "asset_id": asset_id, "x": 20, "y": 0, "width": 8, "height": 8, "fill": "#fff"},
        {"id": "box", "type": "rectangle", "x": 0, "y": 40, "width": 10, "height": 10, "fill": "#000"},
    ]


def test_copy_has_its_own_images(client, outbox):
    owner = register(client)
    member = _member(client, owner)
    source = _board(client, owner)
    asset_id = _image(client, owner, source["id"])
    _fill(client, source["id"], _layers_with(asset_id))

    res = client.post(f"{BOARDS}/{source['id']}/duplicate", headers=member["headers"])
    assert res.status_code == 201, res.text
    copy = res.json()
    layers = _layers(client, member, copy["id"])
    new_id = layers["pic"]["asset_id"]
    assert new_id != asset_id and layers["pic2"]["asset_id"] == new_id  # one copy per asset
    assert layers["box"]["type"] == "rectangle"

    # The source going private (or away) no longer breaks the copy.
    client.patch(f"{BOARDS}/{source['id']}", headers=owner["headers"], json={"visibility": "private"})
    assert client.get(f"{ASSETS}/{asset_id}", headers=member["headers"]).status_code == 404
    read = client.get(f"{ASSETS}/{new_id}", headers=member["headers"])
    assert read.status_code == 200 and httpx.get(read.json()["url"]).content == PNG

    from src.apps.core.models.asset_model import AssetModel
    row = client.portal.call(lambda: AssetModel.get(id=uuid.UUID(new_id)))
    assert str(row.board_id) == copy["id"] and row.storage_key.startswith(f"{copy['id']}/")


def test_images_the_caller_cannot_see_are_not_copied(client, outbox):
    owner = register(client)
    member = _member(client, owner)
    hidden = _board(client, owner, visibility="private")
    hidden_asset = _image(client, owner, hidden["id"])
    # A workspace board whose document points at the private board's asset.
    shared = _board(client, owner)
    _fill(client, shared["id"], _layers_with(hidden_asset))

    copy = client.post(f"{BOARDS}/{shared['id']}/duplicate", headers=member["headers"]).json()
    layers = _layers(client, member, copy["id"])
    assert layers["pic"]["asset_id"] == hidden_asset  # left alone, not copied
    assert client.get(f"{ASSETS}/{hidden_asset}", headers=member["headers"]).status_code == 404

    from src.apps.core.models.asset_model import AssetModel
    assert client.portal.call(lambda: AssetModel.filter(board_id=uuid.UUID(copy["id"])).count()) == 0

    # The owner can see both boards, so their duplicate does copy it.
    mine = client.post(f"{BOARDS}/{shared['id']}/duplicate", headers=owner["headers"]).json()
    assert _layers(client, owner, mine["id"])["pic"]["asset_id"] != hidden_asset


def test_boards_without_images_still_duplicate(client, outbox):
    owner = register(client)
    plain = _board(client, owner)
    _fill(client, plain["id"], _layers_with(str(uuid.uuid4()))[2:])
    copy = client.post(f"{BOARDS}/{plain['id']}/duplicate", headers=owner["headers"]).json()
    assert set(_layers(client, owner, copy["id"])) == {"box"}
    empty = _board(client, owner)
    assert client.post(f"{BOARDS}/{empty['id']}/duplicate", headers=owner["headers"]).status_code == 201


def test_copy_assets_into_another_board(client, outbox):
    """Pasting layers across boards (ADR-024): the target board gets its own image copies, but
    only of images the caller can open."""
    owner = register(client)
    member = _member(client, owner)
    source = _board(client, owner)
    target = _board(client, owner)
    asset_id = _image(client, owner, source["id"])
    hidden = _board(client, owner, visibility="private")
    hidden_asset = _image(client, owner, hidden["id"])

    res = client.post(f"{BOARDS}/{target['id']}/assets/copy", headers=member["headers"],
                      json={"asset_ids": [asset_id, hidden_asset, str(uuid.uuid4())]})
    assert res.status_code == 200, res.text
    mapping = res.json()["assets"]
    assert set(mapping) == {asset_id}  # the private board's image and the unknown id are skipped
    read = client.get(f"{ASSETS}/{mapping[asset_id]}", headers=member["headers"])
    assert read.status_code == 200 and httpx.get(read.json()["url"]).content == PNG

    from src.apps.core.models.asset_model import AssetModel
    row = client.portal.call(lambda: AssetModel.get(id=uuid.UUID(mapping[asset_id])))
    assert str(row.board_id) == target["id"]

    viewer_board = _board(client, owner)
    link = client.post(f"{BOARDS}/{viewer_board['id']}/share-links", headers=owner["headers"],
                       json={"role": "viewer"}).json()
    viewer = register(client)
    client.post(f"/core/api/v1/client/share-links/{link['url'].rsplit('/', 1)[1]}/join", headers=viewer["headers"])
    assert client.post(f"{BOARDS}/{viewer_board['id']}/assets/copy", headers=viewer["headers"],
                       json={"asset_ids": [asset_id]}).status_code == 403
