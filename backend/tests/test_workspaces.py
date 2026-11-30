"""
Workspaces, members, invites, and the permission rules around them.
"""
from tests.helpers import INVITES, WORKSPACES, personal_workspace, register, unique_email


def _create_ws(client, headers, name="Team Rocket") -> dict:
    res = client.post(WORKSPACES, headers=headers, json={"name": name})
    assert res.status_code == 201, res.text
    return res.json()


def _invite_and_join(client, outbox, owner, role="member") -> dict:
    """Owner invites a fresh user, who registers with that email and accepts."""
    ws = owner["ws"]
    email = unique_email("guest")
    res = client.post(f"{WORKSPACES}/{ws['id']}/invites", headers=owner["headers"],
                      json={"emails": [email], "role": role})
    assert res.status_code == 201, res.text
    token = res.json()[0]["invite_url"].rsplit("/", 1)[1]
    assert outbox.last_link("/invite/").endswith(token)
    guest = register(client, email=email, name="Guest User")
    accepted = client.post(f"{INVITES}/{token}/accept", headers=guest["headers"])
    assert accepted.status_code == 200 and accepted.json()["role"] == role
    guest["token"] = token
    return guest


def _owner_with_ws(client) -> dict:
    owner = register(client, name="Olive Owner")
    owner["ws"] = _create_ws(client, owner["headers"])
    return owner


def test_create_and_list_workspaces(client, outbox):
    owner = _owner_with_ws(client)
    listed = client.get(WORKSPACES, headers=owner["headers"]).json()
    assert listed["total_count"] == 2  # personal + Team Rocket
    assert {w["role"] for w in listed["data"]} == {"owner"}
    assert owner["ws"]["slug"].startswith("team-rocket-")


def test_non_members_get_404_not_403(client, outbox):
    owner = _owner_with_ws(client)
    stranger = register(client)
    res = client.get(f"{WORKSPACES}/{owner['ws']['id']}", headers=stranger["headers"])
    assert res.status_code == 404


def test_invite_flow_preview_accept_and_single_use(client, outbox):
    owner = _owner_with_ws(client)
    guest = _invite_and_join(client, outbox, owner)
    members = client.get(f"{WORKSPACES}/{owner['ws']['id']}/members",
                         headers=owner["headers"]).json()
    assert members["total_count"] == 2
    reuse = client.post(f"{INVITES}/{guest['token']}/accept", headers=guest["headers"])
    assert reuse.status_code == 410


def test_invite_requires_matching_email(client, outbox):
    owner = _owner_with_ws(client)
    res = client.post(f"{WORKSPACES}/{owner['ws']['id']}/invites", headers=owner["headers"],
                      json={"emails": [unique_email()]})
    token = res.json()[0]["invite_url"].rsplit("/", 1)[1]
    someone_else = register(client)
    preview = client.get(f"{INVITES}/{token}", headers=someone_else["headers"])
    assert preview.status_code == 200 and preview.json()["workspace_name"] == "Team Rocket"
    wrong = client.post(f"{INVITES}/{token}/accept", headers=someone_else["headers"])
    assert wrong.status_code == 403 and wrong.headers["X-Error-Code"] == "INVITE_EMAIL_MISMATCH"


def test_reinvite_revokes_previous_link_and_invites_cannot_grant_owner(client, outbox):
    owner = _owner_with_ws(client)
    email = unique_email()
    url = f"{WORKSPACES}/{owner['ws']['id']}/invites"
    first = client.post(url, headers=owner["headers"], json={"emails": [email]}).json()[0]
    client.post(url, headers=owner["headers"], json={"emails": [email]})
    old_token = first["invite_url"].rsplit("/", 1)[1]
    invitee = register(client, email=email)
    assert client.post(f"{INVITES}/{old_token}/accept", headers=invitee["headers"]).status_code == 410
    owner_invite = client.post(url, headers=owner["headers"],
                               json={"emails": [unique_email()], "role": "owner"})
    assert owner_invite.status_code == 422


def test_member_cannot_manage_workspace(client, outbox):
    owner = _owner_with_ws(client)
    member = _invite_and_join(client, outbox, owner)
    ws_id = owner["ws"]["id"]
    assert client.patch(f"{WORKSPACES}/{ws_id}", headers=member["headers"],
                        json={"name": "Hijacked"}).status_code == 403
    assert client.post(f"{WORKSPACES}/{ws_id}/invites", headers=member["headers"],
                       json={"emails": [unique_email()]}).status_code == 403


def test_role_rules_and_ownership_transfer(client, outbox):
    owner = _owner_with_ws(client)
    admin = _invite_and_join(client, outbox, owner, role="admin")
    member = _invite_and_join(client, outbox, owner)
    ws_id = owner["ws"]["id"]
    members_url = f"{WORKSPACES}/{ws_id}/members"

    # Admins can't remove the owner or other admins, can't change their own role.
    assert client.delete(f"{members_url}/{owner['user']['id']}",
                         headers=admin["headers"]).status_code == 403
    assert client.patch(f"{members_url}/{admin['user']['id']}", headers=admin["headers"],
                        json={"role": "member"}).status_code == 403
    # Admins can't transfer ownership.
    assert client.patch(f"{members_url}/{member['user']['id']}", headers=admin["headers"],
                        json={"role": "owner"}).status_code == 403
    # The owner can't leave without transferring.
    leave = client.post(f"{WORKSPACES}/{ws_id}/leave", headers=owner["headers"])
    assert leave.status_code == 409 and leave.headers["X-Error-Code"] == "WORKSPACE_OWNER_REQUIRED"

    # Transfer: target becomes owner, previous owner becomes admin.
    assert client.patch(f"{members_url}/{admin['user']['id']}", headers=owner["headers"],
                        json={"role": "owner"}).status_code == 200
    roles = {m["user_id"]: m["role"] for m in
             client.get(members_url, headers=owner["headers"]).json()["data"]}
    assert roles[admin["user"]["id"]] == "owner" and roles[owner["user"]["id"]] == "admin"
    assert client.post(f"{WORKSPACES}/{ws_id}/leave", headers=owner["headers"]).status_code == 200


def test_admin_removes_member_who_then_loses_access(client, outbox):
    owner = _owner_with_ws(client)
    member = _invite_and_join(client, outbox, owner)
    ws_id = owner["ws"]["id"]
    assert client.delete(f"{WORKSPACES}/{ws_id}/members/{member['user']['id']}",
                         headers=owner["headers"]).status_code == 200
    assert client.get(f"{WORKSPACES}/{ws_id}", headers=member["headers"]).status_code == 404


def test_personal_workspace_cannot_be_deleted_but_others_can(client, outbox):
    owner = _owner_with_ws(client)
    personal = personal_workspace(client, owner["headers"])
    assert client.delete(f"{WORKSPACES}/{personal['id']}",
                         headers=owner["headers"]).status_code == 400
    assert client.delete(f"{WORKSPACES}/{owner['ws']['id']}",
                         headers=owner["headers"]).status_code == 200
    assert client.get(f"{WORKSPACES}/{owner['ws']['id']}",
                      headers=owner["headers"]).status_code == 404
