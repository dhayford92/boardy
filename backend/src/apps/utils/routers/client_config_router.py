"""
Public instance configuration for the frontend. Final path: /utils/api/v1/client/config
"""
from fastapi import APIRouter
from pydantic import BaseModel

from configs.settings import settings

router = APIRouter(prefix="/client/config", tags=["Config"])


class PublicConfigSchema(BaseModel):
    oauth_providers: list[str]
    email_verification_required: bool


@router.get("", response_model=PublicConfigSchema)
async def get_public_config():
    """Which sign-in options this instance offers. Safe to expose: no secrets."""
    return PublicConfigSchema(oauth_providers=settings.oauth_providers,
                              email_verification_required=settings.REQUIRE_EMAIL_VERIFICATION)
