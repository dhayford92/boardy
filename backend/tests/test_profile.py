"""
Profile: read/update, password change, account deletion rules.
"""
from tests.helpers import AUTH, INVITES, PASSWORD, PROFILE, WORKSPACES, register, unique_email


def test_get_and_rename(client, outbox):
    me = register(client)
    res = client.patch(PROFILE, headers=me["headers"], json={"full_name": "  Ada King  "})
    assert res.status_code == 200 and res.json()["full_name"] == "Ada King"
    assert client.get(PROFILE, headers=me["headers"]).json()["full_name"] == "Ada King"


def test_change_password_requires_current(client, outbox):
    email = unique_email()
    me = register(client, email=email)
    bad = client.patch(f"{PROFILE}/password", headers=me["headers"],
                       json={"current_password": "Wrong-pass1", "new_password": "N3w-password"})
    assert bad.status_code == 400
    ok = client.patch(f"{PROFILE}/password", headers=me["headers"],
                      json={"current_password": PASSWORD, "new_password": "N3w-password"})
    assert ok.status_code == 200
    assert client.post(f"{AUTH}/login",
                       json={"email": email, "password": "N3w-password"}).status_code == 200


def test_delete_blocked_while_owning_shared_workspace(client, outbox):
    owner = register(client)
    ws = client.post(WORKSPACES, headers=owner["headers"], json={"name": "Shared"}).json()
    email = unique_email()
    invite = client.post(f"{WORKSPACES}/{ws['id']}/invites", headers=owner["headers"],
                         json={"emails": [email]}).json()[0]
    guest = register(client, email=email)
    client.post(f"{INVITES}/{invite['invite_url'].rsplit('/', 1)[1]}/accept",
                headers=guest["headers"])
    res = client.delete(PROFILE, headers=owner["headers"])
    assert res.status_code == 409 and res.headers["X-Error-Code"] == "WORKSPACE_OWNER_REQUIRED"


def test_delete_account_frees_email_and_revokes_sessions(client, outbox):
    email = unique_email()
    me = register(client, email=email)
    assert client.delete(PROFILE, headers=me["headers"]).status_code == 200
    assert client.get(PROFILE, headers=me["headers"]).status_code == 401
    assert client.post(f"{AUTH}/login",
                       json={"email": email, "password": PASSWORD}).status_code == 401
    again = register(client, email=email)  # the address can be reused
    assert again["user"]["id"] != me["user"]["id"]
