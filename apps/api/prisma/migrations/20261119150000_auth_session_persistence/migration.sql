-- Server-controlled renewable sessions. Existing users and profile data are unchanged.
-- Refresh credentials are high-entropy opaque values; only SHA-256 hashes are stored.

CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_at_creation" "UserRole" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "absolute_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "auth_sessions_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "auth_sessions_expiry_check"
        CHECK ("absolute_expires_at" > "created_at")
);

CREATE INDEX "auth_sessions_user_id_revoked_at_idx"
    ON "auth_sessions"("user_id", "revoked_at");
CREATE INDEX "auth_sessions_absolute_expires_at_revoked_at_idx"
    ON "auth_sessions"("absolute_expires_at", "revoked_at");

CREATE TABLE "auth_refresh_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    CONSTRAINT "auth_refresh_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "auth_refresh_tokens_token_hash_key" UNIQUE ("token_hash"),
    CONSTRAINT "auth_refresh_tokens_session_id_fkey"
        FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "auth_refresh_tokens_expiry_check"
        CHECK ("expires_at" > "created_at")
);

CREATE INDEX "auth_refresh_tokens_session_id_consumed_at_idx"
    ON "auth_refresh_tokens"("session_id", "consumed_at");
CREATE INDEX "auth_refresh_tokens_expires_at_idx"
    ON "auth_refresh_tokens"("expires_at");

-- Prisma schema syntax cannot express this partial index; keep it in this additive migration.
CREATE UNIQUE INDEX "auth_refresh_tokens_one_current_per_session_idx"
    ON "auth_refresh_tokens"("session_id")
    WHERE "consumed_at" IS NULL;
