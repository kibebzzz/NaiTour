import { Prisma } from "../generated/prisma/client.ts";
import type { BookingStatus } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import {
  loadEligibleService,
  type EligibleService,
  type GuideRequestTransaction,
} from "./request-service.ts";
import { acceptedTermsOutcome } from "./booking-lifecycle.ts";
import type {
  BookingListQuery,
  GuideBookingProposalInput,
  TouristBookingAcceptInput,
  TouristBookingCreateInput,
} from "./booking-schemas.ts";

const GUIDE_RESPONSE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOURIST_PROPOSAL_TTL_MS = 48 * 60 * 60 * 1000;
const actionableStatuses: BookingStatus[] = [
  "PENDING_GUIDE",
  "AWAITING_TOURIST_CONFIRMATION",
  "AWAITING_PAYMENT",
  "CONFIRMED",
  "BLOCKED",
];
const eligibilityStatuses: BookingStatus[] = [
  "PENDING_GUIDE",
  "AWAITING_TOURIST_CONFIRMATION",
  "AWAITING_PAYMENT",
  "CONFIRMED",
];

export class BookingError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const bookingInclude = {
  tourist: { select: { touristProfile: { select: { displayName: true } } } },
  guide: { select: { guideProfile: { select: { displayName: true } } } },
  events: {
    orderBy: { createdAt: "asc" as const },
    select: {
      eventType: true,
      actorType: true,
      fromStatus: true,
      toStatus: true,
      termsVersion: true,
      createdAt: true,
    },
  },
} satisfies Prisma.BookingInclude;

type BookingRecord = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;
type BookingTransaction = Prisma.TransactionClient;

function statusError(message = "This booking can no longer be changed.") {
  return new BookingError(409, "BOOKING_STATE_CHANGED", message);
}

function mapKnownError(error: unknown): never {
  if (error instanceof BookingError) throw error;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      throw new BookingError(409, "DUPLICATE_BOOKING", "A matching booking already exists.");
    }
    if (error.code === "P2034") {
      throw new BookingError(
        409,
        "BOOKING_CHANGED",
        "The booking changed. Reload it and try again.",
      );
    }
  }
  throw error;
}

function sameCreation(
  existing: {
    serviceId: string;
    sourceRequestId: string | null;
    requestedStartAt: Date;
    requestedParticipantCount: number;
  },
  input: TouristBookingCreateInput,
) {
  return (
    existing.serviceId === input.serviceId &&
    existing.sourceRequestId === (input.sourceRequestId ?? null) &&
    existing.requestedStartAt.getTime() === new Date(input.requestedStartAt).getTime() &&
    existing.requestedParticipantCount === input.participantCount
  );
}

export async function lockBookingEligibilityRows(
  transaction: GuideRequestTransaction,
  guideUserId: string,
  serviceId: string,
  touristUserId?: string,
) {
  if (touristUserId) {
    await transaction.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${touristUserId}::uuid FOR SHARE`;
  }
  await transaction.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${guideUserId}::uuid FOR SHARE`;
  await transaction.$queryRaw`SELECT "user_id" FROM "guide_profiles" WHERE "user_id" = ${guideUserId}::uuid FOR SHARE`;
  const services = await transaction.$queryRaw<Array<{ attraction_id: string | null }>>`
    SELECT "attraction_id" FROM "guide_services"
    WHERE "id" = ${serviceId}::uuid AND "guide_user_id" = ${guideUserId}::uuid
    FOR SHARE
  `;
  const attractionId = services[0]?.attraction_id;
  if (attractionId) {
    const attractions = await transaction.$queryRaw<Array<{ category_id: string }>>`
      SELECT "category_id" FROM "attractions" WHERE "id" = ${attractionId}::uuid FOR SHARE
    `;
    const categoryId = attractions[0]?.category_id;
    if (categoryId) {
      await transaction.$queryRaw`SELECT "id" FROM "categories" WHERE "id" = ${categoryId}::uuid FOR SHARE`;
    }
  }
}

function eventData(input: {
  bookingId: string;
  actorUserId: string | null;
  actorType: "TOURIST" | "GUIDE" | "SYSTEM";
  eventType:
    | "CREATED"
    | "GUIDE_PROPOSED"
    | "GUIDE_DECLINED"
    | "TOURIST_ACCEPTED_FREE"
    | "TOURIST_ACCEPTED_PAID"
    | "TOURIST_CANCELLED"
    | "ELIGIBILITY_LOST"
    | "EXPIRED";
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  termsVersion: number;
}) {
  return {
    bookingId: input.bookingId,
    actorUserId: input.actorUserId,
    actorType: input.actorType,
    eventType: input.eventType,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    termsVersion: input.termsVersion,
  };
}

async function expireBooking(
  transaction: BookingTransaction,
  booking: {
    id: string;
    status: BookingStatus;
    termsVersion: number;
    expiresAt: Date | null;
  },
) {
  if (
    !booking.expiresAt ||
    booking.expiresAt.getTime() > Date.now() ||
    (booking.status !== "PENDING_GUIDE" && booking.status !== "AWAITING_TOURIST_CONFIRMATION")
  )
    return false;
  const changed = await transaction.booking.updateMany({
    where: { id: booking.id, status: booking.status, termsVersion: booking.termsVersion },
    data: { status: "EXPIRED", updatedAt: new Date() },
  });
  if (changed.count !== 1) return false;
  await transaction.bookingEvent.create({
    data: eventData({
      bookingId: booking.id,
      actorUserId: null,
      actorType: "SYSTEM",
      eventType: "EXPIRED",
      fromStatus: booking.status,
      toStatus: "EXPIRED",
      termsVersion: booking.termsVersion,
    }),
  });
  return true;
}

export async function isBookingCurrentlyEligible(
  transaction: BookingTransaction,
  record: {
    id: string;
    touristUserId: string;
    guideUserId: string;
    serviceId: string;
    serviceRevisionSnapshot: number;
  },
  service?: EligibleService | null,
) {
  const eligibleService = service ?? (await loadEligibleService(transaction, record.serviceId));
  if (
    !eligibleService?.public_eligible ||
    eligibleService.guide_user_id !== record.guideUserId ||
    eligibleService.revision !== record.serviceRevisionSnapshot
  )
    return false;
  const tourist = await transaction.user.findFirst({
    where: { id: record.touristUserId, role: "TOURIST", isActive: true },
    select: { id: true },
  });
  return tourist !== null;
}

export async function blockIneligibleBooking(
  transaction: BookingTransaction,
  record: {
    id: string;
    status: BookingStatus;
    termsVersion: number;
  },
) {
  if (!eligibilityStatuses.includes(record.status)) return false;
  const changed = await transaction.booking.updateMany({
    where: { id: record.id, status: record.status, termsVersion: record.termsVersion },
    data: { status: "BLOCKED", blockedAt: new Date(), updatedAt: new Date() },
  });
  if (changed.count !== 1) return false;
  await transaction.bookingEvent.create({
    data: eventData({
      bookingId: record.id,
      actorUserId: null,
      actorType: "SYSTEM",
      eventType: "ELIGIBILITY_LOST",
      fromStatus: record.status,
      toStatus: "BLOCKED",
      termsVersion: record.termsVersion,
    }),
  });
  return true;
}

async function reconcileBooking(
  bookingId: string,
  participant: { userId: string; role: "TOURIST" | "GUIDE" },
) {
  await prisma.$transaction(
    async (transaction) => {
      const where =
        participant.role === "TOURIST"
          ? { id: bookingId, touristUserId: participant.userId }
          : { id: bookingId, guideUserId: participant.userId };
      const record = await transaction.booking.findFirst({
        where,
        select: {
          id: true,
          status: true,
          termsVersion: true,
          expiresAt: true,
          touristUserId: true,
          guideUserId: true,
          serviceId: true,
          serviceRevisionSnapshot: true,
        },
      });
      if (!record) return;
      if (await expireBooking(transaction, record)) return;
      if (!eligibilityStatuses.includes(record.status)) return;
      await lockBookingEligibilityRows(
        transaction,
        record.guideUserId,
        record.serviceId,
        record.touristUserId,
      );
      const service = await loadEligibleService(transaction, record.serviceId);
      if (!(await isBookingCurrentlyEligible(transaction, record, service))) {
        await blockIneligibleBooking(transaction, record);
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}

function toBookingView(record: BookingRecord, viewer: "TOURIST" | "GUIDE") {
  const service = {
    id: record.serviceId,
    title: record.serviceTitleSnapshot,
    revision: record.serviceRevisionSnapshot,
    serviceArea: record.serviceAreaSnapshot,
    listedPrice: record.servicePriceSnapshot?.toFixed(2) ?? null,
    currency: record.serviceCurrencySnapshot.trim(),
  };
  const proposedTerms =
    record.proposedAt &&
    record.proposedStartAt &&
    record.proposedDurationMinutes !== null &&
    record.proposedTotalAmount !== null &&
    record.proposedParticipantCount !== null
      ? {
          startAt: record.proposedStartAt.toISOString(),
          durationMinutes: record.proposedDurationMinutes,
          totalAmount: record.proposedTotalAmount.toFixed(2),
          participantCount: record.proposedParticipantCount,
          currency: "KES",
          termsVersion: record.termsVersion,
          expiresAt: record.expiresAt?.toISOString() ?? null,
          accepted: record.touristApprovedTermsVersion === record.termsVersion,
        }
      : null;
  return {
    id: record.id,
    status: record.status,
    requestedStartAt: record.requestedStartAt.toISOString(),
    requestedParticipantCount: record.requestedParticipantCount,
    service,
    ...(viewer === "TOURIST"
      ? { guide: { displayName: record.guide.guideProfile?.displayName ?? "Guide" } }
      : { tourist: { displayName: record.tourist.touristProfile?.displayName ?? "Tourist" } }),
    proposedTerms,
    confirmedAt: record.confirmedAt?.toISOString() ?? null,
    declinedAt: record.declinedAt?.toISOString() ?? null,
    cancelledAt: record.cancelledAt?.toISOString() ?? null,
    blockedAt: record.blockedAt?.toISOString() ?? null,
    notice:
      record.status === "BLOCKED"
        ? "This booking is paused because current account or service eligibility changed. Contact support before making new arrangements."
        : record.status === "AWAITING_PAYMENT"
          ? "The guide's terms were accepted, but this booking is not confirmed. Payment is not available in this release."
          : null,
    events: record.events.map((event) => ({
      type: event.eventType,
      actor: event.actorType,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      termsVersion: event.termsVersion,
      createdAt: event.createdAt.toISOString(),
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

async function loadParticipantBooking(
  userId: string,
  role: "TOURIST" | "GUIDE",
  bookingId: string,
) {
  const where =
    role === "TOURIST"
      ? { id: bookingId, touristUserId: userId }
      : { id: bookingId, guideUserId: userId };
  const existing = await prisma.booking.findFirst({ where, select: { id: true } });
  if (!existing) throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
  await reconcileBooking(bookingId, { userId, role });
  const record = await prisma.booking.findFirst({ where, include: bookingInclude });
  if (!record) throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
  return toBookingView(record, role);
}

export const getTouristBooking = (userId: string, bookingId: string) =>
  loadParticipantBooking(userId, "TOURIST", bookingId);
export const getGuideBooking = (userId: string, bookingId: string) =>
  loadParticipantBooking(userId, "GUIDE", bookingId);

async function listParticipantBookings(
  userId: string,
  role: "TOURIST" | "GUIDE",
  filters: BookingListQuery,
) {
  const owner = role === "TOURIST" ? { touristUserId: userId } : { guideUserId: userId };
  const where: Prisma.BookingWhereInput = {
    ...owner,
    ...(filters.status ? { status: filters.status } : {}),
  };
  const ids = await prisma.booking.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (filters.page - 1) * filters.pageSize,
    take: filters.pageSize,
    select: { id: true },
  });
  for (const booking of ids) await reconcileBooking(booking.id, { userId, role });
  const skip = (filters.page - 1) * filters.pageSize;
  const [records, totalItems] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: bookingInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: filters.pageSize,
    }),
    prisma.booking.count({ where }),
  ]);
  return {
    bookings: records.map((record) => toBookingView(record, role)),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.pageSize),
    },
  };
}

export const listTouristBookings = (userId: string, filters: BookingListQuery) =>
  listParticipantBookings(userId, "TOURIST", filters);
export const listGuideBookings = (userId: string, filters: BookingListQuery) =>
  listParticipantBookings(userId, "GUIDE", filters);

export async function createTouristBooking(
  touristUserId: string,
  input: TouristBookingCreateInput,
) {
  try {
    const result = await prisma.$transaction(
      async (transaction) => {
        const existing = await transaction.booking.findUnique({
          where: {
            touristUserId_idempotencyKey: { touristUserId, idempotencyKey: input.idempotencyKey },
          },
          select: {
            id: true,
            serviceId: true,
            sourceRequestId: true,
            requestedStartAt: true,
            requestedParticipantCount: true,
          },
        });
        if (existing) {
          if (!sameCreation(existing, input))
            throw new BookingError(
              409,
              "IDEMPOTENCY_KEY_REUSED",
              "This idempotency key was already used for a different booking request.",
            );
          return { id: existing.id, replayed: true };
        }
        const tourist = await transaction.user.findFirst({
          where: { id: touristUserId, role: "TOURIST", isActive: true },
          select: { id: true },
        });
        if (!tourist)
          throw new BookingError(
            403,
            "TOURIST_ACCOUNT_REQUIRED",
            "An active tourist account is required.",
          );
        const initial = await loadEligibleService(transaction, input.serviceId);
        if (!initial?.public_eligible)
          throw new BookingError(
            404,
            "SERVICE_NOT_AVAILABLE",
            "This guide service is not available for bookings.",
          );
        await lockBookingEligibilityRows(
          transaction,
          initial.guide_user_id,
          input.serviceId,
          touristUserId,
        );
        const service = await loadEligibleService(transaction, input.serviceId);
        if (!service?.public_eligible)
          throw new BookingError(
            404,
            "SERVICE_NOT_AVAILABLE",
            "This guide service is not available for bookings.",
          );
        if (input.sourceRequestId) {
          const source = await transaction.touristGuideRequest.findFirst({
            where: {
              id: input.sourceRequestId,
              touristUserId,
              guideUserId: service.guide_user_id,
              serviceId: service.id,
              status: "ACCEPTED",
            },
            select: { id: true },
          });
          if (!source)
            throw new BookingError(
              404,
              "ACCEPTED_REQUEST_NOT_FOUND",
              "The accepted request was not found for this service.",
            );
        }
        const requestedStartAt = new Date(input.requestedStartAt);
        const expiresAt = new Date(Date.now() + GUIDE_RESPONSE_TTL_MS);
        const booking = await transaction.booking.create({
          data: {
            touristUserId,
            guideUserId: service.guide_user_id,
            serviceId: service.id,
            sourceRequestId: input.sourceRequestId ?? null,
            idempotencyKey: input.idempotencyKey,
            serviceRevisionSnapshot: service.revision,
            serviceTitleSnapshot: service.title,
            serviceAreaSnapshot: service.service_area,
            servicePriceSnapshot: service.price,
            serviceCurrencySnapshot: service.currency.trim(),
            requestedStartAt,
            requestedParticipantCount: input.participantCount,
            status: "PENDING_GUIDE",
            expiresAt,
          },
          select: { id: true },
        });
        await transaction.bookingEvent.create({
          data: eventData({
            bookingId: booking.id,
            actorUserId: touristUserId,
            actorType: "TOURIST",
            eventType: "CREATED",
            fromStatus: null,
            toStatus: "PENDING_GUIDE",
            termsVersion: 0,
          }),
        });
        return { id: booking.id, replayed: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return {
      booking: await getTouristBooking(touristUserId, result.id),
      replayed: result.replayed,
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2034"].includes(error.code)
    ) {
      const existing = await prisma.booking.findUnique({
        where: {
          touristUserId_idempotencyKey: { touristUserId, idempotencyKey: input.idempotencyKey },
        },
        select: {
          id: true,
          serviceId: true,
          sourceRequestId: true,
          requestedStartAt: true,
          requestedParticipantCount: true,
        },
      });
      if (existing && sameCreation(existing, input)) {
        return { booking: await getTouristBooking(touristUserId, existing.id), replayed: true };
      }
    }
    mapKnownError(error);
  }
}

async function transitionExpiryIfNeeded(
  transaction: BookingTransaction,
  record: {
    id: string;
    status: BookingStatus;
    termsVersion: number;
    expiresAt: Date | null;
  },
) {
  if (await expireBooking(transaction, record)) return true;
  return false;
}

export async function proposeGuideBooking(
  guideUserId: string,
  bookingId: string,
  input: GuideBookingProposalInput,
) {
  try {
    const outcome = await prisma.$transaction(
      async (transaction) => {
        const record = await transaction.booking.findFirst({
          where: { id: bookingId, guideUserId },
          select: {
            id: true,
            touristUserId: true,
            guideUserId: true,
            serviceId: true,
            serviceRevisionSnapshot: true,
            status: true,
            termsVersion: true,
            expiresAt: true,
          },
        });
        if (!record) throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
        if (await transitionExpiryIfNeeded(transaction, record))
          return { failure: "expired" as const };
        if (record.status !== "PENDING_GUIDE" && record.status !== "AWAITING_TOURIST_CONFIRMATION")
          throw statusError();
        await lockBookingEligibilityRows(
          transaction,
          guideUserId,
          record.serviceId,
          record.touristUserId,
        );
        const service = await loadEligibleService(transaction, record.serviceId);
        if (!(await isBookingCurrentlyEligible(transaction, record, service))) {
          await blockIneligibleBooking(transaction, record);
          return { failure: "ineligible" as const };
        }
        const now = new Date();
        const nextVersion = record.termsVersion + 1;
        const nextStatus = "AWAITING_TOURIST_CONFIRMATION" as const;
        const changed = await transaction.booking.updateMany({
          where: {
            id: bookingId,
            guideUserId,
            status: record.status,
            termsVersion: record.termsVersion,
          },
          data: {
            status: nextStatus,
            termsVersion: nextVersion,
            proposedStartAt: new Date(input.startAt),
            proposedDurationMinutes: input.durationMinutes,
            proposedTotalAmount: new Prisma.Decimal(input.totalAmount),
            proposedParticipantCount: input.participantCount,
            touristApprovedTermsVersion: null,
            proposedAt: now,
            touristAcceptedAt: null,
            confirmedAt: null,
            expiresAt: new Date(now.getTime() + TOURIST_PROPOSAL_TTL_MS),
            updatedAt: now,
          },
        });
        if (changed.count !== 1)
          throw statusError("Another update changed this booking. Reload it and try again.");
        await transaction.bookingEvent.create({
          data: eventData({
            bookingId,
            actorUserId: guideUserId,
            actorType: "GUIDE",
            eventType: "GUIDE_PROPOSED",
            fromStatus: record.status,
            toStatus: nextStatus,
            termsVersion: nextVersion,
          }),
        });
        return { failure: null, termsVersion: nextVersion };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    if (outcome.failure === "expired")
      throw new BookingError(409, "BOOKING_EXPIRED", "This booking request has expired.");
    if (outcome.failure === "ineligible")
      throw statusError(
        "This booking is paused because current account or service eligibility changed.",
      );
    return getGuideBooking(guideUserId, bookingId);
  } catch (error) {
    mapKnownError(error);
  }
}

export async function declineGuideBooking(guideUserId: string, bookingId: string) {
  try {
    const outcome = await prisma.$transaction(
      async (transaction) => {
        const record = await transaction.booking.findFirst({
          where: { id: bookingId, guideUserId },
          select: { id: true, status: true, termsVersion: true, expiresAt: true },
        });
        if (!record) throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
        if (await transitionExpiryIfNeeded(transaction, record)) return { expired: true };
        if (record.status !== "PENDING_GUIDE")
          throw statusError("Only a booking awaiting the guide's response can be declined.");
        const now = new Date();
        const changed = await transaction.booking.updateMany({
          where: {
            id: bookingId,
            guideUserId,
            status: "PENDING_GUIDE",
            termsVersion: record.termsVersion,
          },
          data: { status: "DECLINED", declinedAt: now, updatedAt: now },
        });
        if (changed.count !== 1) throw statusError();
        await transaction.bookingEvent.create({
          data: eventData({
            bookingId,
            actorUserId: guideUserId,
            actorType: "GUIDE",
            eventType: "GUIDE_DECLINED",
            fromStatus: "PENDING_GUIDE",
            toStatus: "DECLINED",
            termsVersion: record.termsVersion,
          }),
        });
        return { expired: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    if (outcome.expired)
      throw new BookingError(409, "BOOKING_EXPIRED", "This booking request has expired.");
    return getGuideBooking(guideUserId, bookingId);
  } catch (error) {
    mapKnownError(error);
  }
}

export async function hasScheduleConflict(
  transaction: BookingTransaction,
  guideUserId: string,
  startAt: Date,
  durationMinutes: number,
) {
  const conflicts = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "bookings"
    WHERE "guide_user_id" = ${guideUserId}::uuid
      AND "status" IN ('CONFIRMED', 'BLOCKED')
      AND "confirmed_at" IS NOT NULL
      AND "proposed_start_at" < ${startAt}::timestamptz + (${durationMinutes} * INTERVAL '1 minute')
      AND "proposed_start_at" + ("proposed_duration_minutes" * INTERVAL '1 minute') > ${startAt}::timestamptz
    LIMIT 1
  `;
  return conflicts.length > 0;
}

export async function acceptGuideProposal(
  touristUserId: string,
  bookingId: string,
  input: TouristBookingAcceptInput,
) {
  try {
    const outcome = await prisma.$transaction(
      async (transaction) => {
        const record = await transaction.booking.findFirst({
          where: { id: bookingId, touristUserId },
          select: {
            id: true,
            touristUserId: true,
            guideUserId: true,
            serviceId: true,
            serviceRevisionSnapshot: true,
            status: true,
            termsVersion: true,
            expiresAt: true,
            proposedStartAt: true,
            proposedDurationMinutes: true,
            proposedTotalAmount: true,
            proposedParticipantCount: true,
          },
        });
        if (!record) throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
        if (await transitionExpiryIfNeeded(transaction, record))
          return { failure: "expired" as const };
        if (
          record.status !== "AWAITING_TOURIST_CONFIRMATION" ||
          record.termsVersion !== input.termsVersion
        )
          throw statusError(
            "These proposed terms have changed. Reload and review the current version.",
          );
        await lockBookingEligibilityRows(
          transaction,
          record.guideUserId,
          record.serviceId,
          touristUserId,
        );
        const service = await loadEligibleService(transaction, record.serviceId);
        if (!(await isBookingCurrentlyEligible(transaction, record, service))) {
          await blockIneligibleBooking(transaction, record);
          return { failure: "ineligible" as const };
        }
        if (
          !record.proposedStartAt ||
          record.proposedDurationMinutes === null ||
          !record.proposedTotalAmount ||
          record.proposedParticipantCount === null
        ) {
          throw new BookingError(409, "PROPOSAL_INCOMPLETE", "The guide's proposal is incomplete.");
        }
        const outcome = acceptedTermsOutcome(record.proposedTotalAmount.toFixed(2));
        const free = outcome.status === "CONFIRMED";
        if (free) {
          // A transaction-scoped advisory lock serializes all confirmations per guide.
          // READ COMMITTED is intentional here so the conflict query after a lock wait
          // sees the preceding confirmation's committed row.
          await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${record.guideUserId}, 0)) IS NULL AS "locked"`;
          if (
            await hasScheduleConflict(
              transaction,
              record.guideUserId,
              record.proposedStartAt,
              record.proposedDurationMinutes,
            )
          ) {
            throw new BookingError(
              409,
              "GUIDE_SCHEDULE_CONFLICT",
              "The proposed time conflicts with another confirmed booking. Ask the guide to propose another time.",
            );
          }
        }
        const now = new Date();
        const nextStatus = outcome.status;
        const changed = await transaction.booking.updateMany({
          where: {
            id: bookingId,
            touristUserId,
            status: "AWAITING_TOURIST_CONFIRMATION",
            termsVersion: input.termsVersion,
          },
          data: {
            status: nextStatus,
            touristApprovedTermsVersion: input.termsVersion,
            touristAcceptedAt: now,
            confirmedAt: free ? now : null,
            expiresAt: null,
            updatedAt: now,
          },
        });
        if (changed.count !== 1)
          throw statusError("Another update changed this booking. Reload it and try again.");
        await transaction.bookingEvent.create({
          data: eventData({
            bookingId,
            actorUserId: touristUserId,
            actorType: "TOURIST",
            eventType: outcome.eventType,
            fromStatus: "AWAITING_TOURIST_CONFIRMATION",
            toStatus: nextStatus,
            termsVersion: input.termsVersion,
          }),
        });
        return { failure: null as null | "expired" | "ineligible", nextStatus };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    if (outcome.failure === "expired")
      throw new BookingError(409, "BOOKING_EXPIRED", "This booking proposal has expired.");
    if (outcome.failure === "ineligible")
      throw statusError(
        "This booking is paused because current account or service eligibility changed.",
      );
    return getTouristBooking(touristUserId, bookingId);
  } catch (error) {
    mapKnownError(error);
  }
}

export async function cancelTouristBooking(touristUserId: string, bookingId: string) {
  try {
    const outcome = await prisma.$transaction(
      async (transaction) => {
        const record = await transaction.booking.findFirst({
          where: { id: bookingId, touristUserId },
          select: { id: true, status: true, termsVersion: true, expiresAt: true },
        });
        if (!record) throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
        if (await transitionExpiryIfNeeded(transaction, record)) return { expired: true };
        if (!actionableStatuses.includes(record.status) || record.status === "EXPIRED")
          throw statusError("This booking can no longer be cancelled.");
        const now = new Date();
        const changed = await transaction.booking.updateMany({
          where: {
            id: bookingId,
            touristUserId,
            status: record.status,
            termsVersion: record.termsVersion,
          },
          data: {
            status: "CANCELLED",
            cancelledAt: now,
            cancellationReason: "TOURIST_CANCELLED",
            updatedAt: now,
          },
        });
        if (changed.count !== 1) throw statusError();
        await transaction.bookingEvent.create({
          data: eventData({
            bookingId,
            actorUserId: touristUserId,
            actorType: "TOURIST",
            eventType: "TOURIST_CANCELLED",
            fromStatus: record.status,
            toStatus: "CANCELLED",
            termsVersion: record.termsVersion,
          }),
        });
        return { expired: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    if (outcome.expired)
      throw new BookingError(409, "BOOKING_EXPIRED", "This booking has expired.");
    return getTouristBooking(touristUserId, bookingId);
  } catch (error) {
    mapKnownError(error);
  }
}
