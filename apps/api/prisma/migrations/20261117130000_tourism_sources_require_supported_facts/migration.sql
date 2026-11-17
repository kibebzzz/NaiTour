-- Require callers to supply supported facts; no existing rows are changed.
ALTER TABLE "attraction_sources"
    ALTER COLUMN "supported_facts" DROP DEFAULT;

ALTER TABLE "activity_sources"
    ALTER COLUMN "supported_facts" DROP DEFAULT;
