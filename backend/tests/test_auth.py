"""
Auth flows: register, login, refresh, logout, verification, password reset, OAuth.
"""
import time
from urllib.parse import parse_qs, urlsplit

import pytest

from src.apps.users.models.user_enum import OAuthProvider
from src.services.oauth.oauth_service import OAuthProfile, OAuthService
from tests.helpers import (
    AUTH,
    PASSWORD,
    PROFILE,
    bearer,
    personal_workspace,
    register,
    unique_email,
)


def _token_from(link: str) -> str:
    return parse_qs(urlsplit(link).query)["token"][0]


# ==== Register / login =======================================================

def test_register_signs_in_and_creates_personal_workspace(client, outbox):
    email = unique_email()
    body = register(client, email=email.upper(), name="Grace Hopper")
    assert body["user"]["email"] == email  # stored lower-cased
    assert body["user"]["has_password"] is True
    assert body["user"]["is_email_verified"] is False
    ws = personal_workspace(client, body["headers"])
    assert ws["name"] == "Grace's workspace" and ws["role"] == "owner"
    assert outbox[-1]["to"] == email and "/verify-email?token=" in outbox[-1]["html"]


def test_register_rejects_duplicate_email_and_weak_password(client, outbox):
    email = unique_email()
    register(client, email=email)
    dup = client.post(f"{AUTH}/register",
                      json={"email": email, "password": PASSWORD, "full_name": "X"})
    assert dup.status_code == 409 and dup.headers["X-Error-Code"] == "EMAIL_IN_USE"
    weak = client.post(f"{AUTH}/register",
                       json={"email": unique_email(), "password": "alllowercase1",
                             "full_name": "X"})
    assert weak.status_code == 400 and weak.headers["X-Error-Code"] == "WEAK_PASSWORD"


def test_password_over_72_bytes_is_rejected_not_500(client):
    res = client.post(f"{AUTH}/register",
                      json={"email": unique_email(), "password": "Aa1" + "é" * 40,
                            "full_name": "X"})
    assert res.status_code == 400
    assert res.json()["detail"] == "Password must be at most 72 bytes"


def test_login_success_and_uniform_failure(client, outbox):
    email = unique_email()
    register(client, email=email)
    ok = client.post(f"{AUTH}/login", json={"email": email, "password": PASSWORD})
    assert ok.status_code == 200 and ok.json()["user"]["email"] == email
    wrong = client.post(f"{AUTH}/login", json={"email": email, "password": "Wrong-pass1"})
    unknown = client.post(f"{AUTH}/login",
                          json={"email": unique_email(), "password": PASSWORD})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()  # no account enumeration


# ==== Session ================================================================

def test_refresh_and_logout_revoke_tokens(client, outbox):
    body = register(client)
    refreshed = client.post(f"{AUTH}/refresh", json={"refresh_token": body["refresh_token"]})
    assert refreshed.status_code == 200 and refreshed.json()["access_token"]

    out = client.post(f"{AUTH}/logout", headers=body["headers"],
                      json={"refresh_token": body["refresh_token"]})
    assert out.status_code == 200
    assert client.get(PROFILE, headers=body["headers"]).status_code == 401
    again = client.post(f"{AUTH}/refresh", json={"refresh_token": body["refresh_token"]})
    assert again.status_code == 401


def test_access_token_cannot_be_used_as_refresh(client, outbox):
    body = register(client)
    res = client.post(f"{AUTH}/refresh", json={"refresh_token": body["access_token"]})
    assert res.status_code == 401


# ==== Email verification =====================================================

def test_verify_email_then_refresh_carries_claim(client, outbox):
    body = register(client)
    token = _token_from(outbox.last_link("/verify-email"))
    assert client.post(f"{AUTH}/verify-email", json={"token": token}).status_code == 200
    profile = client.get(PROFILE, headers=body["headers"]).json()
    assert profile["is_email_verified"] is True
    resend = client.post(f"{AUTH}/resend-verification", headers=body["headers"])
    assert resend.status_code == 400  # already verified


def test_verify_email_rejects_garbage(client):
    res = client.post(f"{AUTH}/verify-email", json={"token": "not-a-token"})
    assert res.status_code == 400


def test_require_email_verification_blocks_core_routes(client, outbox, monkeypatch):
    from configs.settings import settings
    body = register(client)
    monkeypatch.setattr(settings, "REQUIRE_EMAIL_VERIFICATION", True)
    blocked = client.get("/core/api/v1/client/workspaces", headers=body["headers"])
    assert blocked.status_code == 403 and blocked.headers["X-Error-Code"] == "EMAIL_NOT_VERIFIED"
    client.post(f"{AUTH}/verify-email",
                json={"token": _token_from(outbox.last_link("/verify-email"))})
    fresh = client.post(f"{AUTH}/refresh", json={"refresh_token": body["refresh_token"]}).json()
    ok = client.get("/core/api/v1/client/workspaces", headers=bearer(fresh["access_token"]))
    assert ok.status_code == 200


# ==== Password reset =========================================================

def test_forgot_password_never_reveals_accounts(client, outbox):
    res = client.post(f"{AUTH}/forgot-password", json={"email": unique_email()})
    assert res.status_code == 200 and outbox == []


def test_reset_password_signs_out_everywhere_and_is_single_use(client, outbox):
    email = unique_email()
    body = register(client, email=email)
    client.post(f"{AUTH}/forgot-password", json={"email": email})
    token = _token_from(outbox.last_link("/reset-password"))

    reset = client.post(f"{AUTH}/reset-password", json={"token": token, "password": "N3w-password"})
    assert reset.status_code == 200
    # Old access and refresh tokens are dead (cutoff outlives the access-token TTL).
    assert client.get(PROFILE, headers=body["headers"]).status_code == 401
    assert client.post(f"{AUTH}/refresh",
                       json={"refresh_token": body["refresh_token"]}).status_code == 401
    # The link works once.
    replay = client.post(f"{AUTH}/reset-password", json={"token": token, "password": "An0ther-pass"})
    assert replay.status_code == 400

    time.sleep(1.1)  # tokens from the cutoff second are revoked by design
    assert client.post(f"{AUTH}/login", json={"email": email, "password": PASSWORD}).status_code == 401
    login = client.post(f"{AUTH}/login", json={"email": email, "password": "N3w-password"})
    assert login.status_code == 200
    assert login.json()["user"]["is_email_verified"] is True  # the inbox was proven


# ==== OAuth ==================================================================

@pytest.fixture
def fake_github(monkeypatch):
    """Replace the provider HTTP exchange; state handling stays real (Redis)."""
    profile = {"value": None}

    async def _github(client, code):
        return profile["value"]

    monkeypatch.setattr(OAuthService, "_github", staticmethod(_github))
    return profile


def _authorize(client) -> str:
    res = client.get(f"{AUTH}/oauth/github/authorize-url")
    assert res.status_code == 200
    url = res.json()["authorization_url"]
    assert url.startswith("https://github.com/login/oauth/authorize?")
    assert "redirect_uri=http%3A%2F%2Ffrontend.test%2Foauth%2Fcallback%2Fgithub" in url
    return res.json()["state"]


def test_oauth_disabled_provider_is_404(client):
    assert client.get(f"{AUTH}/oauth/google/authorize-url").status_code == 404


def test_oauth_rejects_unknown_or_reused_state(client, fake_github):
    fake_github["value"] = OAuthProfile(OAuthProvider.GITHUB, "1", unique_email(), "Octo", None)
    bad = client.post(f"{AUTH}/oauth/github/callback", json={"code": "c", "state": "forged"})
    assert bad.status_code == 400 and bad.headers["X-Error-Code"] == "OAUTH_STATE_INVALID"
    state = _authorize(client)
    assert client.post(f"{AUTH}/oauth/github/callback",
                       json={"code": "c", "state": state}).status_code == 200
    reuse = client.post(f"{AUTH}/oauth/github/callback", json={"code": "c", "state": state})
    assert reuse.status_code == 400


def test_oauth_creates_account_then_signs_in_same_user(client, fake_github):
    email = unique_email("octo")
    fake_github["value"] = OAuthProfile(OAuthProvider.GITHUB, f"gh-{email}", email, "Octo Cat",
                                        "https://avatars.example/1")
    first = client.post(f"{AUTH}/oauth/github/callback",
                        json={"code": "c", "state": _authorize(client)}).json()
    assert first["user"]["email"] == email
    assert first["user"]["is_email_verified"] is True and first["user"]["has_password"] is False
    assert personal_workspace(client, bearer(first["access_token"]))["role"] == "owner"
    second = client.post(f"{AUTH}/oauth/github/callback",
                         json={"code": "c", "state": _authorize(client)}).json()
    assert second["user"]["id"] == first["user"]["id"]


def test_oauth_links_existing_password_account_by_verified_email(client, fake_github, outbox):
    email = unique_email()
    existing = register(client, email=email)
    fake_github["value"] = OAuthProfile(OAuthProvider.GITHUB, f"gh-{email}", email, "Ada", None)
    linked = client.post(f"{AUTH}/oauth/github/callback",
                         json={"code": "c", "state": _authorize(client)}).json()
    assert linked["user"]["id"] == existing["user"]["id"]
    assert linked["user"]["is_email_verified"] is True


def test_oauth_without_verified_email_is_refused(client, fake_github):
    fake_github["value"] = OAuthProfile(OAuthProvider.GITHUB, "no-email-1", None, "Ghost", None)
    res = client.post(f"{AUTH}/oauth/github/callback",
                      json={"code": "c", "state": _authorize(client)})
    assert res.status_code == 400 and res.headers["X-Error-Code"] == "OAUTH_EMAIL_REQUIRED"
