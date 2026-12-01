from tortoise import BaseDBAsyncClient

RUN_IN_TRANSACTION = True


async def upgrade(db: BaseDBAsyncClient) -> str:
    return """
        CREATE TABLE IF NOT EXISTS "comment_threads" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "anchor" JSONB NOT NULL,
    "resolved_at" TIMESTAMPTZ,
    "board_id" UUID NOT NULL REFERENCES "boards" ("id") ON DELETE CASCADE,
    "created_by_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "resolved_by_id" UUID REFERENCES "users" ("id") ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "idx_comment_thr_board_i_d88c42" ON "comment_threads" ("board_id", "resolved_at");
        CREATE TABLE IF NOT EXISTS "comments" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "body" TEXT NOT NULL,
    "edited_at" TIMESTAMPTZ,
    "author_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "thread_id" UUID NOT NULL REFERENCES "comment_threads" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_comments_thread__7a4b2e" ON "comments" ("thread_id", "created_at");"""


async def downgrade(db: BaseDBAsyncClient) -> str:
    return """
        DROP TABLE IF EXISTS "comments";
        DROP TABLE IF EXISTS "comment_threads";"""


MODELS_STATE = (
    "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"
)
