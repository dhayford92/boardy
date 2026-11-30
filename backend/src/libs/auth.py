"""
Authentication dependencies (guards). Routers import the type aliases at the bottom.

- CurrentClientUser: any signed-in user (profile, resend verification, logout).
- CurrentVerifiedUser: also requires a verified email when REQUIRE_EMAIL_VERIFICATION=true.
  Every workspace/board route uses this one.
"""
import logging
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError

from configs.settings import settings
from src.apps.users.models.user_enum import UserType
from src.schemas.shared.base import ErrorCodes
from src.services.auth import JWTService, token_denylist

logger = logging.getLogger(__name__)

security = HTTPBearer(auto_error=False)


class AuthContext:
    """Current-user context populated by the auth dependency."""
    def __init__(self, user_id: UUID, user_type: str | None = None,
                 email: str | None = None, jti: str | None = None,
                 email_verified: bool = False, expires_at: datetime | None = None):
        self.user_id = user_id
        self.user_type = user_type
        self.email = email
        self.jti = jti
        self.email_verified = email_verified
        self.expires_at = expires_at

    @property
    def id(self) -> UUID:
        return self.user_id


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail=detail,
                         headers={"WWW-Authenticate": "Bearer",
                                  "X-Error-Code": ErrorCodes.AUTH_INVALID_TOKEN})


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(security)],
) -> AuthContext:
    if not credentials:
        raise _unauthorized("Missing authorization header")
    try:
        payload = JWTService.verify_token(credentials.credentials, token_type="access")
    except JWTError as e:
        logger.warning(f"JWT verification failed: {e}")
        raise _unauthorized("Invalid or expired token") from None

    user_id = UUID(payload["sub"])
    jti = payload.get("jti")
    if jti and await token_denylist.is_denied(jti):
        raise _unauthorized("Token has been revoked")
    if await token_denylist.is_user_denied(user_id):
        raise _unauthorized("Session invalidated")
    if await token_denylist.is_issued_before_cutoff(user_id, payload.get("iat")):
        raise _unauthorized("Session invalidated")
    return AuthContext(
        user_id=user_id,
        user_type=payload.get("user_type"),
        email=payload.get("email"),
        jti=jti,
        email_verified=bool(payload.get("email_verified")),
        expires_at=datetime.fromtimestamp(payload["exp"], tz=UTC),
    )


async def get_current_client_user(
    auth: Annotated[AuthContext, Depends(get_current_user)],
) -> AuthContext:
    if auth.user_type != UserType.CLIENT:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            detail="Invalid user type. Expected 'client'.")
    return auth


async def get_current_verified_user(
    auth: Annotated[AuthContext, Depends(get_current_client_user)],
) -> AuthContext:
    # The claim is refreshed on /auth/refresh, so a newly verified user only needs a refresh.
    if settings.REQUIRE_EMAIL_VERIFICATION and not auth.email_verified:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Please verify your email address",
                            headers={"X-Error-Code": ErrorCodes.EMAIL_NOT_VERIFIED})
    return auth


# Type aliases — routers import these
CurrentUser = Annotated[AuthContext, Depends(get_current_user)]
CurrentClientUser = Annotated[AuthContext, Depends(get_current_client_user)]
CurrentVerifiedUser = Annotated[AuthContext, Depends(get_current_verified_user)]
