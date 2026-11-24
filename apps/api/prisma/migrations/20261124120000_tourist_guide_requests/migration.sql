CREATE TYPE "TouristGuideRequestStatus" AS ENUM (
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'CANCELLED'
);

CREATE TYPE "TouristGuideRequestEventType" AS ENUM (
  'CREATED',
  'ACCEPTED',
  'DECLINED',
  'CANCELLED',
  'CLARIFICATION_ADDED'
);

CREATE TYPE "TouristGuideRequestCancellationReason" AS ENUM (
  'TOURIST_CANCELLED',
  'ACCOUNT_UNAVAILABLE',
  'GUIDE_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'ATTRACTION_UNAVAILABLE'
);

CREATE TYPE "GuideBusinessContactVisibility" AS ENUM (
  'PRIVATE',
  'AFTER_ACCEPTANCE',
  'PUBLIC'
);

-- The existing id primary key makes this additional composite key safe and permits
-- the request's service/guide pair to be enforced by a foreign key.
CREATE UNIQUE INDEX "guide_services_id_guide_user_id_key"
  ON "guide_services"("id", "guide_user_id");

CREATE TABLE "tourist_guide_requests" (
  "id" UUID NOT NULL,
  "tourist_user_id" UUID NOT NULL,
  "guide_user_id" UUID NOT NULL,
  "service_id" UUID NOT NULL,
  "service_revision_snapshot" INTEGER NOT NULL,
  "service_title_snapshot" VARCHAR(120) NOT NULL,
  "service_area_snapshot" VARCHAR(160),
  "preferred_date" DATE,
  "tourist_message" VARCHAR(2000) NOT NULL,
  "status" "TouristGuideRequestStatus" NOT NULL DEFAULT 'PENDING',
  "cancellation_reason" "TouristGuideRequestCancellationReason",
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "accepted_at" TIMESTAMPTZ(6),
  "declined_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  CONSTRAINT "tourist_guide_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tourist_guide_requests_revision_positive" CHECK ("service_revision_snapshot" > 0),
  CONSTRAINT "tourist_guide_requests_message_nonempty" CHECK (length(btrim("tourist_message")) BETWEEN 1 AND 2000),
  CONSTRAINT "tourist_guide_requests_status_timestamps" CHECK (
    ("status" = 'PENDING' AND "accepted_at" IS NULL AND "declined_at" IS NULL AND "cancelled_at" IS NULL AND "cancellation_reason" IS NULL)
    OR ("status" = 'ACCEPTED' AND "accepted_at" IS NOT NULL AND "declined_at" IS NULL AND "cancelled_at" IS NULL AND "cancellation_reason" IS NULL)
    OR ("status" = 'DECLINED' AND "accepted_at" IS NULL AND "declined_at" IS NOT NULL AND "cancelled_at" IS NULL AND "cancellation_reason" IS NULL)
    OR ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL AND "cancellation_reason" IS NOT NULL)
  )
);

CREATE TABLE "tourist_guide_request_events" (
  "id" UUID NOT NULL,
  "request_id" UUID NOT NULL,
  "actor_user_id" UUID,
  "event_type" "TouristGuideRequestEventType" NOT NULL,
  "from_status" "TouristGuideRequestStatus",
  "to_status" "TouristGuideRequestStatus" NOT NULL,
  "cancellation_reason" "TouristGuideRequestCancellationReason",
  "response_text" VARCHAR(1500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tourist_guide_request_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tourist_guide_request_event_shape" CHECK (
    ("event_type" = 'CREATED' AND "from_status" IS NULL AND "to_status" = 'PENDING' AND "response_text" IS NULL AND "cancellation_reason" IS NULL)
    OR ("event_type" = 'ACCEPTED' AND "from_status" = 'PENDING' AND "to_status" = 'ACCEPTED' AND "response_text" IS NOT NULL AND "cancellation_reason" IS NULL)
    OR ("event_type" = 'DECLINED' AND "from_status" = 'PENDING' AND "to_status" = 'DECLINED' AND "response_text" IS NOT NULL AND "cancellation_reason" IS NULL)
    OR ("event_type" = 'CANCELLED' AND "from_status" IN ('PENDING', 'ACCEPTED') AND "to_status" = 'CANCELLED' AND "response_text" IS NULL AND "cancellation_reason" IS NOT NULL)
    OR ("event_type" = 'CLARIFICATION_ADDED' AND "from_status" = 'ACCEPTED' AND "to_status" = 'ACCEPTED' AND "response_text" IS NOT NULL AND "cancellation_reason" IS NULL)
  ),
  CONSTRAINT "tourist_guide_request_event_response_nonempty" CHECK (
    "response_text" IS NULL OR length(btrim("response_text")) BETWEEN 1 AND 1500
  ),
  CONSTRAINT "tourist_guide_request_system_cancel_actor" CHECK (
    "event_type" <> 'CANCELLED' OR
    (("cancellation_reason" = 'TOURIST_CANCELLED' AND "actor_user_id" IS NOT NULL) OR
     ("cancellation_reason" <> 'TOURIST_CANCELLED' AND "actor_user_id" IS NULL))
  )
);

CREATE TABLE "guide_business_contacts" (
  "guide_user_id" UUID NOT NULL,
  "business_phone" VARCHAR(16),
  "whatsapp_phone" VARCHAR(16),
  "sharing_enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "visibility" "GuideBusinessContactVisibility" NOT NULL DEFAULT 'AFTER_ACCEPTANCE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "guide_business_contacts_pkey" PRIMARY KEY ("guide_user_id"),
  CONSTRAINT "guide_business_contacts_phone_format" CHECK (
    ("business_phone" IS NULL OR "business_phone" ~ '^\+[1-9][0-9]{7,14}$') AND
    ("whatsapp_phone" IS NULL OR "whatsapp_phone" ~ '^\+[1-9][0-9]{7,14}$')
  ),
  CONSTRAINT "guide_business_contacts_opt_in_has_number" CHECK (
    NOT "sharing_enabled" OR "business_phone" IS NOT NULL OR "whatsapp_phone" IS NOT NULL
  )
);

CREATE UNIQUE INDEX "tourist_guide_requests_one_active_per_tourist_service_idx"
  ON "tourist_guide_requests"("tourist_user_id", "service_id")
  WHERE "status" IN ('PENDING', 'ACCEPTED');
CREATE INDEX "tourist_guide_requests_tourist_status_created_idx"
  ON "tourist_guide_requests"("tourist_user_id", "status", "created_at");
CREATE INDEX "tourist_guide_requests_guide_status_created_idx"
  ON "tourist_guide_requests"("guide_user_id", "status", "created_at");
CREATE INDEX "tourist_guide_requests_service_status_idx"
  ON "tourist_guide_requests"("service_id", "status");
CREATE UNIQUE INDEX "tourist_guide_request_events_request_event_type_key"
  ON "tourist_guide_request_events"("request_id", "event_type");
CREATE INDEX "tourist_guide_request_events_request_created_idx"
  ON "tourist_guide_request_events"("request_id", "created_at");
CREATE INDEX "tourist_guide_request_events_actor_created_idx"
  ON "tourist_guide_request_events"("actor_user_id", "created_at");

ALTER TABLE "tourist_guide_requests"
  ADD CONSTRAINT "tourist_guide_requests_tourist_user_id_fkey"
  FOREIGN KEY ("tourist_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tourist_guide_requests"
  ADD CONSTRAINT "tourist_guide_requests_guide_user_id_fkey"
  FOREIGN KEY ("guide_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tourist_guide_requests"
  ADD CONSTRAINT "tourist_guide_requests_service_guide_fkey"
  FOREIGN KEY ("service_id", "guide_user_id") REFERENCES "guide_services"("id", "guide_user_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tourist_guide_request_events"
  ADD CONSTRAINT "tourist_guide_request_events_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "tourist_guide_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tourist_guide_request_events"
  ADD CONSTRAINT "tourist_guide_request_events_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guide_business_contacts"
  ADD CONSTRAINT "guide_business_contacts_guide_user_id_fkey"
  FOREIGN KEY ("guide_user_id") REFERENCES "guide_profiles"("user_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
