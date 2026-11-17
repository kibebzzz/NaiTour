-- Add source provenance for researched tourism content. This migration is additive.
CREATE TABLE "attraction_sources" (
    "id" UUID NOT NULL,
    "attraction_id" UUID NOT NULL,
    "source_url" VARCHAR(2048) NOT NULL,
    "publisher" VARCHAR(160) NOT NULL,
    "verified_at" DATE NOT NULL,
    "supported_facts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attraction_sources_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attraction_sources_https_url_check" CHECK ("source_url" ~ '^https://[^[:space:]]+$'),
    CONSTRAINT "attraction_sources_publisher_nonempty_check" CHECK (length(btrim("publisher")) > 0),
    CONSTRAINT "attraction_sources_supported_facts_nonempty_check" CHECK (cardinality("supported_facts") > 0)
);

CREATE TABLE "activity_sources" (
    "id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "source_url" VARCHAR(2048) NOT NULL,
    "publisher" VARCHAR(160) NOT NULL,
    "verified_at" DATE NOT NULL,
    "supported_facts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "activity_sources_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "activity_sources_https_url_check" CHECK ("source_url" ~ '^https://[^[:space:]]+$'),
    CONSTRAINT "activity_sources_publisher_nonempty_check" CHECK (length(btrim("publisher")) > 0),
    CONSTRAINT "activity_sources_supported_facts_nonempty_check" CHECK (cardinality("supported_facts") > 0)
);

CREATE UNIQUE INDEX "attraction_sources_attraction_id_source_url_key"
    ON "attraction_sources"("attraction_id", "source_url");
CREATE UNIQUE INDEX "activity_sources_activity_id_source_url_key"
    ON "activity_sources"("activity_id", "source_url");

ALTER TABLE "attraction_sources"
    ADD CONSTRAINT "attraction_sources_attraction_id_fkey"
    FOREIGN KEY ("attraction_id") REFERENCES "attractions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "activity_sources"
    ADD CONSTRAINT "activity_sources_activity_id_fkey"
    FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
