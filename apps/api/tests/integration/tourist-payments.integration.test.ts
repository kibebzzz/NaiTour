import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { authRequestHeaders, createTestAccessToken } from "./auth-test-utils.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";
import { queueLocalMockOutcome } from "../../src/payments/provider.ts";

const generatedUserIds: string[] = [];
const generatedServiceIds: string[] = [];
const generatedAttractionIds: string[] = [];
const generatedCategoryIds: string[] = [];
const generatedBookingIds: string[] = [];
const generatedPaymentIds: string[] = [];
const password = "Synthetic-payment-test-2026";
const configuredDatabase = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown");
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Payment integration tests require local naitour_test.");
}

function uniqueEmail(role: string) {
  return `payment-${role}-${randomUUID()}@example.test`;
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function register(role: "TOURIST" | "GUIDE") {
  const response = await request(app)
    .post("/api/v1/auth/register")
    .set(authRequestHeaders)
    .send({
      email: uniqueEmail(role.toLowerCase()),
      password,
      displayName: `Synthetic ${role}`,
      role,
    });
  expect(response.status).toBe(201);
  generatedUserIds.push(response.body.user.id as string);
  return response.body as { user: { id: string }; accessToken: string };
}

async function adminToken() {
  const user = await prisma.user.create({
    data: { email: uniqueEmail("admin"), passwordHash: "synthetic-test-only", role: "ADMIN" },
    select: { id: true },
  });
  generatedUserIds.push(user.id);
  return createTestAccessToken(user.id, "ADMIN");
}

async function verifyGuide(guideUserId: string) {
  await prisma.guideProfile.update({
    where: { userId: guideUserId },
    data: { verificationStatus: "VERIFIED", verifiedAt: new Date() },
  });
}

async function publishedService(guideUserId: string) {
  const verifiedAt = (
    await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guideUserId } })
  ).verifiedAt;
  const service = await prisma.guideService.create({
    data: {
      guideUserId,
      title: `Synthetic paid service ${randomUUID().slice(0, 8)}`,
      description: "Synthetic only; no real payment is processed.",
      serviceArea: "Nairobi CBD",
      durationMinutes: 90,
      price: "800.00",
      currency: "KES",
      languages: ["English"],
      status: "PUBLISHED",
      revision: 1,
      submittedRevision: 1,
      submittedAt: new Date(),
      publishedAt: new Date(),
      approvedGuideVerifiedAt: verifiedAt,
    },
  });
  generatedServiceIds.push(service.id);
  return service;
}

async function createBooking(touristToken: string, serviceId: string, startsAt = startAt()) {
  const response = await request(app)
    .post("/api/v1/tourist/bookings")
    .set(bearer(touristToken))
    .send({
      serviceId,
      idempotencyKey: randomUUID(),
      requestedStartAt: startsAt,
      participantCount: 2,
    });
  expect(response.status).toBe(201);
  generatedBookingIds.push(response.body.booking.id as string);
  return response.body.booking.id as string;
}

function startAt(hours = 8) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

async function propose(
  guideToken: string,
  bookingId: string,
  startsAt: string,
  totalAmount: string,
) {
  const response = await request(app)
    .post(`/api/v1/guide/bookings/${bookingId}/propose`)
    .set(bearer(guideToken))
    .send({ startAt: startsAt, durationMinutes: 90, totalAmount, participantCount: 2 });
  expect(response.status).toBe(200);
  return response.body.booking as { status: string; proposedTerms: { termsVersion: number } };
}

async function accept(touristToken: string, bookingId: string, termsVersion = 1) {
  return request(app)
    .post(`/api/v1/tourist/bookings/${bookingId}/accept-proposal`)
    .set(bearer(touristToken))
    .send({ termsVersion });
}

async function acceptedPaidBooking(
  touristToken: string,
  guideToken: string,
  serviceId: string,
  startsAt = startAt(),
  totalAmount = "1250.35",
) {
  const bookingId = await createBooking(touristToken, serviceId, startsAt);
  await propose(guideToken, bookingId, startsAt, totalAmount);
  const response = await accept(touristToken, bookingId);
  expect(response.status).toBe(200);
  expect(response.body.booking.status).toBe("AWAITING_PAYMENT");
  return bookingId;
}

async function initiate(touristToken: string, bookingId: string, idempotencyKey = randomUUID()) {
  return request(app)
    .post(`/api/v1/tourist/bookings/${bookingId}/payment`)
    .set(bearer(touristToken))
    .send({ idempotencyKey });
}

async function latestAttempt(paymentId: string) {
  return prisma.paymentAttempt.findFirstOrThrow({
    where: { paymentId },
    orderBy: { attemptNumber: "desc" },
  });
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated payment test database.");
  }
});

afterEach(async () => {
  if (generatedPaymentIds.length) {
    await prisma.paymentEvent.deleteMany({
      where: { paymentId: { in: [...generatedPaymentIds] } },
    });
    await prisma.paymentAttempt.deleteMany({
      where: { paymentId: { in: [...generatedPaymentIds] } },
    });
    await prisma.payment.deleteMany({ where: { id: { in: [...generatedPaymentIds] } } });
    generatedPaymentIds.length = 0;
  }
  if (generatedBookingIds.length) {
    await prisma.bookingEvent.deleteMany({
      where: { bookingId: { in: [...generatedBookingIds] } },
    });
    await prisma.booking.deleteMany({ where: { id: { in: [...generatedBookingIds] } } });
    generatedBookingIds.length = 0;
  }
  if (generatedServiceIds.length) {
    await prisma.guideServiceReviewHistory.deleteMany({
      where: { serviceId: { in: [...generatedServiceIds] } },
    });
    await prisma.guideService.deleteMany({ where: { id: { in: [...generatedServiceIds] } } });
    generatedServiceIds.length = 0;
  }
  if (generatedAttractionIds.length) {
    await prisma.attraction.deleteMany({ where: { id: { in: [...generatedAttractionIds] } } });
    generatedAttractionIds.length = 0;
  }
  if (generatedCategoryIds.length) {
    await prisma.category.deleteMany({ where: { id: { in: [...generatedCategoryIds] } } });
    generatedCategoryIds.length = 0;
  }
  if (generatedUserIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: [...generatedUserIds] } } });
    generatedUserIds.length = 0;
  }
});

afterAll(async () => prisma.$disconnect());

describe("tourist payment foundation API", () => {
  it("requires accepted paid terms, isolates ownership, retries idempotently, and confirms only a verified mock success", async () => {
    const tourist = await register("TOURIST");
    const otherTourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await verifyGuide(guide.user.id);
    const service = await publishedService(guide.user.id);
    const bookingId = await createBooking(tourist.accessToken, service.id);

    expect((await initiate(tourist.accessToken, bookingId)).status).toBe(409);
    expect(await prisma.payment.count()).toBe(0);
    expect(
      (await request(app).post(`/api/v1/tourist/bookings/${bookingId}/payment`).send({})).status,
    ).toBe(401);
    expect((await initiate(guide.accessToken, bookingId)).status).toBe(403);
    const admin = await adminToken();
    expect((await initiate(admin, bookingId)).status).toBe(403);

    const time = startAt(9);
    await propose(guide.accessToken, bookingId, time, "1250.35");
    expect((await accept(tourist.accessToken, bookingId)).body.booking.status).toBe(
      "AWAITING_PAYMENT",
    );
    const idempotencyKey = randomUUID();
    const created = await initiate(tourist.accessToken, bookingId, idempotencyKey);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      replayed: false,
      payment: {
        status: "PENDING",
        amount: "1250.35",
        currency: "KES",
        termsVersion: 1,
        mode: "SIMULATED",
      },
    });
    const paymentId = created.body.payment.id as string;
    generatedPaymentIds.push(paymentId);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe(
      "AWAITING_PAYMENT",
    );
    expect(JSON.stringify(created.body)).not.toMatch(
      /providerCorrelationId|providerAttemptId|idempotencyKey|transactionReference|password/i,
    );

    const replay = await initiate(tourist.accessToken, bookingId, idempotencyKey);
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.payment.id).toBe(paymentId);
    expect(
      (
        await request(app)
          .get(`/api/v1/tourist/payments/${paymentId}`)
          .set(bearer(otherTourist.accessToken))
      ).status,
    ).toBe(404);

    const failedAttempt = await latestAttempt(paymentId);
    queueLocalMockOutcome(failedAttempt.providerCorrelationId, { status: "FAILED" });
    const failed = await request(app)
      .get(`/api/v1/tourist/payments/${paymentId}`)
      .set(bearer(tourist.accessToken));
    expect(failed.status).toBe(200);
    expect(failed.body.payment.status).toBe("FAILED");
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe(
      "AWAITING_PAYMENT",
    );

    const retried = await initiate(tourist.accessToken, bookingId);
    expect(retried.status).toBe(201);
    expect(retried.body.payment).toMatchObject({ status: "PENDING", currentAttemptNumber: 2 });
    const currentAttempt = await latestAttempt(paymentId);
    queueLocalMockOutcome(currentAttempt.providerCorrelationId, { status: "SUCCEEDED" });
    const succeeded = await request(app)
      .get(`/api/v1/tourist/payments/${paymentId}`)
      .set(bearer(tourist.accessToken));
    expect(succeeded.body.payment).toMatchObject({
      status: "SUCCEEDED",
      attempts: expect.arrayContaining([expect.objectContaining({ status: "SUCCEEDED" })]),
    });
    const confirmedBooking = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(confirmedBooking.status).toBe("CONFIRMED");
    expect(confirmedBooking.paymentConfirmedAt).toBeInstanceOf(Date);
  }, 30_000);

  it("does not create payment attempts for free bookings and applies generic 404 ownership checks", async () => {
    const tourist = await register("TOURIST");
    const stranger = await register("TOURIST");
    const guide = await register("GUIDE");
    await verifyGuide(guide.user.id);
    const service = await publishedService(guide.user.id);
    const bookingId = await createBooking(tourist.accessToken, service.id);
    const time = startAt(10);
    await propose(guide.accessToken, bookingId, time, "0.00");
    const free = await accept(tourist.accessToken, bookingId);
    expect(free.body.booking.status).toBe("CONFIRMED");
    expect((await initiate(tourist.accessToken, bookingId)).status).toBe(409);
    expect(await prisma.payment.count({ where: { bookingId } })).toBe(0);
    expect(
      (
        await request(app)
          .get(`/api/v1/tourist/bookings/${bookingId}/payment`)
          .set(bearer(stranger.accessToken))
      ).status,
    ).toBe(404);
  });

  it("preserves late success for review, ignores duplicate provider event IDs, and never confirms stale terms", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await verifyGuide(guide.user.id);
    const service = await publishedService(guide.user.id);
    const bookingId = await acceptedPaidBooking(tourist.accessToken, guide.accessToken, service.id);
    const created = await initiate(tourist.accessToken, bookingId);
    const paymentId = created.body.payment.id as string;
    generatedPaymentIds.push(paymentId);
    const firstAttempt = await latestAttempt(paymentId);
    queueLocalMockOutcome(firstAttempt.providerCorrelationId, { status: "TIMED_OUT" });
    const timedOut = await request(app)
      .get(`/api/v1/tourist/payments/${paymentId}`)
      .set(bearer(tourist.accessToken));
    expect(timedOut.body.payment.status).toBe("TIMED_OUT");
    await initiate(tourist.accessToken, bookingId);
    const secondAttempt = await latestAttempt(paymentId);
    const lateEventId = randomUUID();
    queueLocalMockOutcome(firstAttempt.providerCorrelationId, {
      status: "SUCCEEDED",
      eventId: lateEventId,
    });
    const late = await request(app)
      .get(`/api/v1/tourist/payments/${paymentId}`)
      .set(bearer(tourist.accessToken));
    expect(late.body.payment.status).toBe("REQUIRES_REVIEW");
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe(
      "AWAITING_PAYMENT",
    );
    expect(
      (await prisma.paymentAttempt.findUniqueOrThrow({ where: { id: firstAttempt.id } })).status,
    ).toBe("REQUIRES_REVIEW");
    expect(secondAttempt.status).toBe("PENDING");

    queueLocalMockOutcome(secondAttempt.providerCorrelationId, {
      status: "SUCCEEDED",
      eventId: lateEventId,
    });
    const duplicate = await request(app)
      .get(`/api/v1/tourist/payments/${paymentId}`)
      .set(bearer(tourist.accessToken));
    expect(duplicate.body.payment.status).toBe("REQUIRES_REVIEW");
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe(
      "AWAITING_PAYMENT",
    );
  }, 30_000);

  it("records a successful provider outcome for review instead of confirming when eligibility is lost", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await verifyGuide(guide.user.id);
    const service = await publishedService(guide.user.id);
    const bookingId = await acceptedPaidBooking(tourist.accessToken, guide.accessToken, service.id);
    const created = await initiate(tourist.accessToken, bookingId);
    const paymentId = created.body.payment.id as string;
    generatedPaymentIds.push(paymentId);
    const attempt = await latestAttempt(paymentId);
    await prisma.guideProfile.update({
      where: { userId: guide.user.id },
      data: { verificationStatus: "SUSPENDED", verifiedAt: null },
    });
    queueLocalMockOutcome(attempt.providerCorrelationId, { status: "SUCCEEDED" });
    const status = await request(app)
      .get(`/api/v1/tourist/payments/${paymentId}`)
      .set(bearer(tourist.accessToken));
    expect(status.body.payment.status).toBe("REQUIRES_REVIEW");
    const blocked = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(blocked.status).toBe("BLOCKED");
    expect(blocked.confirmedAt).toBeNull();
  });

  it("holds a simulated success for review when the guide schedule conflicts at confirmation", async () => {
    const firstTourist = await register("TOURIST");
    const secondTourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await verifyGuide(guide.user.id);
    const service = await publishedService(guide.user.id);
    const slot = startAt(12);

    const freeBooking = await createBooking(firstTourist.accessToken, service.id, slot);
    await propose(guide.accessToken, freeBooking, slot, "0.00");
    expect((await accept(firstTourist.accessToken, freeBooking)).body.booking.status).toBe(
      "CONFIRMED",
    );

    const paidBooking = await acceptedPaidBooking(
      secondTourist.accessToken,
      guide.accessToken,
      service.id,
      slot,
    );
    const created = await initiate(secondTourist.accessToken, paidBooking);
    const paymentId = created.body.payment.id as string;
    generatedPaymentIds.push(paymentId);
    const attempt = await latestAttempt(paymentId);
    queueLocalMockOutcome(attempt.providerCorrelationId, { status: "SUCCEEDED" });
    const status = await request(app)
      .get(`/api/v1/tourist/payments/${paymentId}`)
      .set(bearer(secondTourist.accessToken));
    expect(status.body.payment.status).toBe("REQUIRES_REVIEW");
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: paidBooking } })).status).toBe(
      "AWAITING_PAYMENT",
    );
  });
});
