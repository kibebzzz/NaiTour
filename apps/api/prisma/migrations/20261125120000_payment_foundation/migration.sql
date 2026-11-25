-- Additive Phase 8.3 payment foundation. Existing booking and account rows are retained.
CREATE TYPE "PaymentProvider" AS ENUM ('LOCAL_MOCK');
CREATE TYPE "PaymentStatus" AS ENUM (
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'TIMED_OUT',
  'REQUIRES_REVIEW'
);
CREATE TYPE "PaymentAttemptStatus" AS ENUM (
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'TIMED_OUT',
  'REQUIRES_REVIEW'
);
CREATE TYPE "PaymentEventType" AS ENUM (
  'INITIATED',
  'RETRY_INITIATED',
  'PROVIDER_SUCCEEDED',
  'PROVIDER_FAILED',
  'PROVIDER_TIMED_OUT',
  'LATE_SUCCESS_REQUIRES_REVIEW',
  'ELIGIBILITY_LOST_REQUIRES_REVIEW',
  'SCHEDULE_CONFLICT_REQUIRES_REVIEW',
  'STALE_OUTCOME_IGNORED'
);

ALTER TABLE "bookings"
  ADD COLUMN "payment_confirmed_at" TIMESTAMPTZ(6);

ALTER TABLE "bookings"
  DROP CONSTRAINT "bookings_status_terms_shape";

ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_status_terms_shape" CHECK (
    ("status" <> 'PENDING_GUIDE' OR ("terms_version" = 0 AND "proposed_at" IS NULL AND "tourist_approved_terms_version" IS NULL AND "tourist_accepted_at" IS NULL AND "confirmed_at" IS NULL AND "expires_at" IS NOT NULL))
    AND ("status" <> 'AWAITING_TOURIST_CONFIRMATION' OR ("terms_version" > 0 AND "proposed_at" IS NOT NULL AND "expires_at" IS NOT NULL AND "tourist_approved_terms_version" IS NULL AND "tourist_accepted_at" IS NULL AND "confirmed_at" IS NULL))
    AND ("status" <> 'AWAITING_PAYMENT' OR ("terms_version" > 0 AND "tourist_approved_terms_version" IS NOT NULL AND "tourist_approved_terms_version" = "terms_version" AND "tourist_accepted_at" IS NOT NULL AND "confirmed_at" IS NULL AND "expires_at" IS NULL AND "proposed_total_amount" > 0))
    AND ("status" <> 'CONFIRMED' OR ("terms_version" > 0 AND "tourist_approved_terms_version" IS NOT NULL AND "tourist_approved_terms_version" = "terms_version" AND "tourist_accepted_at" IS NOT NULL AND "confirmed_at" IS NOT NULL AND (("proposed_total_amount" = 0 AND "payment_confirmed_at" IS NULL) OR ("proposed_total_amount" > 0 AND "payment_confirmed_at" IS NOT NULL))))
    AND ("status" <> 'DECLINED' OR "declined_at" IS NOT NULL)
    AND ("status" <> 'CANCELLED' OR ("cancelled_at" IS NOT NULL AND "cancellation_reason" IS NOT NULL))
    AND ("status" <> 'BLOCKED' OR "blocked_at" IS NOT NULL)
    AND ("status" <> 'EXPIRED' OR "expires_at" IS NOT NULL)
    AND (("status" = 'CANCELLED') = ("cancellation_reason" IS NOT NULL))
  );

CREATE TABLE "payments" (
  "id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "provider" "PaymentProvider" NOT NULL DEFAULT 'LOCAL_MOCK',
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "amount" DECIMAL(12,2) NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'KES',
  "terms_version" INTEGER NOT NULL,
  "current_attempt_number" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "payments_currency_kes" CHECK ("currency" = 'KES'),
  CONSTRAINT "payments_terms_version_positive" CHECK ("terms_version" > 0),
  CONSTRAINT "payments_attempt_number_range" CHECK ("current_attempt_number" BETWEEN 1 AND 3)
);

CREATE TABLE "payment_attempts" (
  "id" UUID NOT NULL,
  "payment_id" UUID NOT NULL,
  "attempt_number" INTEGER NOT NULL,
  "idempotency_key" UUID NOT NULL,
  "provider_correlation_id" UUID NOT NULL,
  "provider_attempt_id" UUID NOT NULL,
  "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'PENDING',
  "amount" DECIMAL(12,2) NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'KES',
  "terms_version" INTEGER NOT NULL,
  "provider_transaction_reference" VARCHAR(80),
  "initiated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "outcome_received_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_attempts_number_range" CHECK ("attempt_number" BETWEEN 1 AND 3),
  CONSTRAINT "payment_attempts_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "payment_attempts_currency_kes" CHECK ("currency" = 'KES'),
  CONSTRAINT "payment_attempts_terms_version_positive" CHECK ("terms_version" > 0),
  CONSTRAINT "payment_attempts_reference_safe" CHECK ("provider_transaction_reference" IS NULL OR "provider_transaction_reference" ~ '^[A-Za-z0-9._-]{1,80}$'),
  CONSTRAINT "payment_attempts_status_timestamps" CHECK (
    ("status" = 'PENDING' AND "outcome_received_at" IS NULL AND "completed_at" IS NULL AND "provider_transaction_reference" IS NULL)
    OR ("status" = 'SUCCEEDED' AND "outcome_received_at" IS NOT NULL AND "completed_at" IS NOT NULL AND "provider_transaction_reference" IS NOT NULL)
    OR ("status" IN ('FAILED', 'TIMED_OUT') AND "outcome_received_at" IS NOT NULL AND "completed_at" IS NOT NULL)
    OR ("status" = 'REQUIRES_REVIEW' AND "outcome_received_at" IS NOT NULL AND "completed_at" IS NOT NULL AND "provider_transaction_reference" IS NOT NULL)
  )
);

CREATE TABLE "payment_events" (
  "id" UUID NOT NULL,
  "payment_id" UUID NOT NULL,
  "attempt_id" UUID,
  "actor_user_id" UUID,
  "actor_type" "BookingEventActorType" NOT NULL,
  "event_type" "PaymentEventType" NOT NULL,
  "provider_event_id" VARCHAR(128),
  "payment_status_from" "PaymentStatus",
  "payment_status_to" "PaymentStatus",
  "booking_status_from" "BookingStatus",
  "booking_status_to" "BookingStatus",
  "terms_version" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_events_actor_shape" CHECK (
    ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL)
    OR ("actor_type" = 'TOURIST' AND "actor_user_id" IS NOT NULL)
  ),
  CONSTRAINT "payment_events_terms_version_positive" CHECK ("terms_version" > 0),
  CONSTRAINT "payment_events_provider_id_safe" CHECK ("provider_event_id" IS NULL OR "provider_event_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT "payment_events_status_shape" CHECK (
    "payment_status_to" IS NOT NULL AND "booking_status_from" IS NOT NULL AND "booking_status_to" IS NOT NULL
  )
);

CREATE UNIQUE INDEX "payments_booking_id_key" ON "payments"("booking_id");
CREATE INDEX "payments_status_updated_idx" ON "payments"("status", "updated_at");
CREATE UNIQUE INDEX "payment_attempts_idempotency_key" ON "payment_attempts"("idempotency_key");
CREATE UNIQUE INDEX "payment_attempts_provider_correlation_key" ON "payment_attempts"("provider_correlation_id");
CREATE UNIQUE INDEX "payment_attempts_provider_attempt_key" ON "payment_attempts"("provider_attempt_id");
CREATE UNIQUE INDEX "payment_attempts_payment_number_key" ON "payment_attempts"("payment_id", "attempt_number");
CREATE INDEX "payment_attempts_payment_status_idx" ON "payment_attempts"("payment_id", "status");
CREATE UNIQUE INDEX "payment_attempts_one_success_per_payment_idx" ON "payment_attempts"("payment_id") WHERE "status" = 'SUCCEEDED';
CREATE UNIQUE INDEX "payment_events_provider_event_key" ON "payment_events"("provider_event_id");
CREATE INDEX "payment_events_payment_created_idx" ON "payment_events"("payment_id", "created_at");
CREATE INDEX "payment_events_attempt_created_idx" ON "payment_events"("attempt_id", "created_at");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_booking_id_fkey"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_attempts"
  ADD CONSTRAINT "payment_attempts_payment_id_fkey"
  FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_events"
  ADD CONSTRAINT "payment_events_payment_id_fkey"
  FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_events"
  ADD CONSTRAINT "payment_events_attempt_id_fkey"
  FOREIGN KEY ("attempt_id") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_events"
  ADD CONSTRAINT "payment_events_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
