"""
Board sharing: share links, guests, explicit roles, shared-with-me, and the limits on guests.
"""
from tests.helpers import BOARDS, WORKSPACES, register

SHARE = "/core/api/v1/client/share-links"


def _board(client, owner) -> dict:
    ws_id = client.get(WORKSPACES, headers=owner["headers"]).json()["data"][0]["id"]
    return client.post(BOARDS, headers=owner["headers"],
                       json={"workspace_id": ws_id, "title": "Shared plan"}).json()


def _link(client, headers, board_id, role="viewer", **extra) -> dict:
    res = client.post(f"{BOARDS}/{board_id}/share-links", headers=headers, json={"role": role, **extra})
    assert res.status_code == 201, res.text
    return res.json()


def _token(link: dict) -> str:
    return link["url"].rsplit("/", 1)[1]


def test_guest_joins_with_viewer_link_and_is_read_only(client, outbox):
    owner, guest = register(client), register(client, name="Gina Guest")
    board = _board(client, owner)
    link = _link(client, owner["headers"], board["id"])
    assert link["url"].startswith("http://frontend.test/share/")

    preview = client.get(f"{SHARE}/{_token(link)}", headers=guest["headers"]).json()
    assert preview["board_title"] == "Shared plan" and preview["role"] == "viewer"
    joined = client.post(f"{SHARE}/{_token(link)}/join", headers=guest["headers"])
    assert joined.status_code == 200 and joined.json()["role"] == "viewer"

    # Guests see the board, not the workspace, and can't change it.
    assert client.get(f"{BOARDS}/{board['id']}", headers=guest["headers"]).status_code == 200
    assert client.get(BOARDS, headers=guest["headers"],
                      params={"workspace_id": board["workspace_id"]}).status_code == 404
    assert client.patch(f"{BOARDS}/{board['id']}", headers=guest["headers"],
                        json={"title": "Hacked"}).status_code == 403
    assert client.delete(f"{BOARDS}/{board['id']}", headers=guest["headers"]).status_code == 403
    assert client.post(f"{BOARDS}/{board['id']}/duplicate",
                       headers=guest["headers"]).status_code == 403
    ticket = client.post(f"{BOARDS}/{board['id']}/realtime-ticket", headers=guest["headers"]).json()
    assert ticket["role"] == "viewer"


def test_shared_with_me_lists_guest_boards_only(client, outbox):
    owner, guest = register(client), register(client)
    board = _board(client, owner)
    client.post(f"{SHARE}/{_token(_link(client, owner['headers'], board['id']))}/join",
                headers=guest["headers"])
    shared = client.get(f"{BOARDS}/shared-with-me", headers=guest["headers"])
    assert shared.status_code == 200  # not swallowed by /{board_id}
    assert [(b["title"], b["role"]) for b in shared.json()["data"]] == [("Shared plan", "viewer")]
    # The owner's own boards are in their workspace, not "shared with me".
    assert client.get(f"{BOARDS}/shared-with-me", headers=owner["headers"]).json()["total_count"] == 0


def test_joining_never_downgrades_and_editor_link_upgrades(client, outbox):
    owner, guest = register(client), register(client)
    board = _board(client, owner)
    editor_link, viewer_link = _link(client, owner["headers"], board["id"], "editor"), \
        _link(client, owner["headers"], board["id"], "viewer")
    assert client.post(f"{SHARE}/{_token(editor_link)}/join", headers=guest["headers"]).json()["role"] == "editor"
    assert client.post(f"{SHARE}/{_token(viewer_link)}/join", headers=guest["headers"]).json()["role"] == "editor"
    assert client.patch(f"{BOARDS}/{board['id']}", headers=guest["headers"],
                        json={"title": "Edited by guest"}).status_code == 200


def test_revoked_or_expired_links_stop_new_joins_but_keep_members(client, outbox):
    owner, early, late = register(client), register(client), register(client)
    board = _board(client, owner)
    link = _link(client, owner["headers"], board["id"])
    client.post(f"{SHARE}/{_token(link)}/join", headers=early["headers"])
    assert client.delete(f"{BOARDS}/{board['id']}/share-links/{link['id']}",
                         headers=owner["headers"]).status_code == 200
    late_join = client.post(f"{SHARE}/{_token(link)}/join", headers=late["headers"])
    assert late_join.status_code == 410 and late_join.headers["X-Error-Code"] == "SHARE_LINK_INVALID"
    assert client.get(f"{BOARDS}/{board['id']}", headers=early["headers"]).status_code == 200
    assert client.get(f"{BOARDS}/{board['id']}/share-links", headers=owner["headers"]).json() == []


def test_member_management_roles_and_leaving(client, outbox):
    owner, guest, other = register(client), register(client), register(client)
    board = _board(client, owner)
    client.post(f"{SHARE}/{_token(_link(client, owner['headers'], board['id']))}/join", headers=guest["headers"])
    client.post(f"{SHARE}/{_token(_link(client, owner['headers'], board['id']))}/join", headers=other["headers"])
    members_url = f"{BOARDS}/{board['id']}/members"

    # A viewer can't manage links or other members.
    assert client.post(f"{BOARDS}/{board['id']}/share-links", headers=guest["headers"],
                       json={"role": "editor"}).status_code == 403
    assert client.delete(f"{members_url}/{other['user']['id']}", headers=guest["headers"]).status_code == 403

    # The owner promotes; then removes; a guest can leave on their own.
    assert client.patch(f"{members_url}/{guest['user']['id']}", headers=owner["headers"],
                        json={"role": "editor"}).status_code == 200
    roles = {m["user_id"]: m["role"] for m in client.get(members_url, headers=owner["headers"]).json()["data"]}
    assert roles[guest["user"]["id"]] == "editor"
    assert client.delete(f"{members_url}/{guest['user']['id']}", headers=owner["headers"]).status_code == 200
    assert client.get(f"{BOARDS}/{board['id']}", headers=guest["headers"]).status_code == 404
    assert client.delete(f"{members_url}/{other['user']['id']}", headers=other["headers"]).status_code == 200
    assert client.get(f"{BOARDS}/{board['id']}", headers=other["headers"]).status_code == 404


def test_outsider_cannot_create_links_or_see_members(client, outbox):
    owner, outsider = register(client), register(client)
    board = _board(client, owner)
    assert client.post(f"{BOARDS}/{board['id']}/share-links", headers=outsider["headers"],
                       json={"role": "viewer"}).status_code == 404
    assert client.get(f"{BOARDS}/{board['id']}/members", headers=outsider["headers"]).status_code == 404
    assert client.get(f"{SHARE}/not-a-token", headers=outsider["headers"]).status_code == 404
