"""
Authentication: email+password, refresh/logout, email verification, password reset, OAuth.
All flows return the same AuthResponse shape so the frontend has one sign-in path.
"""
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, Request, status
from jose import JWTError
from tortoise.exceptions import IntegrityError
from tortoise.transactions import in_transaction

from configs.settings import settings
from src.apps.users.models.oauth_account_model import OAuthAccountModel
from src.apps.users.models.user_enum import AccountStatus, ActivityAction, OAuthProvider, UserType
from src.apps.users.models.user_model import UserModel
from src.schemas.shared.base import ErrorCodes
from src.schemas.shared.responses import SuccessResponse
from src.schemas.shared.token import RefreshRequest, TokenResponse
from src.schemas.users.auth_schemas import (
    AuthResponse,
    ForgotPasswordSchema,
    LoginSchema,
    LogoutSchema,
    OAuthAuthorizeResponse,
    OAuthCallbackSchema,
    RegisterSchema,
    ResetPasswordSchema,
    TokenSchema,
    UserDetailSchema,
)
from src.services.activity.activity_service import ActivityService
from src.services.auth import JWTService, PasswordService, token_denylist
from src.services.email.email_service import email_service
from src.services.oauth.oauth_service import OAuthService
from src.services.storage.avatars import avatar_url
from src.services.workspace.workspace_service import WorkspaceService

logger = logging.getLogger(__name__)

EMAIL_VERIFY = "email_verify"
PASSWORD_RESET = "password_reset"


def _bad_request(detail: str, code: str) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, detail=detail, headers={"X-Error-Code": code})


def user_detail(user: UserModel) -> UserDetailSchema:
    return UserDetailSchema(
        id=user.id, email=user.email, full_name=user.full_name, avatar_url=avatar_url(user),
        is_email_verified=user.is_email_verified, has_password=user.password_hash is not None,
        created_at=user.created_at,
    )


def _access_token(user: UserModel) -> tuple[str, int]:
    token, _, _ = JWTService.create_access_token(
        user_id=user.id, user_type=UserType.CLIENT,
        additional_claims={"email": user.email, "email_verified": user.is_email_verified},
    )
    return token, settings.access_token_ttl_seconds


def _issue_tokens(user: UserModel) -> AuthResponse:
    access, expires_in = _access_token(user)
    refresh, _, _ = JWTService.create_refresh_token(user_id=user.id, user_type=UserType.CLIENT)
    return AuthResponse(access_token=access, refresh_token=refresh, expires_in=expires_in,
                        user=user_detail(user))


async def _active_user(user_id: UUID | str) -> UserModel | None:
    return await UserModel.get_or_none(id=user_id, deleted_at=None, status=AccountStatus.ACTIVE)


def _frontend_url(path: str) -> str:
    return f"{settings.FRONTEND_BASE_URL.rstrip('/')}{path}"


class AuthController:

    # ==== Email + password ===================================================

    @staticmethod
    async def register(body: RegisterSchema, request: Request,
                       background_tasks: BackgroundTasks) -> AuthResponse:
        """Create the account + personal workspace and sign the user in."""
        try:
            ok, reason = PasswordService.is_password_strong(body.password)
            if not ok:
                raise _bad_request(reason, ErrorCodes.WEAK_PASSWORD)
            email = body.email.lower()
            if await UserModel.exists(email=email):
                raise HTTPException(status.HTTP_409_CONFLICT,
                                    detail="An account with this email already exists",
                                    headers={"X-Error-Code": ErrorCodes.EMAIL_IN_USE})
            password_hash = await PasswordService.hash_password_async(body.password)
            async with in_transaction():
                user = await UserModel.create(email=email, full_name=body.full_name,
                                              password_hash=password_hash,
                                              last_login_at=datetime.now(UTC))
                await WorkspaceService.create_personal(user)
                await ActivityService.log(user.id, ActivityAction.CREATE, "user", user.id,
                                          request=request)
            AuthController._queue_verification_email(user, background_tasks)
            return _issue_tokens(user)
        except HTTPException:
            raise
        except IntegrityError:  # lost a race with a concurrent sign-up for the same email
            raise HTTPException(status.HTTP_409_CONFLICT,
                                detail="An account with this email already exists",
                                headers={"X-Error-Code": ErrorCodes.EMAIL_IN_USE}) from None
        except Exception as e:
            logger.error(f"Register error: {e}")
            raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR,
                                detail="Could not create account") from None

    @staticmethod
    async def login(body: LoginSchema, request: Request) -> AuthResponse:
        try:
            user = await UserModel.get_or_none(email=body.email.lower(), deleted_at=None)
            valid = await PasswordService.verify_password_async(
                body.password, user.password_hash if user else None)
            if user is None or not valid:
                raise HTTPException(status.HTTP_401_UNAUTHORIZED,
                                    detail="Incorrect email or password",
                                    headers={"X-Error-Code": ErrorCodes.AUTH_INVALID_CREDENTIALS})
            if user.status != AccountStatus.ACTIVE:
                raise HTTPException(status.HTTP_403_FORBIDDEN, detail="This account is blocked",
                                    headers={"X-Error-Code": ErrorCodes.ACCOUNT_BLOCKED})
            user.last_login_at = datetime.now(UTC)
            await user.save(update_fields=["last_login_at", "updated_at"])
            await ActivityService.log(user.id, ActivityAction.LOGIN, "user", user.id,
                                      request=request)
            return _issue_tokens(user)
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Login error: {e}")
            raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR,
                                detail="Could not sign in") from None

    # ==== Session ============================================================

    @staticmethod
    async def refresh(body: RefreshRequest) -> TokenResponse:
        """Stateless refresh. Re-reads the user so blocks/verification changes apply."""
        invalid = HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired session",
                                headers={"WWW-Authenticate": "Bearer",
                                         "X-Error-Code": ErrorCodes.AUTH_INVALID_TOKEN})
        try:
            payload = JWTService.verify_token(body.refresh_token, token_type="refresh")
        except JWTError:
            raise invalid from None
        user_id = UUID(payload["sub"])
        if (await token_denylist.is_denied(payload["jti"])
                or await token_denylist.is_user_denied(user_id)
                or await token_denylist.is_issued_before_cutoff(user_id, payload.get("iat"))):
            raise invalid
        user = await _active_user(user_id)
        if user is None:
            raise invalid
        access, expires_in = _access_token(user)
        return TokenResponse(access_token=access, expires_in=expires_in)

    @staticmethod
    async def logout(auth, body: LogoutSchema) -> SuccessResponse:
        if auth.jti:
            await token_denylist.add_to_denylist(auth.jti, expires_at=auth.expires_at)
        if body.refresh_token:
            try:
                payload = JWTService.verify_token(body.refresh_token, token_type="refresh")
                if payload["sub"] == str(auth.user_id):
                    await token_denylist.add_to_denylist(
                        payload["jti"], expires_at=datetime.fromtimestamp(payload["exp"], tz=UTC))
            except JWTError:
                pass  # an already-invalid refresh token needs no revoking
        return SuccessResponse(message="Signed out")

    # ==== Email verification =================================================

    @staticmethod
    def _queue_verification_email(user: UserModel, background_tasks: BackgroundTasks) -> None:
        token, _, _ = JWTService.create_purpose_token(
            user.id, EMAIL_VERIFY, timedelta(hours=settings.EMAIL_VERIFY_TOKEN_HOURS),
            claims={"email": user.email})
        background_tasks.add_task(
            email_service.send_email, to=user.email, subject="Verify your email",
            template_name="email_verification.html",
            body={"full_name": user.full_name,
                  "verify_url": _frontend_url(f"/verify-email?token={token}"),
                  "expires_hours": settings.EMAIL_VERIFY_TOKEN_HOURS})

    @staticmethod
    async def verify_email(body: TokenSchema) -> SuccessResponse:
        invalid = _bad_request("This verification link is invalid or has expired",
                               ErrorCodes.AUTH_INVALID_TOKEN)
        try:
            payload = JWTService.verify_token(body.token, token_type=EMAIL_VERIFY)
        except JWTError:
            raise invalid from None
        user = await _active_user(payload["sub"])
        if user is None or user.email != payload.get("email"):  # email changed since sending
            raise invalid
        if not user.is_email_verified:
            user.is_email_verified = True
            await user.save(update_fields=["is_email_verified", "updated_at"])
        return SuccessResponse(message="Email verified")

    @staticmethod
    async def resend_verification(auth, background_tasks: BackgroundTasks) -> SuccessResponse:
        user = await _active_user(auth.user_id)
        if user is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
        if user.is_email_verified:
            raise _bad_request("Your email is already verified", ErrorCodes.INVALID_INPUT)
        AuthController._queue_verification_email(user, background_tasks)
        return SuccessResponse(message="Verification email sent")

    # ==== Password reset =====================================================

    @staticmethod
    async def forgot_password(body: ForgotPasswordSchema,
                              background_tasks: BackgroundTasks) -> SuccessResponse:
        """Always 200 with the same message: never reveal whether an email is registered."""
        user = await _active_user_by_email(body.email.lower())
        if user is not None:
            token, _, _ = JWTService.create_purpose_token(
                user.id, PASSWORD_RESET, timedelta(minutes=settings.PASSWORD_RESET_TOKEN_MINUTES))
            background_tasks.add_task(
                email_service.send_email, to=user.email, subject="Reset your password",
                template_name="password_reset.html",
                body={"full_name": user.full_name,
                      "reset_url": _frontend_url(f"/reset-password?token={token}"),
                      "expires_minutes": settings.PASSWORD_RESET_TOKEN_MINUTES})
        return SuccessResponse(message="If an account exists for that email, a reset link is on its way")

    @staticmethod
    async def reset_password(body: ResetPasswordSchema, request: Request) -> SuccessResponse:
        invalid = _bad_request("This reset link is invalid or has expired",
                               ErrorCodes.AUTH_INVALID_TOKEN)
        try:
            payload = JWTService.verify_token(body.token, token_type=PASSWORD_RESET)
        except JWTError:
            raise invalid from None
        if await token_denylist.is_denied(payload["jti"]):  # single use
            raise invalid
        ok, reason = PasswordService.is_password_strong(body.password)
        if not ok:
            raise _bad_request(reason, ErrorCodes.WEAK_PASSWORD)
        user = await _active_user(payload["sub"])
        if user is None:
            raise invalid
        user.password_hash = await PasswordService.hash_password_async(body.password)
        # Receiving the link proves control of the inbox, so the email counts as verified.
        user.is_email_verified = True
        await user.save(update_fields=["password_hash", "is_email_verified", "updated_at"])
        await token_denylist.add_to_denylist(
            payload["jti"], expires_at=datetime.fromtimestamp(payload["exp"], tz=UTC))
        await token_denylist.revoke_tokens_issued_before_now(user.id)  # sign out everywhere
        await ActivityService.log(user.id, ActivityAction.UPDATE, "user", user.id,
                                  metadata={"field": "password", "via": "reset"}, request=request)
        return SuccessResponse(message="Password updated. Please sign in again.")

    # ==== OAuth ==============================================================

    @staticmethod
    async def oauth_authorize(provider: OAuthProvider) -> OAuthAuthorizeResponse:
        url, state = await OAuthService.authorize_url(provider)
        return OAuthAuthorizeResponse(authorization_url=url, state=state)

    @staticmethod
    async def oauth_callback(provider: OAuthProvider, body: OAuthCallbackSchema,
                             request: Request) -> AuthResponse:
        """Sign in an existing link, link by verified email, or create a new account."""
        profile = await OAuthService.fetch_profile(provider, body.code, body.state)
        try:
            link = await OAuthAccountModel.get_or_none(
                provider=provider, provider_account_id=profile.provider_account_id,
            ).prefetch_related("user")
            if link is not None:
                user = link.user
                if user.deleted_at is not None or user.status != AccountStatus.ACTIVE:
                    raise HTTPException(status.HTTP_403_FORBIDDEN,
                                        detail="This account is unavailable",
                                        headers={"X-Error-Code": ErrorCodes.ACCOUNT_BLOCKED})
            else:
                if profile.email is None:
                    raise _bad_request(
                        f"Your {provider.value} account has no verified email address",
                        ErrorCodes.OAUTH_EMAIL_REQUIRED)
                async with in_transaction():
                    user = await UserModel.get_or_none(email=profile.email, deleted_at=None)
                    if user is None:
                        user = await UserModel.create(
                            email=profile.email, full_name=profile.full_name,
                            avatar_url=profile.avatar_url, is_email_verified=True)
                        await WorkspaceService.create_personal(user)
                        await ActivityService.log(user.id, ActivityAction.CREATE, "user", user.id,
                                                  metadata={"via": provider.value}, request=request)
                    elif user.status != AccountStatus.ACTIVE:
                        raise HTTPException(status.HTTP_403_FORBIDDEN,
                                            detail="This account is blocked",
                                            headers={"X-Error-Code": ErrorCodes.ACCOUNT_BLOCKED})
                    else:
                        # The provider verified this inbox, so the address is proven.
                        user.is_email_verified = True
                        user.avatar_url = user.avatar_url or profile.avatar_url
                    await OAuthAccountModel.create(
                        user=user, provider=provider,
                        provider_account_id=profile.provider_account_id, email=profile.email)
            user.last_login_at = datetime.now(UTC)
            await user.save()
            await ActivityService.log(user.id, ActivityAction.LOGIN, "user", user.id,
                                      metadata={"via": provider.value}, request=request)
            return _issue_tokens(user)
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"OAuth callback error ({provider.value}): {e}")
            raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR,
                                detail="Could not complete sign-in") from None


async def _active_user_by_email(email: str) -> UserModel | None:
    return await UserModel.get_or_none(email=email, deleted_at=None, status=AccountStatus.ACTIVE)
