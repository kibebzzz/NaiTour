-- Constrain reviewed provenance to the factual claims supported by the API workflow.
ALTER TABLE "attraction_entrance_sources"
    ADD CONSTRAINT "attraction_entrance_sources_supported_facts_allowed_check"
    CHECK (
      cardinality("supported_facts") BETWEEN 1 AND 3
      AND "supported_facts" <@ ARRAY['ENTRANCE_IDENTITY', 'COORDINATES', 'VISITOR_ACCESS']::TEXT[]
    );
