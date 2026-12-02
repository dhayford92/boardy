"""
Tortoise ORM database configuration + Aerich migration config.
Register every new model module in ORM_MODELS or its table is never created.
"""
from configs.settings import settings

ORM_MODELS = [
    # users
    "src.apps.users.models.user_model",
    "src.apps.users.models.oauth_account_model",
    # core
    "src.apps.core.models.workspace_model",
    "src.apps.core.models.workspace_member_model",
    "src.apps.core.models.workspace_invite_model",
    "src.apps.core.models.board_model",
    "src.apps.core.models.board_favorite_model",
    "src.apps.core.models.board_document_model",
    "src.apps.core.models.board_version_model",
    "src.apps.core.models.board_member_model",
    "src.apps.core.models.board_share_link_model",
    "src.apps.core.models.comment_model",
    "src.apps.core.models.board_template_model",
    "src.apps.core.models.asset_model",
    # utils
    "src.apps.utils.models.activity_model",
    # required by aerich
    "aerich.models",
]

tortoise_config = {
    "connections": {"default": settings.DATABASE_URL},
    "apps": {
        "models": {
            "models": ORM_MODELS,
            "default_connection": "default",
        },
    },
}


async def init_db() -> None:
    """Initialize Tortoise ORM. Called during FastAPI startup."""
    from tortoise import Tortoise
    await Tortoise.init(config=tortoise_config)


async def close_db() -> None:
    """Close database connections. Called during FastAPI shutdown."""
    from tortoise import Tortoise
    await Tortoise.close_connections()
