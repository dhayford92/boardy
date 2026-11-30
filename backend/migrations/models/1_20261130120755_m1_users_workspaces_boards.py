from tortoise import BaseDBAsyncClient

RUN_IN_TRANSACTION = True


async def upgrade(db: BaseDBAsyncClient) -> str:
    return """
        CREATE TABLE IF NOT EXISTS "users" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "email" VARCHAR(320) NOT NULL UNIQUE,
    "full_name" VARCHAR(120) NOT NULL,
    "password_hash" VARCHAR(255),
    "avatar_url" TEXT,
    "is_email_verified" BOOL NOT NULL DEFAULT False,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "last_login_at" TIMESTAMPTZ
);
COMMENT ON COLUMN "users"."status" IS 'ACTIVE: active\nBLOCKED: blocked';
        CREATE TABLE IF NOT EXISTS "oauth_accounts" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "provider" VARCHAR(20) NOT NULL,
    "provider_account_id" VARCHAR(255) NOT NULL,
    "email" VARCHAR(320),
    "user_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    CONSTRAINT "uid_oauth_accou_provide_1afb57" UNIQUE ("provider", "provider_account_id")
);
COMMENT ON COLUMN "oauth_accounts"."provider" IS 'GITHUB: github\nGOOGLE: google';
        CREATE TABLE IF NOT EXISTS "workspaces" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "name" VARCHAR(80) NOT NULL,
    "slug" VARCHAR(100) NOT NULL UNIQUE,
    "is_personal" BOOL NOT NULL DEFAULT False,
    "created_by_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE RESTRICT
);
        CREATE TABLE IF NOT EXISTS "workspace_members" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "role" VARCHAR(20) NOT NULL DEFAULT 'member',
    "user_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "workspace_id" UUID NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE,
    CONSTRAINT "uid_workspace_m_workspa_8afa69" UNIQUE ("workspace_id", "user_id")
);
CREATE INDEX IF NOT EXISTS "idx_workspace_m_user_id_ee5d93" ON "workspace_members" ("user_id");
COMMENT ON COLUMN "workspace_members"."role" IS 'OWNER: owner\nADMIN: admin\nMEMBER: member';
        CREATE TABLE IF NOT EXISTS "workspace_invites" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "email" VARCHAR(320) NOT NULL,
    "role" VARCHAR(20) NOT NULL DEFAULT 'member',
    "token_hash" VARCHAR(64) NOT NULL UNIQUE,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "accepted_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "invited_by_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "workspace_id" UUID NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_workspace_i_workspa_7f4c8d" ON "workspace_invites" ("workspace_id", "email");
COMMENT ON COLUMN "workspace_invites"."role" IS 'OWNER: owner\nADMIN: admin\nMEMBER: member';
        CREATE TABLE IF NOT EXISTS "boards" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "title" VARCHAR(120) NOT NULL,
    "visibility" VARCHAR(20) NOT NULL DEFAULT 'workspace',
    "thumbnail_key" VARCHAR(255),
    "created_by_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE RESTRICT,
    "workspace_id" UUID NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_boards_workspa_4096df" ON "boards" ("workspace_id", "deleted_at");
COMMENT ON COLUMN "boards"."visibility" IS 'WORKSPACE: workspace\nPRIVATE: private';
        CREATE TABLE IF NOT EXISTS "board_favorites" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "board_id" UUID NOT NULL REFERENCES "boards" ("id") ON DELETE CASCADE,
    "user_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    CONSTRAINT "uid_board_favor_user_id_d09d63" UNIQUE ("user_id", "board_id")
);
        -- Hand-written: board title search (see BoardController.list_boards).
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
        CREATE INDEX IF NOT EXISTS "idx_boards_title_trgm"
            ON "boards" USING gin ((UPPER(CAST("title" AS VARCHAR))) gin_trgm_ops);"""


async def downgrade(db: BaseDBAsyncClient) -> str:
    # Hand-ordered: dependants first (the generated order dropped "users" first and failed).
    return """
        DROP INDEX IF EXISTS "idx_boards_title_trgm";
        DROP TABLE IF EXISTS "board_favorites";
        DROP TABLE IF EXISTS "boards";
        DROP TABLE IF EXISTS "workspace_invites";
        DROP TABLE IF EXISTS "workspace_members";
        DROP TABLE IF EXISTS "workspaces";
        DROP TABLE IF EXISTS "oauth_accounts";
        DROP TABLE IF EXISTS "users";"""


MODELS_STATE = (
    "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"
)
