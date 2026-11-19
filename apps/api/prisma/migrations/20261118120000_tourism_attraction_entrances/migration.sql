-- Add verified visitor entrance and provenance infrastructure. Existing records are untouched.
CREATE TYPE "EntranceVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'ARCHIVED');
CREATE TYPE "EntranceSourceStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED');

CREATE TABLE "attraction_entrances" (
    "id" UUID NOT NULL,
    "attraction_id" UUID NOT NULL,
    "identifier" VARCHAR(80) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "visitor_access_notes" VARCHAR(1000),
    "accuracy_meters" INTEGER,
    "review_notes" VARCHAR(1000),
    "verification_status" "EntranceVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verified_at" TIMESTAMPTZ(6),
    "verified_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_user_id" UUID,
    "archived_at" TIMESTAMPTZ(6),
    "archived_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attraction_entrances_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attraction_entrances_latitude_bounds_check" CHECK ("latitude" BETWEEN -90 AND 90),
    CONSTRAINT "attraction_entrances_longitude_bounds_check" CHECK ("longitude" BETWEEN -180 AND 180),
    CONSTRAINT "attraction_entrances_accuracy_positive_check" CHECK ("accuracy_meters" IS NULL OR "accuracy_meters" > 0),
    CONSTRAINT "attraction_entrances_identifier_nonempty_check" CHECK (length(btrim("identifier")) > 0),
    CONSTRAINT "attraction_entrances_name_nonempty_check" CHECK (length(btrim("name")) > 0),
    CONSTRAINT "attraction_entrances_verified_review_fields_check" CHECK (
      ("verification_status" = 'VERIFIED' AND "verified_at" IS NOT NULL AND "verified_by_user_id" IS NOT NULL)
      OR ("verification_status" <> 'VERIFIED' AND "verified_at" IS NULL AND "verified_by_user_id" IS NULL)
    ),
    CONSTRAINT "attraction_entrances_reviewer_fields_check" CHECK (("reviewed_at" IS NULL) = ("reviewed_by_user_id" IS NULL)),
    CONSTRAINT "attraction_entrances_archival_fields_check" CHECK (
      ("verification_status" = 'ARCHIVED' AND "archived_at" IS NOT NULL AND "archived_by_user_id" IS NOT NULL)
      OR ("verification_status" <> 'ARCHIVED' AND "archived_at" IS NULL AND "archived_by_user_id" IS NULL)
    )
);

CREATE TABLE "attraction_entrance_sources" (
    "id" UUID NOT NULL,
    "entrance_id" UUID NOT NULL,
    "source_url" VARCHAR(2048) NOT NULL,
    "publisher" VARCHAR(160) NOT NULL,
    "verified_at" DATE NOT NULL,
    "supported_facts" TEXT[] NOT NULL,
    "status" "EntranceSourceStatus" NOT NULL DEFAULT 'PENDING',
    "review_notes" VARCHAR(1000),
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attraction_entrance_sources_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attraction_entrance_sources_https_url_check" CHECK ("source_url" ~ '^https://[^[:space:]]+$'),
    CONSTRAINT "attraction_entrance_sources_publisher_nonempty_check" CHECK (length(btrim("publisher")) > 0),
    CONSTRAINT "attraction_entrance_sources_supported_facts_nonempty_check" CHECK (cardinality("supported_facts") > 0),
    CONSTRAINT "attraction_entrance_sources_reviewer_fields_check" CHECK (
      ("status" IN ('APPROVED', 'REJECTED') AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL)
      OR ("status" = 'PENDING' AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL)
      OR ("status" = 'ARCHIVED' AND (("reviewed_at" IS NULL) = ("reviewed_by_user_id" IS NULL)))
    )
);

CREATE UNIQUE INDEX "attraction_entrances_attraction_id_identifier_key"
    ON "attraction_entrances"("attraction_id", "identifier");
CREATE INDEX "attraction_entrances_verification_status_attraction_id_idx"
    ON "attraction_entrances"("verification_status", "attraction_id");
CREATE INDEX "attraction_entrances_verification_status_latitude_longitude_idx"
    ON "attraction_entrances"("verification_status", "latitude", "longitude");
CREATE UNIQUE INDEX "attraction_entrance_sources_entrance_id_source_url_key"
    ON "attraction_entrance_sources"("entrance_id", "source_url");
CREATE INDEX "attraction_entrance_sources_entrance_id_status_idx"
    ON "attraction_entrance_sources"("entrance_id", "status");

ALTER TABLE "attraction_entrances"
    ADD CONSTRAINT "attraction_entrances_attraction_id_fkey"
    FOREIGN KEY ("attraction_id") REFERENCES "attractions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attraction_entrances"
    ADD CONSTRAINT "attraction_entrances_verified_by_user_id_fkey"
    FOREIGN KEY ("verified_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attraction_entrances"
    ADD CONSTRAINT "attraction_entrances_reviewed_by_user_id_fkey"
    FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attraction_entrances"
    ADD CONSTRAINT "attraction_entrances_archived_by_user_id_fkey"
    FOREIGN KEY ("archived_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attraction_entrance_sources"
    ADD CONSTRAINT "attraction_entrance_sources_entrance_id_fkey"
    FOREIGN KEY ("entrance_id") REFERENCES "attraction_entrances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attraction_entrance_sources"
    ADD CONSTRAINT "attraction_entrance_sources_reviewed_by_user_id_fkey"
    FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Extend only the existing Attraction model with a relation; no attraction rows are updated.
