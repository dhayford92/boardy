"""
Auth + profile routers. Final paths: /users/api/v1/client/auth/... and /client/profile.
"""
from fastapi import APIRouter, BackgroundTasks, Request, status

from configs.rate_limiting import RateLimitConfig, limiter
from src.apps.users.controllers.auth_controller import AuthController
from src.apps.users.controllers.avatar_controller import AvatarController
from src.apps.users.controllers.profile_controller import ProfileController
from src.apps.users.models.user_enum import OAuthProvider
from src.libs.auth import CurrentClientUser
from src.schemas.shared.responses import SuccessResponse
from src.schemas.shared.token import RefreshRequest, TokenResponse
from src.schemas.users.auth_schemas import (
    AuthResponse,
    AvatarUploadSchema,
    ChangePasswordSchema,
    CompleteAvatarSchema,
    ForgotPasswordSchema,
    LoginSchema,
    LogoutSchema,
    OAuthAuthorizeResponse,
    OAuthCallbackSchema,
    RegisterSchema,
    ResetPasswordSchema,
    TokenSchema,
    UpdateProfileSchema,
    UserDetailSchema,
)

router = APIRouter(prefix="/client/auth", tags=["Auth"])
profile_router = APIRouter(prefix="/client/profile", tags=["Profile"])


# ==== Email + password =======================================================

@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.REGISTER)
async def register(request: Request, body: RegisterSchema, background_tasks: BackgroundTasks):
    """Create an account (+ personal workspace) and sign in."""
    return await AuthController.register(body, request, background_tasks)


@router.post("/login", response_model=AuthResponse)
@limiter.limit(RateLimitConfig.LOGIN)
async def login(request: Request, body: LoginSchema):
    """Sign in with email and password."""
    return await AuthController.login(body, request)


@router.post("/refresh", response_model=TokenResponse)
@limiter.limit(RateLimitConfig.REFRESH_TOKEN)
async def refresh(request: Request, body: RefreshRequest):
    """Exchange a refresh token for a new access token."""
    return await AuthController.refresh(body)


@router.post("/logout", response_model=SuccessResponse)
async def logout(auth: CurrentClientUser, body: LogoutSchema):
    """Revoke the current access token (and the refresh token, if sent)."""
    return await AuthController.logout(auth, body)


# ==== Verification + reset ===================================================

@router.post("/verify-email", response_model=SuccessResponse)
@limiter.limit(RateLimitConfig.OTP_VERIFICATION)
async def verify_email(request: Request, body: TokenSchema):
    """Confirm an email address from the emailed link."""
    return await AuthController.verify_email(body)


@router.post("/resend-verification", response_model=SuccessResponse)
@limiter.limit(RateLimitConfig.OTP_VERIFICATION)
async def resend_verification(request: Request, auth: CurrentClientUser,
                              background_tasks: BackgroundTasks):
    """Send the verification email again."""
    return await AuthController.resend_verification(auth, background_tasks)


@router.post("/forgot-password", response_model=SuccessResponse)
@limiter.limit(RateLimitConfig.FORGOT_PASSWORD)
async def forgot_password(request: Request, body: ForgotPasswordSchema,
                          background_tasks: BackgroundTasks):
    """Email a reset link. Always 200 (no account enumeration)."""
    return await AuthController.forgot_password(body, background_tasks)


@router.post("/reset-password", response_model=SuccessResponse)
@limiter.limit(RateLimitConfig.FORGOT_PASSWORD)
async def reset_password(request: Request, body: ResetPasswordSchema):
    """Set a new password from a reset link; signs out all sessions."""
    return await AuthController.reset_password(body, request)


# ==== OAuth ==================================================================

@router.get("/oauth/{provider}/authorize-url", response_model=OAuthAuthorizeResponse)
@limiter.limit(RateLimitConfig.LOGIN)
async def oauth_authorize(request: Request, provider: OAuthProvider):
    """Provider authorization URL + state for the redirect."""
    return await AuthController.oauth_authorize(provider)


@router.post("/oauth/{provider}/callback", response_model=AuthResponse)
@limiter.limit(RateLimitConfig.LOGIN)
async def oauth_callback(request: Request, provider: OAuthProvider, body: OAuthCallbackSchema):
    """Finish provider sign-in (link, sign in, or create the account)."""
    return await AuthController.oauth_callback(provider, body, request)


# ==== Profile ================================================================

@profile_router.get("", response_model=UserDetailSchema)
async def get_profile(auth: CurrentClientUser):
    """The signed-in user."""
    return await ProfileController.get_profile(auth)


@profile_router.patch("", response_model=UserDetailSchema)
async def update_profile(request: Request, auth: CurrentClientUser, body: UpdateProfileSchema):
    """Update display name."""
    return await ProfileController.update_profile(auth, body, request)


@profile_router.patch("/password", response_model=SuccessResponse)
@limiter.limit(RateLimitConfig.LOGIN)
async def change_password(request: Request, auth: CurrentClientUser, body: ChangePasswordSchema):
    """Change (or set a first) password."""
    return await ProfileController.change_password(auth, body, request)


@profile_router.delete("", response_model=SuccessResponse)
async def delete_account(request: Request, auth: CurrentClientUser):
    """Delete the account (soft delete + anonymise)."""
    return await ProfileController.delete_account(auth, request)


@profile_router.post("/avatar", response_model=AvatarUploadSchema, status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.AVATAR_UPLOAD)
async def create_avatar_upload(request: Request, auth: CurrentClientUser):
    """Presigned PUT for a new profile picture (256x256 PNG made in the browser)."""
    return await AvatarController.create_upload(auth)


@profile_router.post("/avatar/complete", response_model=UserDetailSchema)
async def complete_avatar_upload(request: Request, auth: CurrentClientUser, body: CompleteAvatarSchema):
    """Verify the uploaded PNG and make it the profile picture."""
    return await AvatarController.complete(auth, body, request)


@profile_router.delete("/avatar", response_model=UserDetailSchema)
async def remove_avatar(request: Request, auth: CurrentClientUser):
    """Remove the profile picture (back to initials)."""
    return await AvatarController.remove(auth, request)
