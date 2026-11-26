-- Phase 9.4 adds an append-only administrator audit record table.
-- No existing records are updated or removed.
CREATE TABLE "admin_audit_events" (
  "id" UUID NOT NULL,
  "actor_user_id" UUID NOT NULL,
  "action" VARCHAR(64) NOT NULL,
  "target_type" VARCHAR(64) NOT NULL,
  "target_id" VARCHAR(128) NOT NULL,
  "reason" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admin_audit_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_audit_events_created_idx"
  ON "admin_audit_events"("created_at" DESC);
CREATE INDEX "admin_audit_events_target_created_idx"
  ON "admin_audit_events"("target_type", "target_id", "created_at" DESC);
CREATE INDEX "admin_audit_events_actor_created_idx"
  ON "admin_audit_events"("actor_user_id", "created_at" DESC);

ALTER TABLE "admin_audit_events"
  ADD CONSTRAINT "admin_audit_events_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
