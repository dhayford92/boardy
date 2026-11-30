"""
Boards: CRUD, search, favourites, visibility and permission rules.
"""
from tests.helpers import BOARDS, INVITES, WORKSPACES, register, unique_email


def _team(client, outbox) -> tuple[dict, dict, str]:
    """(owner, member, workspace_id) for a shared workspace."""
    owner = register(client, name="Olive Owner")
    ws = client.post(WORKSPACES, headers=owner["headers"], json={"name": "Design"}).json()
    email = unique_email("member")
    invite = client.post(f"{WORKSPACES}/{ws['id']}/invites", headers=owner["headers"],
                         json={"emails": [email]}).json()[0]
    member = register(client, email=email, name="Max Member")
    token = invite["invite_url"].rsplit("/", 1)[1]
    assert client.post(f"{INVITES}/{token}/accept", headers=member["headers"]).status_code == 200
    return owner, member, ws["id"]


def _board(client, headers, ws_id, title="Roadmap", visibility="workspace") -> dict:
    res = client.post(BOARDS, headers=headers,
                      json={"workspace_id": ws_id, "title": title, "visibility": visibility})
    assert res.status_code == 201, res.text
    return res.json()


def _list(client, headers, ws_id, **params) -> dict:
    res = client.get(BOARDS, headers=headers, params={"workspace_id": ws_id, **params})
    assert res.status_code == 200, res.text
    return res.json()


def test_create_get_rename_and_list(client, outbox):
    owner, member, ws_id = _team(client, outbox)
    board = _board(client, member["headers"], ws_id)
    assert board["role"] == "editor" and board["author"]["full_name"] == "Max Member"
    assert board["workspace_name"] == "Design"
    renamed = client.patch(f"{BOARDS}/{board['id']}", headers=owner["headers"],
                           json={"title": "  Q3 Roadmap  "})
    assert renamed.status_code == 200 and renamed.json()["title"] == "Q3 Roadmap"
    listed = _list(client, member["headers"], ws_id)
    assert listed["total_count"] == 1 and listed["current_page"] == 1


def test_search_is_case_insensitive_substring(client, outbox):
    owner, _, ws_id = _team(client, outbox)
    for title in ("Sprint Retro", "Product roadmap", "Hiring plan"):
        _board(client, owner["headers"], ws_id, title=title)
    found = _list(client, owner["headers"], ws_id, search="ROAD")
    assert [b["title"] for b in found["data"]] == ["Product roadmap"]
    assert _list(client, owner["headers"], ws_id, search="  ")["total_count"] == 3


def test_favourites_are_per_user_and_idempotent(client, outbox):
    owner, member, ws_id = _team(client, outbox)
    a = _board(client, owner["headers"], ws_id, title="A")
    _board(client, owner["headers"], ws_id, title="B")
    for _ in range(2):
        assert client.post(f"{BOARDS}/{a['id']}/favorite",
                           headers=member["headers"]).status_code == 200
    favs = _list(client, member["headers"], ws_id, favorites="true")
    assert [b["title"] for b in favs["data"]] == ["A"] and favs["data"][0]["is_favorite"]
    assert _list(client, owner["headers"], ws_id, favorites="true")["total_count"] == 0
    client.delete(f"{BOARDS}/{a['id']}/favorite", headers=member["headers"])
    assert _list(client, member["headers"], ws_id, favorites="true")["total_count"] == 0


def test_private_board_hidden_from_members_but_not_admins(client, outbox):
    owner, member, ws_id = _team(client, outbox)
    private = _board(client, member["headers"], ws_id, title="Secret", visibility="private")
    other = register(client)
    # Creator and workspace owner see it; a second member would not.
    assert _list(client, owner["headers"], ws_id)["total_count"] == 1
    assert client.get(f"{BOARDS}/{private['id']}", headers=owner["headers"]).status_code == 200
    assert client.get(f"{BOARDS}/{private['id']}", headers=other["headers"]).status_code == 404

    owners_private = _board(client, owner["headers"], ws_id, title="Owner only",
                            visibility="private")
    assert client.get(f"{BOARDS}/{owners_private['id']}",
                      headers=member["headers"]).status_code == 404
    titles = [b["title"] for b in _list(client, member["headers"], ws_id)["data"]]
    assert "Owner only" not in titles


def test_only_creator_or_admin_can_delete_or_change_visibility(client, outbox):
    owner, member, ws_id = _team(client, outbox)
    board = _board(client, owner["headers"], ws_id)
    assert client.patch(f"{BOARDS}/{board['id']}", headers=member["headers"],
                        json={"visibility": "private"}).status_code == 403
    assert client.delete(f"{BOARDS}/{board['id']}", headers=member["headers"]).status_code == 403
    assert client.patch(f"{BOARDS}/{board['id']}", headers=member["headers"],
                        json={"title": "Renamed by member"}).status_code == 200  # editors rename
    assert client.delete(f"{BOARDS}/{board['id']}", headers=owner["headers"]).status_code == 200
    assert client.get(f"{BOARDS}/{board['id']}", headers=owner["headers"]).status_code == 404
    assert _list(client, owner["headers"], ws_id)["total_count"] == 0


def test_duplicate_and_outsider_access(client, outbox):
    owner, member, ws_id = _team(client, outbox)
    board = _board(client, owner["headers"], ws_id, title="x" * 120)
    copy = client.post(f"{BOARDS}/{board['id']}/duplicate", headers=member["headers"])
    assert copy.status_code == 201
    assert copy.json()["title"].endswith(" (copy)") and len(copy.json()["title"]) <= 120
    assert copy.json()["author"]["full_name"] == "Max Member"

    outsider = register(client)
    assert client.get(f"{BOARDS}/{board['id']}", headers=outsider["headers"]).status_code == 404
    assert client.get(BOARDS, headers=outsider["headers"],
                      params={"workspace_id": ws_id}).status_code == 404
    assert client.post(BOARDS, headers=outsider["headers"],
                       json={"workspace_id": ws_id, "title": "x"}).status_code == 404
