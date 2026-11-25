CREATE TYPE "BookingStatus" AS ENUM (
  'PENDING_GUIDE',
  'AWAITING_TOURIST_CONFIRMATION',
  'AWAITING_PAYMENT',
  'CONFIRMED',
  'DECLINED',
  'CANCELLED',
  'EXPIRED',
  'BLOCKED'
);

CREATE TYPE "BookingEventType" AS ENUM (
  'CREATED',
  'GUIDE_PROPOSED',
  'GUIDE_DECLINED',
  'TOURIST_ACCEPTED_FREE',
  'TOURIST_ACCEPTED_PAID',
  'TOURIST_CANCELLED',
  'ELIGIBILITY_LOST',
  'EXPIRED'
);

CREATE TYPE "BookingEventActorType" AS ENUM ('TOURIST', 'GUIDE', 'SYSTEM');
CREATE TYPE "BookingCancellationReason" AS ENUM ('TOURIST_CANCELLED');

CREATE TABLE "bookings" (
  "id" UUID NOT NULL,
  "tourist_user_id" UUID NOT NULL,
  "guide_user_id" UUID NOT NULL,
  "service_id" UUID NOT NULL,
  "source_request_id" UUID,
  "idempotency_key" UUID NOT NULL,
  "service_revision_snapshot" INTEGER NOT NULL,
  "service_title_snapshot" VARCHAR(120) NOT NULL,
  "service_area_snapshot" VARCHAR(160),
  "service_price_snapshot" DECIMAL(12,2),
  "service_currency_snapshot" CHAR(3) NOT NULL DEFAULT 'KES',
  "requested_start_at" TIMESTAMPTZ(6) NOT NULL,
  "requested_participant_count" INTEGER NOT NULL,
  "status" "BookingStatus" NOT NULL DEFAULT 'PENDING_GUIDE',
  "terms_version" INTEGER NOT NULL DEFAULT 0,
  "proposed_start_at" TIMESTAMPTZ(6),
  "proposed_duration_minutes" INTEGER,
  "proposed_total_amount" DECIMAL(12,2),
  "proposed_participant_count" INTEGER,
  "tourist_approved_terms_version" INTEGER,
  "proposed_at" TIMESTAMPTZ(6),
  "tourist_accepted_at" TIMESTAMPTZ(6),
  "confirmed_at" TIMESTAMPTZ(6),
  "declined_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "cancellation_reason" "BookingCancellationReason",
  "blocked_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bookings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bookings_service_revision_positive" CHECK ("service_revision_snapshot" > 0),
  CONSTRAINT "bookings_service_price_nonnegative" CHECK ("service_price_snapshot" IS NULL OR "service_price_snapshot" >= 0),
  CONSTRAINT "bookings_service_currency_kes" CHECK ("service_currency_snapshot" = 'KES'),
  CONSTRAINT "bookings_requested_participants_range" CHECK ("requested_participant_count" BETWEEN 1 AND 10),
  CONSTRAINT "bookings_terms_version_nonnegative" CHECK ("terms_version" >= 0),
  CONSTRAINT "bookings_proposed_terms_shape" CHECK (
    ("proposed_start_at" IS NULL AND "proposed_duration_minutes" IS NULL AND "proposed_total_amount" IS NULL AND "proposed_participant_count" IS NULL AND "proposed_at" IS NULL)
    OR
    ("proposed_start_at" IS NOT NULL AND "proposed_duration_minutes" IS NOT NULL AND "proposed_duration_minutes" BETWEEN 15 AND 1440 AND "proposed_total_amount" IS NOT NULL AND "proposed_total_amount" >= 0 AND "proposed_participant_count" IS NOT NULL AND "proposed_participant_count" BETWEEN 1 AND 10 AND "proposed_at" IS NOT NULL)
  ),
  CONSTRAINT "bookings_status_terms_shape" CHECK (
    ("status" <> 'PENDING_GUIDE' OR ("terms_version" = 0 AND "proposed_at" IS NULL AND "tourist_approved_terms_version" IS NULL AND "tourist_accepted_at" IS NULL AND "confirmed_at" IS NULL AND "expires_at" IS NOT NULL))
    AND ("status" <> 'AWAITING_TOURIST_CONFIRMATION' OR ("terms_version" > 0 AND "proposed_at" IS NOT NULL AND "expires_at" IS NOT NULL AND "tourist_approved_terms_version" IS NULL AND "tourist_accepted_at" IS NULL AND "confirmed_at" IS NULL))
    AND ("status" <> 'AWAITING_PAYMENT' OR ("terms_version" > 0 AND "tourist_approved_terms_version" IS NOT NULL AND "tourist_approved_terms_version" = "terms_version" AND "tourist_accepted_at" IS NOT NULL AND "confirmed_at" IS NULL AND "expires_at" IS NULL AND "proposed_total_amount" > 0))
    AND ("status" <> 'CONFIRMED' OR ("terms_version" > 0 AND "proposed_total_amount" = 0 AND "tourist_approved_terms_version" IS NOT NULL AND "tourist_approved_terms_version" = "terms_version" AND "tourist_accepted_at" IS NOT NULL AND "confirmed_at" IS NOT NULL))
    AND ("status" <> 'DECLINED' OR "declined_at" IS NOT NULL)
    AND ("status" <> 'CANCELLED' OR ("cancelled_at" IS NOT NULL AND "cancellation_reason" IS NOT NULL))
    AND ("status" <> 'BLOCKED' OR "blocked_at" IS NOT NULL)
    AND ("status" <> 'EXPIRED' OR "expires_at" IS NOT NULL)
    AND (("status" = 'CANCELLED') = ("cancellation_reason" IS NOT NULL))
  )
);

CREATE TABLE "booking_events" (
  "id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "actor_user_id" UUID,
  "actor_type" "BookingEventActorType" NOT NULL,
  "event_type" "BookingEventType" NOT NULL,
  "from_status" "BookingStatus",
  "to_status" "BookingStatus" NOT NULL,
  "terms_version" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "booking_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "booking_events_actor_shape" CHECK (
    ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL) OR
    ("actor_type" IN ('TOURIST', 'GUIDE') AND "actor_user_id" IS NOT NULL)
  ),
  CONSTRAINT "booking_events_terms_version_nonnegative" CHECK ("terms_version" >= 0),
  CONSTRAINT "booking_events_transition_shape" CHECK (
    ("event_type" = 'CREATED' AND "from_status" IS NULL AND "to_status" = 'PENDING_GUIDE' AND "actor_type" = 'TOURIST' AND "terms_version" = 0)
    OR ("event_type" = 'GUIDE_PROPOSED' AND "from_status" IS NOT NULL AND "from_status" IN ('PENDING_GUIDE', 'AWAITING_TOURIST_CONFIRMATION') AND "to_status" = 'AWAITING_TOURIST_CONFIRMATION' AND "actor_type" = 'GUIDE' AND "terms_version" IS NOT NULL AND "terms_version" > 0)
    OR ("event_type" = 'GUIDE_DECLINED' AND "from_status" = 'PENDING_GUIDE' AND "to_status" = 'DECLINED' AND "actor_type" = 'GUIDE')
    OR ("event_type" = 'TOURIST_ACCEPTED_FREE' AND "from_status" = 'AWAITING_TOURIST_CONFIRMATION' AND "to_status" = 'CONFIRMED' AND "actor_type" = 'TOURIST' AND "terms_version" IS NOT NULL AND "terms_version" > 0)
    OR ("event_type" = 'TOURIST_ACCEPTED_PAID' AND "from_status" = 'AWAITING_TOURIST_CONFIRMATION' AND "to_status" = 'AWAITING_PAYMENT' AND "actor_type" = 'TOURIST' AND "terms_version" IS NOT NULL AND "terms_version" > 0)
    OR ("event_type" = 'TOURIST_CANCELLED' AND "from_status" IN ('PENDING_GUIDE', 'AWAITING_TOURIST_CONFIRMATION', 'AWAITING_PAYMENT', 'CONFIRMED', 'BLOCKED') AND "to_status" = 'CANCELLED' AND "actor_type" = 'TOURIST')
    OR ("event_type" = 'ELIGIBILITY_LOST' AND "from_status" IN ('PENDING_GUIDE', 'AWAITING_TOURIST_CONFIRMATION', 'AWAITING_PAYMENT', 'CONFIRMED') AND "to_status" = 'BLOCKED' AND "actor_type" = 'SYSTEM')
    OR ("event_type" = 'EXPIRED' AND "from_status" IN ('PENDING_GUIDE', 'AWAITING_TOURIST_CONFIRMATION') AND "to_status" = 'EXPIRED' AND "actor_type" = 'SYSTEM')
  )
);

CREATE UNIQUE INDEX "bookings_tourist_idempotency_key"
  ON "bookings"("tourist_user_id", "idempotency_key");
CREATE UNIQUE INDEX "bookings_source_request_id_key"
  ON "bookings"("source_request_id");
CREATE UNIQUE INDEX "bookings_one_active_tourist_service_start_idx"
  ON "bookings"("tourist_user_id", "service_id", "requested_start_at")
  WHERE "status" IN ('PENDING_GUIDE', 'AWAITING_TOURIST_CONFIRMATION', 'AWAITING_PAYMENT', 'CONFIRMED', 'BLOCKED');
CREATE INDEX "bookings_tourist_status_created_idx"
  ON "bookings"("tourist_user_id", "status", "created_at");
CREATE INDEX "bookings_guide_status_requested_idx"
  ON "bookings"("guide_user_id", "status", "requested_start_at");
CREATE INDEX "bookings_service_status_idx"
  ON "bookings"("service_id", "status");
CREATE INDEX "booking_events_booking_created_idx"
  ON "booking_events"("booking_id", "created_at");
CREATE INDEX "booking_events_actor_created_idx"
  ON "booking_events"("actor_user_id", "created_at");

ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_tourist_user_id_fkey"
  FOREIGN KEY ("tourist_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_guide_user_id_fkey"
  FOREIGN KEY ("guide_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_service_id_guide_user_id_fkey"
  FOREIGN KEY ("service_id", "guide_user_id") REFERENCES "guide_services"("id", "guide_user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_source_request_id_fkey"
  FOREIGN KEY ("source_request_id") REFERENCES "tourist_guide_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_events"
  ADD CONSTRAINT "booking_events_booking_id_fkey"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_events"
  ADD CONSTRAINT "booking_events_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
