from tortoise import BaseDBAsyncClient

RUN_IN_TRANSACTION = True


async def upgrade(db: BaseDBAsyncClient) -> str:
    return """
        CREATE TABLE IF NOT EXISTS "board_templates" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "title" VARCHAR(120) NOT NULL,
    "snapshot" BYTEA NOT NULL,
    "layer_count" INT NOT NULL DEFAULT 0,
    "thumbnail_key" VARCHAR(255),
    "created_by_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "workspace_id" UUID NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_board_templ_workspa_ae1307" ON "board_templates" ("workspace_id", "deleted_at");"""


async def downgrade(db: BaseDBAsyncClient) -> str:
    return """
        DROP TABLE IF EXISTS "board_templates";"""


MODELS_STATE = (
    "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"
    "JVm3lS4vL/8H80RHfQ=="
)
