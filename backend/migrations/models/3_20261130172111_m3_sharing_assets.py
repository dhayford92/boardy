from tortoise import BaseDBAsyncClient

RUN_IN_TRANSACTION = True


async def upgrade(db: BaseDBAsyncClient) -> str:
    return """
        CREATE TABLE IF NOT EXISTS "board_members" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "role" VARCHAR(20) NOT NULL DEFAULT 'viewer',
    "added_by_id" UUID REFERENCES "users" ("id") ON DELETE SET NULL,
    "board_id" UUID NOT NULL REFERENCES "boards" ("id") ON DELETE CASCADE,
    "user_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    CONSTRAINT "uid_board_membe_board_i_9e873e" UNIQUE ("board_id", "user_id")
);
CREATE INDEX IF NOT EXISTS "idx_board_membe_user_id_282dd3" ON "board_members" ("user_id");
COMMENT ON COLUMN "board_members"."role" IS 'EDITOR: editor\nCOMMENTER: commenter\nVIEWER: viewer';
        CREATE TABLE IF NOT EXISTS "board_share_links" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "token_hash" VARCHAR(64) NOT NULL UNIQUE,
    "role" VARCHAR(20) NOT NULL DEFAULT 'viewer',
    "expires_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "board_id" UUID NOT NULL REFERENCES "boards" ("id") ON DELETE CASCADE,
    "created_by_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE
);
COMMENT ON COLUMN "board_share_links"."role" IS 'EDITOR: editor\nCOMMENTER: commenter\nVIEWER: viewer';
        CREATE TABLE IF NOT EXISTS "assets" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "storage_key" VARCHAR(255) NOT NULL UNIQUE,
    "content_type" VARCHAR(50) NOT NULL,
    "size_bytes" INT NOT NULL,
    "width" INT,
    "height" INT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "board_id" UUID NOT NULL REFERENCES "boards" ("id") ON DELETE CASCADE,
    "uploaded_by_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_assets_board_i_62385c" ON "assets" ("board_id", "status");
COMMENT ON COLUMN "assets"."status" IS 'PENDING: pending\nREADY: ready';"""


async def downgrade(db: BaseDBAsyncClient) -> str:
    return """
        DROP TABLE IF EXISTS "board_members";
        DROP TABLE IF EXISTS "board_share_links";
        DROP TABLE IF EXISTS "assets";"""


MODELS_STATE = (
    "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"
    "0hi9AZGybN7C7IbcrNtSp5fn/wN8GPvE"
)
