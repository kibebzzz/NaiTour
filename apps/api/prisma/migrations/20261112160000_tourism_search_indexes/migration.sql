-- Index the exact expressions used by the parameterized public search queries.
CREATE INDEX "attractions_published_search_idx"
ON "attractions"
USING GIN (to_tsvector('simple', coalesce("name", '') || ' ' || coalesce("description", '')))
WHERE "status" = 'PUBLISHED';

CREATE INDEX "activities_published_search_idx"
ON "activities"
USING GIN (to_tsvector('simple', coalesce("name", '') || ' ' || coalesce("description", '')))
WHERE "status" = 'PUBLISHED';
