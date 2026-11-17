ALTER TABLE "attractions"
ADD CONSTRAINT "attractions_entry_fee_nonnegative_check"
CHECK ("entry_fee" IS NULL OR "entry_fee" >= 0);

ALTER TABLE "activities"
ADD CONSTRAINT "activities_price_nonnegative_check"
CHECK ("price" IS NULL OR "price" >= 0);

ALTER TABLE "activities"
ADD CONSTRAINT "activities_duration_positive_check"
CHECK ("duration_minutes" IS NULL OR "duration_minutes" > 0);
