-- Add location detail fields and an optional, restrictive Activity-to-Attraction link.
-- This migration only adds nullable columns, a foreign key, and an index; it preserves existing rows.
ALTER TABLE "attractions"
    ADD COLUMN "visitor_access_information" VARCHAR(1000);

ALTER TABLE "activities"
    ADD COLUMN "meeting_point" VARCHAR(300),
    ADD COLUMN "attraction_id" UUID;

ALTER TABLE "activities"
    ADD CONSTRAINT "activities_attraction_id_fkey"
    FOREIGN KEY ("attraction_id") REFERENCES "attractions"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "activities_attraction_id_idx" ON "activities"("attraction_id");
