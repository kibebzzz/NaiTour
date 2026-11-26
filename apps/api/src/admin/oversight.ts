import type { BookingStatus, PaymentStatus, Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";

export type AdminPageInput = { page: number; pageSize: number; q?: string };

function pageMeta(page: number, pageSize: number, totalItems: number) {
  return { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function listAdminBookings(input: AdminPageInput & { status?: BookingStatus }) {
  const where: Prisma.BookingWhereInput = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.q
      ? {
          OR: [
            ...(isUuid(input.q) ? [{ id: { equals: input.q } }] : []),
            { serviceTitleSnapshot: { contains: input.q, mode: "insensitive" } },
            { service: { is: { title: { contains: input.q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
  const [totalItems, rows] = await Promise.all([
    prisma.booking.count({ where }),
    prisma.booking.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        id: true,
        touristUserId: true,
        guideUserId: true,
        serviceId: true,
        status: true,
        serviceTitleSnapshot: true,
        servicePriceSnapshot: true,
        serviceCurrencySnapshot: true,
        requestedStartAt: true,
        requestedParticipantCount: true,
        proposedTotalAmount: true,
        createdAt: true,
        updatedAt: true,
        confirmedAt: true,
        payment: { select: { id: true, status: true, amount: true, currency: true } },
        service: { select: { id: true, title: true, status: true } },
      },
    }),
  ]);
  return {
    items: rows.map((row) => ({
      id: row.id,
      touristUserId: row.touristUserId,
      guideUserId: row.guideUserId,
      serviceId: row.serviceId,
      status: row.status,
      service: {
        id: row.service.id,
        title: row.serviceTitleSnapshot,
        currentStatus: row.service.status,
      },
      requestedStartAt: row.requestedStartAt.toISOString(),
      participantCount: row.requestedParticipantCount,
      snapshotPrice: row.servicePriceSnapshot?.toFixed(2) ?? null,
      snapshotCurrency: row.serviceCurrencySnapshot,
      agreedTotal: row.proposedTotalAmount?.toFixed(2) ?? null,
      payment: row.payment ? { id: row.payment.id, status: row.payment.status } : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
    })),
    pagination: pageMeta(input.page, input.pageSize, totalItems),
  };
}

export async function getAdminBooking(bookingId: string) {
  const row = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      touristUserId: true,
      guideUserId: true,
      serviceId: true,
      status: true,
      serviceTitleSnapshot: true,
      servicePriceSnapshot: true,
      serviceCurrencySnapshot: true,
      requestedStartAt: true,
      requestedParticipantCount: true,
      proposedStartAt: true,
      proposedDurationMinutes: true,
      proposedTotalAmount: true,
      proposedParticipantCount: true,
      termsVersion: true,
      createdAt: true,
      updatedAt: true,
      confirmedAt: true,
      paymentConfirmedAt: true,
      service: { select: { id: true, title: true, status: true } },
      events: {
        orderBy: { createdAt: "asc" },
        take: 100,
        select: {
          eventType: true,
          actorType: true,
          fromStatus: true,
          toStatus: true,
          termsVersion: true,
          createdAt: true,
        },
      },
      payment: {
        select: {
          id: true,
          status: true,
          amount: true,
          currency: true,
          provider: true,
          termsVersion: true,
          attempts: {
            orderBy: { attemptNumber: "asc" },
            take: 10,
            select: {
              attemptNumber: true,
              status: true,
              amount: true,
              currency: true,
              initiatedAt: true,
              completedAt: true,
            },
          },
          events: {
            orderBy: { createdAt: "asc" },
            take: 100,
            select: {
              eventType: true,
              actorType: true,
              paymentStatusFrom: true,
              paymentStatusTo: true,
              bookingStatusFrom: true,
              bookingStatusTo: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    touristUserId: row.touristUserId,
    guideUserId: row.guideUserId,
    serviceId: row.serviceId,
    status: row.status,
    service: {
      id: row.service.id,
      title: row.serviceTitleSnapshot,
      currentStatus: row.service.status,
    },
    request: {
      startAt: row.requestedStartAt.toISOString(),
      participantCount: row.requestedParticipantCount,
    },
    proposal: row.proposedStartAt
      ? {
          startAt: row.proposedStartAt.toISOString(),
          durationMinutes: row.proposedDurationMinutes,
          participantCount: row.proposedParticipantCount,
          total: row.proposedTotalAmount?.toFixed(2) ?? null,
          termsVersion: row.termsVersion,
        }
      : null,
    snapshot: {
      price: row.servicePriceSnapshot?.toFixed(2) ?? null,
      currency: row.serviceCurrencySnapshot,
    },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    paymentConfirmedAt: row.paymentConfirmedAt?.toISOString() ?? null,
    events: row.events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
    payment: row.payment
      ? {
          id: row.payment.id,
          status: row.payment.status,
          amount: row.payment.amount.toFixed(2),
          currency: row.payment.currency,
          provider: row.payment.provider,
          termsVersion: row.payment.termsVersion,
          attempts: row.payment.attempts.map((attempt) => ({
            ...attempt,
            amount: attempt.amount.toFixed(2),
            initiatedAt: attempt.initiatedAt.toISOString(),
            completedAt: attempt.completedAt?.toISOString() ?? null,
          })),
          events: row.payment.events.map((event) => ({
            ...event,
            createdAt: event.createdAt.toISOString(),
          })),
        }
      : null,
  };
}

export async function listAdminPayments(input: AdminPageInput & { status?: PaymentStatus }) {
  if (input.q && !isUuid(input.q)) {
    return { items: [], pagination: pageMeta(input.page, input.pageSize, 0) };
  }
  const where: Prisma.PaymentWhereInput = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.q ? { OR: [{ id: { equals: input.q } }, { bookingId: { equals: input.q } }] } : {}),
  };
  const [totalItems, rows] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        id: true,
        bookingId: true,
        status: true,
        provider: true,
        amount: true,
        currency: true,
        termsVersion: true,
        currentAttemptNumber: true,
        createdAt: true,
        updatedAt: true,
        booking: {
          select: { id: true, status: true, serviceTitleSnapshot: true, serviceId: true },
        },
      },
    }),
  ]);
  return {
    items: rows.map((row) => ({
      id: row.id,
      booking: {
        id: row.booking.id,
        status: row.booking.status,
        serviceId: row.booking.serviceId,
        serviceTitle: row.booking.serviceTitleSnapshot,
      },
      status: row.status,
      provider: row.provider,
      amount: row.amount.toFixed(2),
      currency: row.currency,
      termsVersion: row.termsVersion,
      currentAttemptNumber: row.currentAttemptNumber,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    pagination: pageMeta(input.page, input.pageSize, totalItems),
  };
}

export async function getAdminPayment(paymentId: string) {
  const row = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: {
      id: true,
      bookingId: true,
      status: true,
      provider: true,
      amount: true,
      currency: true,
      termsVersion: true,
      currentAttemptNumber: true,
      createdAt: true,
      updatedAt: true,
      booking: { select: { id: true, status: true, serviceId: true, serviceTitleSnapshot: true } },
      attempts: {
        orderBy: { attemptNumber: "asc" },
        take: 10,
        select: {
          attemptNumber: true,
          status: true,
          amount: true,
          currency: true,
          initiatedAt: true,
          completedAt: true,
        },
      },
      events: {
        orderBy: { createdAt: "asc" },
        take: 100,
        select: {
          eventType: true,
          actorType: true,
          paymentStatusFrom: true,
          paymentStatusTo: true,
          bookingStatusFrom: true,
          bookingStatusTo: true,
          termsVersion: true,
          createdAt: true,
        },
      },
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    booking: {
      id: row.booking.id,
      status: row.booking.status,
      serviceId: row.booking.serviceId,
      serviceTitle: row.booking.serviceTitleSnapshot,
    },
    status: row.status,
    provider: row.provider,
    amount: row.amount.toFixed(2),
    currency: row.currency,
    termsVersion: row.termsVersion,
    currentAttemptNumber: row.currentAttemptNumber,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    attempts: row.attempts.map((attempt) => ({
      ...attempt,
      amount: attempt.amount.toFixed(2),
      initiatedAt: attempt.initiatedAt.toISOString(),
      completedAt: attempt.completedAt?.toISOString() ?? null,
    })),
    events: row.events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
  };
}

export function isBookingStatus(value: string): value is BookingStatus {
  return [
    "PENDING_GUIDE",
    "AWAITING_TOURIST_CONFIRMATION",
    "AWAITING_PAYMENT",
    "CONFIRMED",
    "DECLINED",
    "CANCELLED",
    "EXPIRED",
    "BLOCKED",
  ].includes(value);
}

export function isPaymentStatus(value: string): value is PaymentStatus {
  return ["PENDING", "SUCCEEDED", "FAILED", "TIMED_OUT", "REQUIRES_REVIEW"].includes(value);
}
