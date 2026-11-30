"""
Small helpers shared by the API tests.
"""
import uuid

AUTH = "/users/api/v1/client/auth"
PROFILE = "/users/api/v1/client/profile"
WORKSPACES = "/core/api/v1/client/workspaces"
INVITES = "/core/api/v1/client/invites"
BOARDS = "/core/api/v1/client/boards"
PASSWORD = "Sup3r-secret"


def unique_email(prefix: str = "user") -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}@example.com"


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def register(client, email: str | None = None, name: str = "Ada Lovelace",
             password: str = PASSWORD) -> dict:
    """Register and return the AuthResponse body plus a ready `headers` entry."""
    res = client.post(f"{AUTH}/register",
                      json={"email": email or unique_email(), "password": password,
                            "full_name": name})
    assert res.status_code == 201, res.text
    body = res.json()
    body["headers"] = bearer(body["access_token"])
    return body


def personal_workspace(client, headers: dict) -> dict:
    res = client.get(WORKSPACES, headers=headers)
    assert res.status_code == 200, res.text
    return next(w for w in res.json()["data"] if w["is_personal"])
