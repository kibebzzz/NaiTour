import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/prisma/client.ts";
import type {
  BookingStatus,
  PaymentAttemptStatus,
  PaymentEventType,
  PaymentStatus,
} from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import {
  blockIneligibleBooking,
  hasScheduleConflict,
  isBookingCurrentlyEligible,
  lockBookingEligibilityRows,
} from "../guide/booking-service.ts";
import { loadEligibleService } from "../guide/request-service.ts";
import {
  isVerifiedLocalMockOutcome,
  localMockPaymentsEnabled,
  localMockPaymentProvider,
  type PaymentProviderAdapter,
} from "./provider.ts";

const MAX_PAYMENT_ATTEMPTS = 3;
const PAYMENT_ATTEMPT_TTL_MS = 15 * 60 * 1000;
const referencePattern = /^[A-Za-z0-9._-]{1,80}$/;

export class PaymentError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PaymentError";
    this.status = status;
    this.code = code;
  }
}

const paymentInclude = {
  booking: {
    select: {
      id: true,
      touristUserId: true,
      guideUserId: true,
      serviceId: true,
      status: true,
      termsVersion: true,
      touristApprovedTermsVersion: true,
      touristAcceptedAt: true,
      proposedStartAt: true,
      proposedDurationMinutes: true,
      proposedTotalAmount: true,
    },
  },
  attempts: {
    orderBy: { attemptNumber: "asc" as const },
    select: {
      id: true,
      attemptNumber: true,
      status: true,
      amount: true,
      currency: true,
      termsVersion: true,
      initiatedAt: true,
      outcomeReceivedAt: true,
      completedAt: true,
    },
  },
  events: {
    orderBy: { createdAt: "asc" as const },
    select: {
      eventType: true,
      paymentStatusFrom: true,
      paymentStatusTo: true,
      bookingStatusFrom: true,
      bookingStatusTo: true,
      termsVersion: true,
      createdAt: true,
    },
  },
} satisfies Prisma.PaymentInclude;

type PaymentRecord = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;
type Transaction = Prisma.TransactionClient;

export type TouristPaymentView = {
  id: string;
  bookingId: string;
  status: PaymentStatus;
  amount: string;
  currency: "KES";
  termsVersion: number;
  currentAttemptNumber: number;
  mode: "SIMULATED";
  attempts: Array<{
    attemptNumber: number;
    status: PaymentAttemptStatus;
    amount: string;
    currency: "KES";
    termsVersion: number;
    initiatedAt: string;
    outcomeReceivedAt: string | null;
    completedAt: string | null;
  }>;
  events: Array<{
    type: PaymentEventType;
    paymentStatusFrom: PaymentStatus | null;
    paymentStatusTo: PaymentStatus;
    bookingStatusFrom: BookingStatus;
    bookingStatusTo: BookingStatus;
    termsVersion: number;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

function toTouristPaymentView(record: PaymentRecord): TouristPaymentView {
  return {
    id: record.id,
    bookingId: record.bookingId,
    status: record.status,
    amount: record.amount.toFixed(2),
    currency: "KES",
    termsVersion: record.termsVersion,
    currentAttemptNumber: record.currentAttemptNumber,
    mode: "SIMULATED",
    attempts: record.attempts.map((attempt) => ({
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      amount: attempt.amount.toFixed(2),
      currency: "KES",
      termsVersion: attempt.termsVersion,
      initiatedAt: attempt.initiatedAt.toISOString(),
      outcomeReceivedAt: attempt.outcomeReceivedAt?.toISOString() ?? null,
      completedAt: attempt.completedAt?.toISOString() ?? null,
    })),
    events: record.events.map((event) => ({
      type: event.eventType,
      paymentStatusFrom: event.paymentStatusFrom,
      paymentStatusTo: event.paymentStatusTo!,
      bookingStatusFrom: event.bookingStatusFrom!,
      bookingStatusTo: event.bookingStatusTo!,
      termsVersion: event.termsVersion,
      createdAt: event.createdAt.toISOString(),
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function eventData(input: {
  paymentId: string;
  attemptId: string | null;
  actorUserId: string | null;
  actorType: "TOURIST" | "SYSTEM";
  eventType: PaymentEventType;
  providerEventId?: string | null;
  paymentStatusFrom: PaymentStatus | null;
  paymentStatusTo: PaymentStatus;
  bookingStatusFrom: BookingStatus;
  bookingStatusTo: BookingStatus;
  termsVersion: number;
}) {
  return {
    paymentId: input.paymentId,
    attemptId: input.attemptId,
    actorUserId: input.actorUserId,
    actorType: input.actorType,
    eventType: input.eventType,
    providerEventId: input.providerEventId ?? null,
    paymentStatusFrom: input.paymentStatusFrom,
    paymentStatusTo: input.paymentStatusTo,
    bookingStatusFrom: input.bookingStatusFrom,
    bookingStatusTo: input.bookingStatusTo,
    termsVersion: input.termsVersion,
  };
}

async function loadPaymentView(paymentId: string, touristUserId: string) {
  const record = await prisma.payment.findFirst({
    where: { id: paymentId, booking: { is: { touristUserId } } },
    include: paymentInclude,
  });
  if (!record) throw new PaymentError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
  return toTouristPaymentView(record);
}

async function loadPaymentRecord(paymentId: string, touristUserId: string) {
  const record = await prisma.payment.findFirst({
    where: { id: paymentId, booking: { is: { touristUserId } } },
    include: paymentInclude,
  });
  if (!record) throw new PaymentError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
  return record;
}

function mapKnownError(error: unknown): never {
  if (error instanceof PaymentError) throw error;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002" || error.code === "P2034") {
      throw new PaymentError(409, "PAYMENT_CHANGED", "The payment changed. Reload and try again.");
    }
  }
  throw error;
}

async function markInitiationFailure(paymentId: string, attemptId: string, bookingId: string) {
  await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${bookingId}::uuid FOR UPDATE`;
    await transaction.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${paymentId}::uuid FOR UPDATE`;
    const [payment, booking] = await Promise.all([
      transaction.payment.findUniqueOrThrow({ where: { id: paymentId } }),
      transaction.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true } }),
    ]);
    const attempt = await transaction.paymentAttempt.findUniqueOrThrow({
      where: { id: attemptId },
    });
    if (attempt.status !== "PENDING" || payment.status !== "PENDING") return;
    const now = new Date();
    await transaction.paymentAttempt.update({
      where: { id: attempt.id },
      data: { status: "FAILED", outcomeReceivedAt: now, completedAt: now },
    });
    await transaction.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    await transaction.paymentEvent.create({
      data: eventData({
        paymentId,
        attemptId,
        actorUserId: null,
        actorType: "SYSTEM",
        eventType: "PROVIDER_FAILED",
        paymentStatusFrom: "PENDING",
        paymentStatusTo: "FAILED",
        bookingStatusFrom: booking.status,
        bookingStatusTo: booking.status,
        termsVersion: attempt.termsVersion,
      }),
    });
  });
}

export async function initiateTouristPayment(
  touristUserId: string,
  bookingId: string,
  idempotencyKey: string,
  provider: PaymentProviderAdapter = localMockPaymentProvider,
) {
  try {
    if (provider.name === "LOCAL_MOCK" && !localMockPaymentsEnabled()) {
      throw new PaymentError(
        503,
        "PAYMENTS_UNAVAILABLE",
        "The simulated payment provider is disabled.",
      );
    }
    const candidatePaymentId = randomUUID();
    const candidateAttemptId = randomUUID();
    const candidateCorrelationId = randomUUID();
    const candidateProviderAttemptId = randomUUID();

    const result = await prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${bookingId}::uuid AND "tourist_user_id" = ${touristUserId}::uuid FOR UPDATE`;
        const booking = await transaction.booking.findFirst({
          where: { id: bookingId, touristUserId },
          select: {
            id: true,
            touristUserId: true,
            guideUserId: true,
            serviceId: true,
            serviceRevisionSnapshot: true,
            status: true,
            termsVersion: true,
            touristApprovedTermsVersion: true,
            touristAcceptedAt: true,
            proposedStartAt: true,
            proposedDurationMinutes: true,
            proposedTotalAmount: true,
          },
        });
        if (!booking) throw new PaymentError(404, "BOOKING_NOT_FOUND", "Booking not found.");

        const priorAttempt = await transaction.paymentAttempt.findUnique({
          where: { idempotencyKey },
          include: { payment: { select: { id: true, bookingId: true } } },
        });
        if (priorAttempt) {
          if (priorAttempt.payment.bookingId !== bookingId) {
            throw new PaymentError(
              409,
              "IDEMPOTENCY_KEY_REUSED",
              "This payment key was already used.",
            );
          }
          return {
            paymentId: priorAttempt.paymentId,
            createdAttemptId: null as string | null,
            replayed: true,
          };
        }

        if (
          booking.status !== "AWAITING_PAYMENT" ||
          booking.termsVersion < 1 ||
          booking.touristApprovedTermsVersion !== booking.termsVersion ||
          !booking.touristAcceptedAt ||
          !booking.proposedStartAt ||
          booking.proposedDurationMinutes === null ||
          !booking.proposedTotalAmount ||
          booking.proposedTotalAmount.lte(0)
        ) {
          throw new PaymentError(
            409,
            "PAYMENT_NOT_AVAILABLE",
            "Payment is available only after you accept the guide's current positive KES total.",
          );
        }

        await lockBookingEligibilityRows(
          transaction,
          booking.guideUserId,
          booking.serviceId,
          touristUserId,
        );
        const service = await loadEligibleService(transaction, booking.serviceId);
        if (!(await isBookingCurrentlyEligible(transaction, booking, service))) {
          await blockIneligibleBooking(transaction, booking);
          return {
            paymentId: null,
            createdAttemptId: null,
            replayed: false,
            failure: "ineligible" as const,
          };
        }

        const existingPayment = await transaction.payment.findUnique({ where: { bookingId } });
        if (existingPayment) {
          await transaction.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${existingPayment.id}::uuid FOR UPDATE`;
          const payment = await transaction.payment.findUniqueOrThrow({
            where: { id: existingPayment.id },
          });
          if (
            payment.termsVersion !== booking.termsVersion ||
            !payment.amount.equals(booking.proposedTotalAmount) ||
            payment.currency.trim() !== "KES"
          ) {
            throw new PaymentError(
              409,
              "PAYMENT_TERMS_CHANGED",
              "The stored payment terms no longer match this booking.",
            );
          }
          if (payment.status === "SUCCEEDED" || payment.status === "REQUIRES_REVIEW") {
            return { paymentId: payment.id, createdAttemptId: null, replayed: true };
          }
          const latestAttempt = await transaction.paymentAttempt.findFirst({
            where: { paymentId: payment.id },
            orderBy: { attemptNumber: "desc" },
          });
          if (payment.status === "PENDING" && latestAttempt?.status === "PENDING") {
            return { paymentId: payment.id, createdAttemptId: null, replayed: true };
          }
          if (payment.status !== "FAILED" && payment.status !== "TIMED_OUT") {
            throw new PaymentError(409, "PAYMENT_STATE_CHANGED", "This payment cannot be retried.");
          }
          if (!latestAttempt || !["FAILED", "TIMED_OUT"].includes(latestAttempt.status)) {
            throw new PaymentError(
              409,
              "PAYMENT_STATE_CHANGED",
              "The last attempt is not retryable.",
            );
          }
          if (payment.currentAttemptNumber >= MAX_PAYMENT_ATTEMPTS) {
            throw new PaymentError(
              429,
              "PAYMENT_RETRY_LIMIT",
              "The maximum number of payment attempts has been reached.",
            );
          }
          const nextAttemptNumber = payment.currentAttemptNumber + 1;
          const priorPaymentStatus = payment.status;
          await transaction.payment.update({
            where: { id: payment.id },
            data: { status: "PENDING", currentAttemptNumber: nextAttemptNumber },
          });
          const attempt = await transaction.paymentAttempt.create({
            data: {
              id: candidateAttemptId,
              paymentId: payment.id,
              attemptNumber: nextAttemptNumber,
              idempotencyKey,
              providerCorrelationId: candidateCorrelationId,
              providerAttemptId: candidateProviderAttemptId,
              amount: payment.amount,
              currency: payment.currency,
              termsVersion: payment.termsVersion,
            },
          });
          await transaction.paymentEvent.create({
            data: eventData({
              paymentId: payment.id,
              attemptId: attempt.id,
              actorUserId: touristUserId,
              actorType: "TOURIST",
              eventType: "RETRY_INITIATED",
              paymentStatusFrom: priorPaymentStatus,
              paymentStatusTo: "PENDING",
              bookingStatusFrom: booking.status,
              bookingStatusTo: booking.status,
              termsVersion: booking.termsVersion,
            }),
          });
          return { paymentId: payment.id, createdAttemptId: attempt.id, replayed: false };
        }

        const newPayment = await transaction.payment.create({
          data: {
            id: candidatePaymentId,
            bookingId,
            provider: "LOCAL_MOCK",
            status: "PENDING",
            amount: booking.proposedTotalAmount,
            currency: "KES",
            termsVersion: booking.termsVersion,
            currentAttemptNumber: 1,
          },
        });
        const attempt = await transaction.paymentAttempt.create({
          data: {
            id: candidateAttemptId,
            paymentId: newPayment.id,
            attemptNumber: 1,
            idempotencyKey,
            providerCorrelationId: candidateCorrelationId,
            providerAttemptId: candidateProviderAttemptId,
            status: "PENDING",
            amount: newPayment.amount,
            currency: newPayment.currency,
            termsVersion: booking.termsVersion,
          },
        });
        await transaction.paymentEvent.create({
          data: eventData({
            paymentId: newPayment.id,
            attemptId: attempt.id,
            actorUserId: touristUserId,
            actorType: "TOURIST",
            eventType: "INITIATED",
            paymentStatusFrom: null,
            paymentStatusTo: "PENDING",
            bookingStatusFrom: booking.status,
            bookingStatusTo: booking.status,
            termsVersion: booking.termsVersion,
          }),
        });
        return { paymentId: newPayment.id, createdAttemptId: attempt.id, replayed: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );

    if ("failure" in result && result.failure === "ineligible") {
      throw new PaymentError(
        409,
        "BOOKING_BLOCKED",
        "Current guide or service eligibility changed.",
      );
    }
    if (!result.paymentId) throw new PaymentError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    if (result.createdAttemptId) {
      const attempt = await prisma.paymentAttempt.findUniqueOrThrow({
        where: { id: result.createdAttemptId },
      });
      try {
        await provider.initiate({
          paymentId: result.paymentId,
          correlationId: attempt.providerCorrelationId,
          providerAttemptId: attempt.providerAttemptId,
        });
      } catch {
        await markInitiationFailure(result.paymentId, attempt.id, bookingId);
      }
    }
    return {
      payment: await loadPaymentView(result.paymentId, touristUserId),
      replayed: result.replayed,
    };
  } catch (error) {
    mapKnownError(error);
  }
}

async function lockPaymentRows(transaction: Transaction, bookingId: string, paymentId: string) {
  await transaction.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${bookingId}::uuid FOR UPDATE`;
  await transaction.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${paymentId}::uuid FOR UPDATE`;
}

async function appendStaleOutcome(
  transaction: Transaction,
  input: {
    paymentId: string;
    attemptId: string;
    eventId: string;
    paymentStatus: PaymentStatus;
    bookingStatus: BookingStatus;
    termsVersion: number;
  },
) {
  await transaction.paymentEvent.create({
    data: eventData({
      paymentId: input.paymentId,
      attemptId: input.attemptId,
      actorUserId: null,
      actorType: "SYSTEM",
      eventType: "STALE_OUTCOME_IGNORED",
      providerEventId: input.eventId,
      paymentStatusFrom: input.paymentStatus,
      paymentStatusTo: input.paymentStatus,
      bookingStatusFrom: input.bookingStatus,
      bookingStatusTo: input.bookingStatus,
      termsVersion: input.termsVersion,
    }),
  });
}

async function applyVerifiedOutcome(outcome: unknown, provider: PaymentProviderAdapter) {
  if (
    !isVerifiedLocalMockOutcome(outcome) ||
    outcome.provider !== provider.name ||
    !outcome.simulated
  ) {
    throw new PaymentError(
      400,
      "UNVERIFIED_PROVIDER_OUTCOME",
      "The provider outcome could not be verified.",
    );
  }
  if (
    !referencePattern.test(outcome.eventId) ||
    (outcome.transactionReference !== null && !referencePattern.test(outcome.transactionReference))
  ) {
    throw new PaymentError(400, "INVALID_PROVIDER_OUTCOME", "The provider outcome was invalid.");
  }
  const attemptIdentity = await prisma.paymentAttempt.findUnique({
    where: { providerCorrelationId: outcome.correlationId },
    select: { id: true, paymentId: true, payment: { select: { bookingId: true } } },
  });
  if (!attemptIdentity) return;

  await prisma.$transaction(
    async (transaction) => {
      await lockPaymentRows(
        transaction,
        attemptIdentity.payment.bookingId,
        attemptIdentity.paymentId,
      );
      await transaction.$queryRaw`SELECT "id" FROM "payment_attempts" WHERE "id" = ${attemptIdentity.id}::uuid FOR UPDATE`;
      const duplicate = await transaction.paymentEvent.findUnique({
        where: { providerEventId: outcome.eventId },
        select: { id: true },
      });
      if (duplicate) return;

      const [payment, attempt, booking] = await Promise.all([
        transaction.payment.findUniqueOrThrow({ where: { id: attemptIdentity.paymentId } }),
        transaction.paymentAttempt.findUniqueOrThrow({ where: { id: attemptIdentity.id } }),
        transaction.booking.findUniqueOrThrow({ where: { id: attemptIdentity.payment.bookingId } }),
      ]);
      const now = outcome.receivedAt;
      const makeReview = async (
        eventType: PaymentEventType,
        bookingTo: BookingStatus = booking.status,
      ) => {
        if (attempt.status === "PENDING") {
          await transaction.paymentAttempt.update({
            where: { id: attempt.id },
            data: {
              status: "REQUIRES_REVIEW",
              outcomeReceivedAt: now,
              completedAt: now,
              providerTransactionReference: outcome.transactionReference,
            },
          });
        } else if (
          outcome.status === "SUCCEEDED" &&
          attempt.status !== "SUCCEEDED" &&
          attempt.status !== "REQUIRES_REVIEW"
        ) {
          await transaction.paymentAttempt.update({
            where: { id: attempt.id },
            data: {
              status: "REQUIRES_REVIEW",
              outcomeReceivedAt: now,
              completedAt: now,
              providerTransactionReference: outcome.transactionReference,
            },
          });
        }
        const paymentStatusTo =
          payment.status === "SUCCEEDED" ? "REQUIRES_REVIEW" : "REQUIRES_REVIEW";
        if (payment.status !== "REQUIRES_REVIEW") {
          await transaction.payment.update({
            where: { id: payment.id },
            data: { status: paymentStatusTo },
          });
        }
        await transaction.paymentEvent.create({
          data: eventData({
            paymentId: payment.id,
            attemptId: attempt.id,
            actorUserId: null,
            actorType: "SYSTEM",
            eventType,
            providerEventId: outcome.eventId,
            paymentStatusFrom: payment.status,
            paymentStatusTo,
            bookingStatusFrom: booking.status,
            bookingStatusTo: bookingTo,
            termsVersion: attempt.termsVersion,
          }),
        });
      };

      if (outcome.status !== "SUCCEEDED") {
        if (
          attempt.status !== "PENDING" ||
          payment.status !== "PENDING" ||
          attempt.attemptNumber !== payment.currentAttemptNumber
        ) {
          await appendStaleOutcome(transaction, {
            paymentId: payment.id,
            attemptId: attempt.id,
            eventId: outcome.eventId,
            paymentStatus: payment.status,
            bookingStatus: booking.status,
            termsVersion: attempt.termsVersion,
          });
          return;
        }
        const status = outcome.status === "FAILED" ? "FAILED" : "TIMED_OUT";
        const now = outcome.receivedAt;
        await transaction.paymentAttempt.update({
          where: { id: attempt.id },
          data: { status, outcomeReceivedAt: now, completedAt: now },
        });
        await transaction.payment.update({ where: { id: payment.id }, data: { status } });
        await transaction.paymentEvent.create({
          data: eventData({
            paymentId: payment.id,
            attemptId: attempt.id,
            actorUserId: null,
            actorType: "SYSTEM",
            eventType: status === "FAILED" ? "PROVIDER_FAILED" : "PROVIDER_TIMED_OUT",
            providerEventId: outcome.eventId,
            paymentStatusFrom: "PENDING",
            paymentStatusTo: status,
            bookingStatusFrom: booking.status,
            bookingStatusTo: booking.status,
            termsVersion: attempt.termsVersion,
          }),
        });
        return;
      }

      if (payment.status === "SUCCEEDED" && attempt.status === "SUCCEEDED") {
        await appendStaleOutcome(transaction, {
          paymentId: payment.id,
          attemptId: attempt.id,
          eventId: outcome.eventId,
          paymentStatus: payment.status,
          bookingStatus: booking.status,
          termsVersion: attempt.termsVersion,
        });
        return;
      }

      if (
        attempt.status !== "PENDING" ||
        attempt.attemptNumber !== payment.currentAttemptNumber ||
        payment.status !== "PENDING" ||
        booking.status !== "AWAITING_PAYMENT" ||
        booking.termsVersion !== payment.termsVersion ||
        booking.termsVersion !== attempt.termsVersion ||
        booking.touristApprovedTermsVersion !== booking.termsVersion ||
        !booking.touristAcceptedAt ||
        !booking.proposedTotalAmount ||
        !booking.proposedTotalAmount.equals(payment.amount) ||
        !payment.amount.equals(attempt.amount) ||
        outcome.transactionReference === null
      ) {
        await makeReview("LATE_SUCCESS_REQUIRES_REVIEW");
        return;
      }

      await lockBookingEligibilityRows(
        transaction,
        booking.guideUserId,
        booking.serviceId,
        booking.touristUserId,
      );
      const service = await loadEligibleService(transaction, booking.serviceId);
      if (!(await isBookingCurrentlyEligible(transaction, booking, service))) {
        await blockIneligibleBooking(transaction, booking);
        await makeReview("ELIGIBILITY_LOST_REQUIRES_REVIEW", "BLOCKED");
        return;
      }

      // This is the same transaction-scoped guide lock used for free booking confirmations.
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${booking.guideUserId}, 0)) IS NULL AS "locked"`;
      if (
        !booking.proposedStartAt ||
        booking.proposedDurationMinutes === null ||
        (await hasScheduleConflict(
          transaction,
          booking.guideUserId,
          booking.proposedStartAt,
          booking.proposedDurationMinutes,
        ))
      ) {
        await makeReview("SCHEDULE_CONFLICT_REQUIRES_REVIEW");
        return;
      }

      const updated = await transaction.booking.updateMany({
        where: {
          id: booking.id,
          touristUserId: booking.touristUserId,
          status: "AWAITING_PAYMENT",
          termsVersion: payment.termsVersion,
          touristApprovedTermsVersion: payment.termsVersion,
        },
        data: {
          status: "CONFIRMED",
          confirmedAt: now,
          paymentConfirmedAt: now,
          updatedAt: now,
        },
      });
      if (updated.count !== 1) {
        await makeReview("LATE_SUCCESS_REQUIRES_REVIEW");
        return;
      }
      await transaction.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          status: "SUCCEEDED",
          outcomeReceivedAt: now,
          completedAt: now,
          providerTransactionReference: outcome.transactionReference,
        },
      });
      await transaction.payment.update({
        where: { id: payment.id },
        data: { status: "SUCCEEDED" },
      });
      await transaction.paymentEvent.create({
        data: eventData({
          paymentId: payment.id,
          attemptId: attempt.id,
          actorUserId: null,
          actorType: "SYSTEM",
          eventType: "PROVIDER_SUCCEEDED",
          providerEventId: outcome.eventId,
          paymentStatusFrom: "PENDING",
          paymentStatusTo: "SUCCEEDED",
          bookingStatusFrom: "AWAITING_PAYMENT",
          bookingStatusTo: "CONFIRMED",
          termsVersion: payment.termsVersion,
        }),
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}

async function pollPaymentProvider(paymentId: string, provider: PaymentProviderAdapter) {
  const record = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      booking: { select: { id: true } },
      attempts: {
        // Retain visibility into timed-out/failed attempts so a late provider success is
        // captured for review rather than being silently missed after a retry.
        orderBy: { attemptNumber: "desc" },
        select: { providerCorrelationId: true, initiatedAt: true },
      },
    },
  });
  if (!record) return;
  for (const attempt of record.attempts) {
    const outcome = await provider.checkStatus({
      correlationId: attempt.providerCorrelationId,
      expiresAt: new Date(attempt.initiatedAt.getTime() + PAYMENT_ATTEMPT_TTL_MS),
    });
    if (outcome) await applyVerifiedOutcome(outcome, provider);
  }
}

export async function getTouristPayment(
  touristUserId: string,
  paymentId: string,
  provider: PaymentProviderAdapter = localMockPaymentProvider,
) {
  const record = await loadPaymentRecord(paymentId, touristUserId);
  // Poll terminal attempts too: a late success is retained for review, never silently discarded.
  await pollPaymentProvider(record.id, provider);
  return loadPaymentView(record.id, touristUserId);
}

export async function getTouristBookingPayment(
  touristUserId: string,
  bookingId: string,
  provider: PaymentProviderAdapter = localMockPaymentProvider,
) {
  const record = await prisma.payment.findFirst({
    where: { bookingId, booking: { is: { touristUserId } } },
    select: { id: true },
  });
  if (!record) throw new PaymentError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
  return getTouristPayment(touristUserId, record.id, provider);
}
