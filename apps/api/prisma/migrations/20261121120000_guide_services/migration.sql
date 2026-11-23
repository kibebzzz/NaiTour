CREATE TYPE "GuideServiceStatus" AS ENUM (
  'DRAFT',
  'PENDING',
  'PUBLISHED',
  'REJECTED',
  'SUSPENDED',
  'ARCHIVED'
);

CREATE TYPE "GuideServiceEventType" AS ENUM (
  'CREATED',
  'UPDATED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'REOPENED',
  'ARCHIVED'
);

CREATE TABLE "guide_services" (
  "id" UUID NOT NULL,
  "guide_user_id" UUID NOT NULL,
  "attraction_id" UUID,
  "title" VARCHAR(120) NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "service_area" VARCHAR(160),
  "duration_minutes" INTEGER,
  "price" DECIMAL(12,2),
  "currency" CHAR(3) NOT NULL DEFAULT 'KES',
  "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "availability_description" VARCHAR(500),
  "status" "GuideServiceStatus" NOT NULL DEFAULT 'DRAFT',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "submitted_revision" INTEGER,
  "submitted_at" TIMESTAMPTZ(6),
  "published_at" TIMESTAMPTZ(6),
  "approved_guide_verified_at" TIMESTAMPTZ(6),
  "reviewed_at" TIMESTAMPTZ(6),
  "reviewed_by_user_id" UUID,
  "applicant_feedback" VARCHAR(1000),
  "private_review_note" VARCHAR(1000),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "guide_services_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guide_services_price_nonnegative" CHECK ("price" IS NULL OR "price" >= 0),
  CONSTRAINT "guide_services_currency_kes" CHECK ("currency" = 'KES'),
  CONSTRAINT "guide_services_duration_positive" CHECK ("duration_minutes" IS NULL OR "duration_minutes" > 0),
  CONSTRAINT "guide_services_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "guide_services_submitted_revision_valid" CHECK (
    "submitted_revision" IS NULL OR
    ("submitted_revision" > 0 AND "submitted_revision" <= "revision")
  ),
  CONSTRAINT "guide_services_pending_has_submission" CHECK (
    "status" <> 'PENDING' OR
    ("submitted_at" IS NOT NULL AND "submitted_revision" IS NOT NULL)
  ),
  CONSTRAINT "guide_services_published_has_approval_snapshot" CHECK (
    "status" <> 'PUBLISHED' OR
    ("published_at" IS NOT NULL AND "approved_guide_verified_at" IS NOT NULL)
  )
);

CREATE TABLE "guide_service_review_history" (
  "id" UUID NOT NULL,
  "service_id" UUID NOT NULL,
  "actor_user_id" UUID NOT NULL,
  "service_revision" INTEGER NOT NULL,
  "event_type" "GuideServiceEventType" NOT NULL,
  "from_status" "GuideServiceStatus",
  "to_status" "GuideServiceStatus" NOT NULL,
  "applicant_feedback" VARCHAR(1000),
  "private_note" VARCHAR(1000),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "guide_service_review_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guide_service_history_revision_positive" CHECK ("service_revision" > 0)
);

CREATE INDEX "guide_services_guide_user_id_status_updated_at_idx"
  ON "guide_services"("guide_user_id", "status", "updated_at");
CREATE INDEX "guide_services_status_created_at_idx"
  ON "guide_services"("status", "created_at");
CREATE INDEX "guide_services_attraction_id_status_idx"
  ON "guide_services"("attraction_id", "status");
CREATE INDEX "guide_service_review_history_service_id_created_at_idx"
  ON "guide_service_review_history"("service_id", "created_at");
CREATE INDEX "guide_service_review_history_actor_user_id_created_at_idx"
  ON "guide_service_review_history"("actor_user_id", "created_at");

ALTER TABLE "guide_services"
  ADD CONSTRAINT "guide_services_guide_user_id_fkey"
  FOREIGN KEY ("guide_user_id") REFERENCES "guide_profiles"("user_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guide_services"
  ADD CONSTRAINT "guide_services_attraction_id_fkey"
  FOREIGN KEY ("attraction_id") REFERENCES "attractions"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guide_services"
  ADD CONSTRAINT "guide_services_reviewed_by_user_id_fkey"
  FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guide_service_review_history"
  ADD CONSTRAINT "guide_service_review_history_service_id_fkey"
  FOREIGN KEY ("service_id") REFERENCES "guide_services"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guide_service_review_history"
  ADD CONSTRAINT "guide_service_review_history_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
