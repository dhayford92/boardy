from tortoise import BaseDBAsyncClient

RUN_IN_TRANSACTION = True


async def upgrade(db: BaseDBAsyncClient) -> str:
    return """
        CREATE TABLE IF NOT EXISTS "board_template_assets" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "storage_key" VARCHAR(255) NOT NULL UNIQUE,
    "content_type" VARCHAR(50) NOT NULL,
    "size_bytes" INT NOT NULL,
    "width" INT,
    "height" INT,
    "template_id" UUID NOT NULL REFERENCES "board_templates" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_board_templ_templat_7f5cab" ON "board_template_assets" ("template_id");
COMMENT ON TABLE "board_template_assets" IS 'An image copied into a template (ADR-021). Image layers in the template''s snapshot';"""


async def downgrade(db: BaseDBAsyncClient) -> str:
    return """
        DROP TABLE IF EXISTS "board_template_assets";"""


MODELS_STATE = (
    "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"
    "iG"
)
