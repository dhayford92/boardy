"""
OAuth (authorization-code flow) for GitHub and Google.

Flow: authorize_url() stores a random `state` in Redis (10 min) and returns the provider URL;
the frontend route /oauth/callback/{provider} posts code+state back; fetch_profile()
consumes the state once (GETDEL), exchanges the code and returns a normalized profile.
Only provider-verified emails are trusted for linking/creating accounts.
"""
import logging
import secrets
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException, status

from configs.lifespan import get_redis_client
from configs.settings import settings
from src.apps.users.models.user_enum import OAuthProvider
from src.schemas.shared.base import ErrorCodes

logger = logging.getLogger(__name__)

STATE_TTL_SECONDS = 600
_TIMEOUT = httpx.Timeout(10.0)


@dataclass(frozen=True)
class OAuthProfile:
    provider: OAuthProvider
    provider_account_id: str
    email: str | None          # lower-cased, None if the provider has no verified email
    full_name: str
    avatar_url: str | None


def _redirect_uri(provider: OAuthProvider) -> str:
    return f"{settings.FRONTEND_BASE_URL.rstrip('/')}/oauth/callback/{provider.value}"


def _provider_error(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_502_BAD_GATEWAY, detail=detail,
                         headers={"X-Error-Code": ErrorCodes.OAUTH_PROVIDER_ERROR})


class OAuthService:
    @staticmethod
    def require_enabled(provider: OAuthProvider) -> None:
        if provider.value not in settings.oauth_providers:
            raise HTTPException(status.HTTP_404_NOT_FOUND,
                                detail=f"Sign-in with {provider.value} is not enabled",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})

    @staticmethod
    async def authorize_url(provider: OAuthProvider) -> tuple[str, str]:
        """Return (authorization_url, state)."""
        OAuthService.require_enabled(provider)
        state = secrets.token_urlsafe(32)
        await get_redis_client().setex(f"oauth:state:{state}", STATE_TTL_SECONDS, provider.value)
        if provider == OAuthProvider.GITHUB:
            params = {"client_id": settings.GITHUB_CLIENT_ID, "redirect_uri": _redirect_uri(provider),
                      "scope": "read:user user:email", "state": state, "allow_signup": "true"}
            return f"https://github.com/login/oauth/authorize?{urlencode(params)}", state
        params = {"client_id": settings.GOOGLE_CLIENT_ID, "redirect_uri": _redirect_uri(provider),
                  "response_type": "code", "scope": "openid email profile", "state": state,
                  "prompt": "select_account"}
        return f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}", state

    @staticmethod
    async def consume_state(provider: OAuthProvider, state: str) -> None:
        stored = await get_redis_client().getdel(f"oauth:state:{state}")
        if stored != provider.value:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                detail="Sign-in session expired or invalid. Please try again.",
                                headers={"X-Error-Code": ErrorCodes.OAUTH_STATE_INVALID})

    @staticmethod
    async def fetch_profile(provider: OAuthProvider, code: str, state: str) -> OAuthProfile:
        OAuthService.require_enabled(provider)
        await OAuthService.consume_state(provider, state)
        try:
            async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
                if provider == OAuthProvider.GITHUB:
                    return await OAuthService._github(client, code)
                return await OAuthService._google(client, code)
        except HTTPException:
            raise
        except (httpx.HTTPError, KeyError, ValueError) as e:
            logger.warning("OAuth %s exchange failed: %s", provider.value, e)
            raise _provider_error(f"Could not complete sign-in with {provider.value}") from None

    @staticmethod
    async def _github(client: httpx.AsyncClient, code: str) -> OAuthProfile:
        token_res = await client.post(
            "https://github.com/login/oauth/access_token",
            headers={"Accept": "application/json"},
            data={"client_id": settings.GITHUB_CLIENT_ID,
                  "client_secret": settings.GITHUB_CLIENT_SECRET,
                  "code": code, "redirect_uri": _redirect_uri(OAuthProvider.GITHUB)},
        )
        token_res.raise_for_status()
        access_token = token_res.json().get("access_token")
        if not access_token:  # GitHub returns 200 + {"error": ...} for bad codes
            raise _provider_error("GitHub rejected the sign-in code")
        auth = {"Authorization": f"Bearer {access_token}", "Accept": "application/vnd.github+json"}
        user_res = await client.get("https://api.github.com/user", headers=auth)
        user_res.raise_for_status()
        emails_res = await client.get("https://api.github.com/user/emails", headers=auth)
        emails_res.raise_for_status()
        user = user_res.json()
        primary = next((e for e in emails_res.json() if e.get("primary") and e.get("verified")), None)
        return OAuthProfile(
            provider=OAuthProvider.GITHUB,
            provider_account_id=str(user["id"]),
            email=primary["email"].lower() if primary else None,
            full_name=(user.get("name") or user.get("login") or "GitHub user")[:120],
            avatar_url=user.get("avatar_url"),
        )

    @staticmethod
    async def _google(client: httpx.AsyncClient, code: str) -> OAuthProfile:
        token_res = await client.post(
            "https://oauth2.googleapis.com/token",
            data={"client_id": settings.GOOGLE_CLIENT_ID,
                  "client_secret": settings.GOOGLE_CLIENT_SECRET,
                  "code": code, "grant_type": "authorization_code",
                  "redirect_uri": _redirect_uri(OAuthProvider.GOOGLE)},
        )
        token_res.raise_for_status()
        access_token = token_res.json()["access_token"]
        info_res = await client.get("https://openidconnect.googleapis.com/v1/userinfo",
                                    headers={"Authorization": f"Bearer {access_token}"})
        info_res.raise_for_status()
        info = info_res.json()
        verified = info.get("email_verified") is True
        return OAuthProfile(
            provider=OAuthProvider.GOOGLE,
            provider_account_id=str(info["sub"]),
            email=info["email"].lower() if verified and info.get("email") else None,
            full_name=(info.get("name") or "Google user")[:120],
            avatar_url=info.get("picture"),
        )
