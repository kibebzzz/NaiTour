-- Add one separately sourced, non-entrance point per attraction.
-- This is additive: existing attractions, entrances, sources and publication fields are untouched.
CREATE TYPE "GeneralAttractionLocationType" AS ENUM ('GENERAL_ATTRACTION_POINT');

CREATE TABLE "attraction_general_locations" (
    "id" UUID NOT NULL,
    "attraction_id" UUID NOT NULL,
    "location_type" "GeneralAttractionLocationType" NOT NULL DEFAULT 'GENERAL_ATTRACTION_POINT',
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "accuracy_meters" INTEGER,
    "source_url" VARCHAR(2048) NOT NULL,
    "publisher" VARCHAR(160) NOT NULL,
    "source_checked_at" DATE NOT NULL,
    "supported_facts" TEXT[] NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attraction_general_locations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attraction_general_locations_latitude_bounds_check" CHECK ("latitude" BETWEEN -90 AND 90),
    CONSTRAINT "attraction_general_locations_longitude_bounds_check" CHECK ("longitude" BETWEEN -180 AND 180),
    CONSTRAINT "attraction_general_locations_accuracy_positive_check" CHECK ("accuracy_meters" IS NULL OR "accuracy_meters" BETWEEN 1 AND 100000),
    CONSTRAINT "attraction_general_locations_source_https_check" CHECK ("source_url" ~ '^https://[^[:space:]]+$'),
    CONSTRAINT "attraction_general_locations_publisher_nonempty_check" CHECK (length(btrim("publisher")) > 0),
    CONSTRAINT "attraction_general_locations_source_checked_at_check" CHECK ("source_checked_at" <= CURRENT_DATE),
    CONSTRAINT "attraction_general_locations_supported_facts_check" CHECK (
      cardinality("supported_facts") BETWEEN 2 AND 3
      AND "supported_facts" <@ ARRAY['ATTRACTION_IDENTITY', 'GENERAL_LOCATION', 'COORDINATES']::TEXT[]
      AND "supported_facts" @> ARRAY['GENERAL_LOCATION', 'COORDINATES']::TEXT[]
    )
);

CREATE UNIQUE INDEX "attraction_general_locations_attraction_id_key"
    ON "attraction_general_locations"("attraction_id");
CREATE INDEX "attraction_general_locations_is_active_latitude_longitude_idx"
    ON "attraction_general_locations"("is_active", "latitude", "longitude");

ALTER TABLE "attraction_general_locations"
    ADD CONSTRAINT "attraction_general_locations_attraction_id_fkey"
    FOREIGN KEY ("attraction_id") REFERENCES "attractions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
