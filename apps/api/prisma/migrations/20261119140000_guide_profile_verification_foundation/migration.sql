-- Add guide application fields and private transition history.
-- Existing guide profiles receive only empty application fields and the safe DRAFT status.
-- No users, profiles, tourism content, or publication data are deleted or rewritten.

CREATE TYPE "GuideVerificationStatus" AS ENUM (
    'DRAFT',
    'PENDING',
    'VERIFIED',
    'REJECTED',
    'SUSPENDED'
);

CREATE TYPE "GuideVerificationEventType" AS ENUM (
    'APPLICATION_SUBMITTED',
    'APPLICATION_RESUBMITTED',
    'APPLICATION_REJECTED',
    'APPLICATION_APPROVED',
    'APPLICATION_SUSPENDED',
    'APPLICATION_REACTIVATED',
    'VERIFIED_PROFILE_EDITED'
);

ALTER TABLE "guide_profiles"
    ADD COLUMN "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "guiding_specializations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "service_areas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "experience_summary" VARCHAR(1000),
    ADD COLUMN "verification_status" "GuideVerificationStatus" NOT NULL DEFAULT 'DRAFT',
    ADD COLUMN "verification_submitted_at" TIMESTAMPTZ(6),
    ADD COLUMN "verified_at" TIMESTAMPTZ(6),
    ADD COLUMN "verified_by_user_id" UUID,
    ADD CONSTRAINT "guide_profiles_languages_count_check"
        CHECK (cardinality("languages") <= 12),
    ADD CONSTRAINT "guide_profiles_specializations_count_check"
        CHECK (cardinality("guiding_specializations") <= 12),
    ADD CONSTRAINT "guide_profiles_service_areas_count_check"
        CHECK (cardinality("service_areas") <= 20);

CREATE INDEX "guide_profiles_verification_status_updated_at_idx"
    ON "guide_profiles"("verification_status", "updated_at");

ALTER TABLE "guide_profiles"
    ADD CONSTRAINT "guide_profiles_verified_by_user_id_fkey"
    FOREIGN KEY ("verified_by_user_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "guide_verification_history" (
    "id" UUID NOT NULL,
    "guide_user_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "event_type" "GuideVerificationEventType" NOT NULL,
    "from_status" "GuideVerificationStatus" NOT NULL,
    "to_status" "GuideVerificationStatus" NOT NULL,
    "private_note" VARCHAR(1000),
    "applicant_feedback" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guide_verification_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "guide_verification_history_guide_user_id_created_at_idx"
    ON "guide_verification_history"("guide_user_id", "created_at");
CREATE INDEX "guide_verification_history_actor_user_id_created_at_idx"
    ON "guide_verification_history"("actor_user_id", "created_at");

ALTER TABLE "guide_verification_history"
    ADD CONSTRAINT "guide_verification_history_guide_user_id_fkey"
    FOREIGN KEY ("guide_user_id") REFERENCES "guide_profiles"("user_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "guide_verification_history_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
