from tortoise import BaseDBAsyncClient

RUN_IN_TRANSACTION = True


async def upgrade(db: BaseDBAsyncClient) -> str:
    return """
        CREATE TABLE IF NOT EXISTS "activity_logs" (
    "id" UUID NOT NULL PRIMARY KEY,
    "user_id" UUID NOT NULL,
    "user_type" VARCHAR(20) NOT NULL DEFAULT 'client',
    "action" VARCHAR(50) NOT NULL,
    "resource_type" VARCHAR(100) NOT NULL,
    "resource_id" UUID,
    "resource_name" VARCHAR(255),
    "metadata" JSONB NOT NULL,
    "ip_address" VARCHAR(50),
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "idx_activity_lo_user_id_b3aede" ON "activity_logs" ("user_id");
COMMENT ON COLUMN "activity_logs"."action" IS 'CREATE: create\nUPDATE: update\nDELETE: delete\nSHARE: share\nREVOKE: revoke\nLOGIN: login';
CREATE TABLE IF NOT EXISTS "aerich" (
    "id" SERIAL NOT NULL PRIMARY KEY,
    "version" VARCHAR(255) NOT NULL,
    "app" VARCHAR(100) NOT NULL,
    "content" JSONB NOT NULL
);"""


async def downgrade(db: BaseDBAsyncClient) -> str:
    return """
        """


MODELS_STATE = (
    "eJzVmO1P4jAYwP+VZZ+8xCOKoMZcLkHYKXcIBodn9MxS1jIatna3dSox/O/Xlo29MHYiL8"
    "oXwvO2tr8+e/a0r6pDIbL9Us1k+AmzcYta6pnyqhLgIP4nz7yvqMB1Y6NQMNC3pT8IHQ2b"
    "WtIC+j7zuJYbB8D2EVdB5JsedhmmhGtJYNtCSU3uiIkVqwKC/wbIYNRCbIg8bnh45GpMIH"
    "pBfiS6I2OAkQ1T08ZQjC31Bhu7UtfrNRs/pKcYrm+Y1A4cEnu7YzakZOYeBBiWRIywWYgg"
    "DzAEE8sQswyXHammM+YK5gVoNlUYKyAagMAWMNRvg4CYgoEiRxI/le/qEnhMSgRaTJhg8T"
    "qZripes9SqYqj6Za27d3T8Ra6S+szypFESUScyEDAwDZVcY5CBjzxjOZqJkHUijRQFTCNW"
    "2weYASYXPIesPgReAbIoKAONT3E9uOLXb5aDpo0RYSskneqAF8NGxGJDLpYPChje1roSY/"
    "lAYqS8KExLRju0lKUpTRPINyQfpUYCR+Js8ikBYqI5rHH09pjm5qBa72o1XTtTTA/x8f6Q"
    "3nVDyoELpdzQWpqQeT1FQr7hPLjo82Vyqavddn5x0UNPdMTlVuei2T5TeInFcnXL7lP1Lf"
    "tUXbxP1bl94u8DDTwTLZ35c4EfvFPvzPzDg7cg5V4LmUrbAqjL1d9M2Ao1OCywW6S6nho8"
    "IyAV78nGKPBd2bh9bJkyXK2+pQ5Xq4sLsbClmTqIAdElzOP8edNp5+NMxmRI9ghf4gPEJt"
    "tXbOyzx4194+I+qx9gm2Hil8SwG2q1BAzxZMf3/9pJqHtXtbss73qrc55NZ/GA8wx77BoA"
    "Qu7gL5PM6aidzOT1f6hkpwWssOtJo9TRCyvoz2ZRO4KyAJ2u3enFWeqMQ0ur076I3LOpm0"
    "Y77W2gAXLQNriFYQfl401HZvDCMLQU/fmk/QBfA+wQexzudRH95pV2o9eurlNbIBpCYSmn"
    "8EfaveNMks8eovxu6peKEJX7TlvL1pOZn36vijmBgFGD0GdRG+K0jLQRmIk4WQ9GiSOhUP"
    "SBOXoGHjTmLLRMF/nOm5yyk9UAwt8uGMIV04zuHZCHzaGadyMxtewXXkbEPp/mFqJJFtSY"
    "3G4NTytOMt3DHVvt9mHFXLfEKF/Lh5WTyunRceWUu8iZzDQnBenfbOv/uXR4Qp6/8NiXTy"
    "8RspsniI00beLVWAJi6L6bADdyBOMjstxeYXHTmwj5qJ53Y33D2rrbD/28TP4BCRFdCg=="
)
