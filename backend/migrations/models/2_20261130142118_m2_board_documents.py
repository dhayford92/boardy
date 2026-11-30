from tortoise import BaseDBAsyncClient

RUN_IN_TRANSACTION = True


async def upgrade(db: BaseDBAsyncClient) -> str:
    return """
        CREATE TABLE IF NOT EXISTS "board_documents" (
    "id" UUID NOT NULL PRIMARY KEY,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "snapshot" BYTEA NOT NULL,
    "snapshot_version" INT NOT NULL DEFAULT 0,
    "compacted_at" TIMESTAMPTZ,
    "board_id" UUID NOT NULL UNIQUE REFERENCES "boards" ("id") ON DELETE CASCADE
);
        CREATE TABLE IF NOT EXISTS "board_document_updates" (
    "id" UUID NOT NULL PRIMARY KEY,
    "update" BYTEA NOT NULL,
    "size_bytes" INT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "board_id" UUID NOT NULL REFERENCES "boards" ("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_board_docum_board_i_933d31" ON "board_document_updates" ("board_id", "created_at");
COMMENT ON TABLE "board_document_updates" IS 'Append-only (like activity_logs): no updated_at / soft delete.';"""


async def downgrade(db: BaseDBAsyncClient) -> str:
    return """
        DROP TABLE IF EXISTS "board_documents";
        DROP TABLE IF EXISTS "board_document_updates";"""


MODELS_STATE = (
    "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"
    "YbKtmLeyuKG06Harw8vLv18D8D4="
)
