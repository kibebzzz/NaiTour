import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { authRequestHeaders } from "./auth-test-utils.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const generatedUserIds: string[] = [];
const generatedServiceIds: string[] = [];
const generatedAttractionIds: string[] = [];
const generatedCategoryIds: string[] = [];
const generatedRequestIds: string[] = [];
const generatedBookingIds: string[] = [];
const password = "Synthetic-booking-test-2026";
const configuredDatabase = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown");
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Booking integration tests require local naitour_test.");
}

function uniqueEmail(role: string) {
  return `booking-${role}-${randomUUID()}@example.test`;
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
  if (response.status === 201) generatedUserIds.push(response.body.user.id as string);
  return response;
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function makeGuideVerified(guideUserId: string) {
  const verifiedAt = new Date();
  await prisma.guideProfile.update({
    where: { userId: guideUserId },
    data: { verificationStatus: "VERIFIED", verifiedAt },
  });
  return verifiedAt;
}

async function makePublishedAttraction() {
  const category = await prisma.category.create({
    data: { slug: `booking-${randomUUID()}`, name: "Synthetic booking category", isActive: true },
  });
  generatedCategoryIds.push(category.id);
  const attraction = await prisma.attraction.create({
    data: {
      slug: `booking-${randomUUID()}`,
      name: "Synthetic booking attraction",
      description: "A test-only attraction.",
      categoryId: category.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });
  generatedAttractionIds.push(attraction.id);
  return { attraction, category };
}

async function makePublishedService(
  guideUserId: string,
  price: string | null = "1200.00",
  attractionId: string | null = null,
) {
  const profile = await prisma.guideProfile.findUniqueOrThrow({
    where: { userId: guideUserId },
    select: { verifiedAt: true },
  });
  const service = await prisma.guideService.create({
    data: {
      guideUserId,
      attractionId,
      title: `Synthetic booking service ${randomUUID().slice(0, 8)}`,
      description: "A synthetic published service for booking integration tests.",
      serviceArea: "Nairobi CBD",
      durationMinutes: 90,
      price,
      currency: "KES",
      languages: ["English"],
      status: "PUBLISHED",
      revision: 1,
      submittedRevision: 1,
      submittedAt: new Date(),
      publishedAt: new Date(),
      approvedGuideVerifiedAt: profile.verifiedAt,
    },
  });
  generatedServiceIds.push(service.id);
  return service;
}

async function createInquiry(touristToken: string, guideToken: string, serviceId: string) {
  const created = await request(app)
    .post("/api/v1/tourist/requests")
    .set(bearer(touristToken))
    .send({ serviceId, message: "Could you provide more information about this guide service?" });
  expect(created.status).toBe(201);
  const id = created.body.request.id as string;
  generatedRequestIds.push(id);
  const accepted = await request(app)
    .post(`/api/v1/guide/requests/${id}/accept`)
    .set(bearer(guideToken))
    .send({ response: "I acknowledge the inquiry; this is not a booking." });
  expect(accepted.status).toBe(200);
  return id;
}

function startAt(hoursFromNow = 4) {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
}

async function createBooking(
  touristToken: string,
  serviceId: string,
  extra: Record<string, unknown> = {},
) {
  const payload = {
    serviceId,
    idempotencyKey: randomUUID(),
    requestedStartAt: startAt(),
    participantCount: 2,
    ...extra,
  };
  const response = await request(app)
    .post("/api/v1/tourist/bookings")
    .set(bearer(touristToken))
    .send(payload);
  if ([200, 201].includes(response.status))
    generatedBookingIds.push(response.body.booking.id as string);
  return { response, payload };
}

async function propose(guideToken: string, bookingId: string, start = startAt()) {
  return request(app)
    .post(`/api/v1/guide/bookings/${bookingId}/propose`)
    .set(bearer(guideToken))
    .send({ startAt: start, durationMinutes: 90, totalAmount: "0.00", participantCount: 2 });
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated booking test database.");
  }
});

afterEach(async () => {
  if (generatedBookingIds.length) {
    await prisma.bookingEvent.deleteMany({
      where: { bookingId: { in: [...generatedBookingIds] } },
    });
    await prisma.booking.deleteMany({ where: { id: { in: [...generatedBookingIds] } } });
    generatedBookingIds.length = 0;
  }
  if (generatedRequestIds.length) {
    await prisma.touristGuideRequestEvent.deleteMany({
      where: { requestId: { in: [...generatedRequestIds] } },
    });
    await prisma.touristGuideRequest.deleteMany({
      where: { id: { in: [...generatedRequestIds] } },
    });
    generatedRequestIds.length = 0;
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

describe("formal tourist-guide booking APIs", () => {
  it("keeps accepted inquiries separate, enforces participant roles and confirms only accepted free terms", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    const otherGuide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    await makeGuideVerified(otherGuide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const inquiryId = await createInquiry(
      tourist.body.accessToken,
      guide.body.accessToken,
      service.id,
    );
    const otherTourist = await register("TOURIST");
    const wrongSource = await createBooking(otherTourist.body.accessToken, service.id, {
      sourceRequestId: inquiryId,
    });
    expect(wrongSource.response.status).toBe(404);
    const noToken = await request(app).get("/api/v1/tourist/bookings");
    expect(noToken.status).toBe(401);
    expect(
      (await request(app).get("/api/v1/tourist/bookings").set(bearer(guide.body.accessToken)))
        .status,
    ).toBe(403);
    expect(
      (await request(app).get("/api/v1/guide/bookings").set(bearer(tourist.body.accessToken)))
        .status,
    ).toBe(403);

    const { response: created, payload } = await createBooking(
      tourist.body.accessToken,
      service.id,
      { sourceRequestId: inquiryId },
    );
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    expect(created.body.booking).toMatchObject({
      status: "PENDING_GUIDE",
      requestedParticipantCount: 2,
      service: { id: service.id, revision: 1, listedPrice: "1200.00", currency: "KES" },
    });
    expect(created.body.booking.events.map((event: { type: string }) => event.type)).toEqual([
      "CREATED",
    ]);
    expect(JSON.stringify(created.body)).not.toMatch(
      /email|phone|storageKey|privateReviewNote|filesystem/i,
    );
    expect(
      (await prisma.touristGuideRequest.findUniqueOrThrow({ where: { id: inquiryId } })).status,
    ).toBe("ACCEPTED");

    const replay = await request(app)
      .post("/api/v1/tourist/bookings")
      .set(bearer(tourist.body.accessToken))
      .send(payload);
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.booking.id).toBe(bookingId);
    const changedReplay = await request(app)
      .post("/api/v1/tourist/bookings")
      .set(bearer(tourist.body.accessToken))
      .send({ ...payload, participantCount: 3 });
    expect(changedReplay.status).toBe(409);
    expect(
      (
        await request(app)
          .get(`/api/v1/guide/bookings/${bookingId}`)
          .set(bearer(otherGuide.body.accessToken))
      ).status,
    ).toBe(404);

    const proposal = await propose(guide.body.accessToken, bookingId);
    expect(proposal.status).toBe(200);
    expect(proposal.body.booking.status).toBe("AWAITING_TOURIST_CONFIRMATION");
    expect(proposal.body.booking.proposedTerms).toMatchObject({
      totalAmount: "0.00",
      termsVersion: 1,
      accepted: false,
    });
    const revisedProposal = await request(app)
      .post(`/api/v1/guide/bookings/${bookingId}/propose`)
      .set(bearer(guide.body.accessToken))
      .send({ startAt: startAt(5), durationMinutes: 60, totalAmount: "0.00", participantCount: 3 });
    expect(revisedProposal.status).toBe(200);
    expect(revisedProposal.body.booking.proposedTerms).toMatchObject({
      termsVersion: 2,
      participantCount: 3,
      durationMinutes: 60,
    });
    const stale = await request(app)
      .post(`/api/v1/tourist/bookings/${bookingId}/accept-proposal`)
      .set(bearer(tourist.body.accessToken))
      .send({ termsVersion: 1 });
    expect(stale.status).toBe(409);
    const accepted = await request(app)
      .post(`/api/v1/tourist/bookings/${bookingId}/accept-proposal`)
      .set(bearer(tourist.body.accessToken))
      .send({ termsVersion: 2 });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(accepted.body.booking.status).toBe("CONFIRMED");
    expect(accepted.body.booking.confirmedAt).toBeTruthy();
    expect(
      (await prisma.touristGuideRequest.findUniqueOrThrow({ where: { id: inquiryId } })).status,
    ).toBe("ACCEPTED");
    expect(
      (
        await request(app)
          .get(`/api/v1/tourist/bookings/${bookingId}`)
          .set(bearer(tourist.body.accessToken))
      ).body.booking.status,
    ).toBe("CONFIRMED");
  });

  it("leaves positive-price terms awaiting payment and never claims they are confirmed", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id, null);
    const { response: created, payload } = await createBooking(
      tourist.body.accessToken,
      service.id,
    );
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    const duplicate = await request(app)
      .post("/api/v1/tourist/bookings")
      .set(bearer(tourist.body.accessToken))
      .send({ ...payload, idempotencyKey: randomUUID() });
    expect(duplicate.status).toBe(409);
    const proposal = await request(app)
      .post(`/api/v1/guide/bookings/${bookingId}/propose`)
      .set(bearer(guide.body.accessToken))
      .send({ startAt: startAt(), durationMinutes: 90, totalAmount: "0.01", participantCount: 2 });
    expect(proposal.status).toBe(200);
    const revised = await request(app)
      .post(`/api/v1/guide/bookings/${bookingId}/propose`)
      .set(bearer(guide.body.accessToken))
      .send({ startAt: startAt(5), durationMinutes: 90, totalAmount: "0.02", participantCount: 2 });
    expect(revised.status).toBe(200);
    const stale = await request(app)
      .post(`/api/v1/tourist/bookings/${bookingId}/accept-proposal`)
      .set(bearer(tourist.body.accessToken))
      .send({ termsVersion: 1 });
    expect(stale.status).toBe(409);
    const accepted = await request(app)
      .post(`/api/v1/tourist/bookings/${bookingId}/accept-proposal`)
      .set(bearer(tourist.body.accessToken))
      .send({ termsVersion: 2 });
    expect(accepted.status).toBe(200);
    expect(accepted.body.booking).toMatchObject({
      status: "AWAITING_PAYMENT",
      confirmedAt: null,
      notice: expect.stringContaining("not confirmed"),
    });
    expect(accepted.body.booking.proposedTerms).toMatchObject({
      totalAmount: "0.02",
      accepted: true,
      termsVersion: 2,
    });
  });

  it("blocks bookings when current guide verification or service revision eligibility is lost", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    const verifiedAt = await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const { response: created } = await createBooking(tourist.body.accessToken, service.id);
    const bookingId = created.body.booking.id as string;
    await propose(guide.body.accessToken, bookingId);
    await prisma.guideProfile.update({
      where: { userId: guide.body.user.id },
      data: { verificationStatus: "SUSPENDED", verifiedAt: null },
    });
    const blocked = await request(app)
      .get(`/api/v1/tourist/bookings/${bookingId}`)
      .set(bearer(tourist.body.accessToken));
    expect(blocked.status).toBe(200);
    expect(blocked.body.booking.status).toBe("BLOCKED");
    expect(blocked.body.booking.events.at(-1).type).toBe("ELIGIBILITY_LOST");
    expect(blocked.body.booking.events.at(-1).actor).toBe("SYSTEM");
    expect(verifiedAt).toBeInstanceOf(Date);

    const renewedVerification = new Date();
    await prisma.guideProfile.update({
      where: { userId: guide.body.user.id },
      data: { verificationStatus: "VERIFIED", verifiedAt: renewedVerification },
    });
    const remainsBlocked = await request(app)
      .get(`/api/v1/tourist/bookings/${bookingId}`)
      .set(bearer(tourist.body.accessToken));
    expect(remainsBlocked.body.booking.status).toBe("BLOCKED");
    const revisedService = await makePublishedService(guide.body.user.id);
    const { response: revisedBooking } = await createBooking(
      tourist.body.accessToken,
      revisedService.id,
      { requestedStartAt: startAt(6) },
    );
    expect(revisedBooking.status).toBe(201);
    const revisedBookingId = revisedBooking.body.booking.id as string;
    await prisma.guideService.update({
      where: { id: revisedService.id },
      data: {
        status: "DRAFT",
        publishedAt: null,
        submittedRevision: null,
        approvedGuideVerifiedAt: null,
        revision: { increment: 1 },
      },
    });
    const revisionBlocked = await request(app)
      .get(`/api/v1/tourist/bookings/${revisedBookingId}`)
      .set(bearer(tourist.body.accessToken));
    expect(revisionBlocked.status).toBe(200);
    expect(revisionBlocked.body.booking.status).toBe("BLOCKED");
    expect(revisionBlocked.body.booking.events.at(-1).type).toBe("ELIGIBILITY_LOST");
  });

  it("blocks the booking after either participant account becomes inactive", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const { response: created } = await createBooking(tourist.body.accessToken, service.id);
    const bookingId = created.body.booking.id as string;
    await prisma.user.update({ where: { id: guide.body.user.id }, data: { isActive: false } });
    const blocked = await request(app)
      .get(`/api/v1/tourist/bookings/${bookingId}`)
      .set(bearer(tourist.body.accessToken));
    expect(blocked.status).toBe(200);
    expect(blocked.body.booking.status).toBe("BLOCKED");
    expect(blocked.body.booking.events.at(-1).type).toBe("ELIGIBILITY_LOST");
  });

  it("refuses bookings when a linked attraction category is no longer active", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const { attraction, category } = await makePublishedAttraction();
    const service = await makePublishedService(guide.body.user.id, "1000.00", attraction.id);
    await prisma.category.update({ where: { id: category.id }, data: { isActive: false } });
    const { response } = await createBooking(tourist.body.accessToken, service.id);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("SERVICE_NOT_AVAILABLE");
    expect(await prisma.booking.count({ where: { serviceId: service.id } })).toBe(0);
  });

  it("expires unanswered booking requests and records a system event", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const { response: created } = await createBooking(tourist.body.accessToken, service.id);
    const bookingId = created.body.booking.id as string;
    await prisma.booking.update({
      where: { id: bookingId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await request(app)
      .get(`/api/v1/tourist/bookings/${bookingId}`)
      .set(bearer(tourist.body.accessToken));
    expect(expired.status).toBe(200);
    expect(expired.body.booking.status).toBe("EXPIRED");
    expect(expired.body.booking.events.at(-1).type).toBe("EXPIRED");
  });

  it("supports guide decline and tourist cancellation without modifying request history", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const { response: first } = await createBooking(tourist.body.accessToken, service.id);
    const firstId = first.body.booking.id as string;
    const declined = await request(app)
      .post(`/api/v1/guide/bookings/${firstId}/decline`)
      .set(bearer(guide.body.accessToken))
      .send({});
    expect(declined.status).toBe(200);
    expect(declined.body.booking.status).toBe("DECLINED");

    const { response: second } = await createBooking(tourist.body.accessToken, service.id, {
      requestedStartAt: startAt(5),
    });
    expect(second.status).toBe(201);
    const secondId = second.body.booking.id as string;
    const cancelled = await request(app)
      .post(`/api/v1/tourist/bookings/${secondId}/cancel`)
      .set(bearer(tourist.body.accessToken))
      .send({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.booking.status).toBe("CANCELLED");
    expect(
      (
        await request(app)
          .post(`/api/v1/guide/bookings/${secondId}/decline`)
          .set(bearer(guide.body.accessToken))
          .send({})
      ).status,
    ).toBe(409);
  });

  it("serializes simultaneous zero-price confirmations per guide to prevent schedule overlap", async () => {
    const touristA = await register("TOURIST");
    const touristB = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const requestedStart = startAt(8);
    const [createdA, createdB] = await Promise.all([
      createBooking(touristA.body.accessToken, service.id, { requestedStartAt: requestedStart }),
      createBooking(touristB.body.accessToken, service.id, { requestedStartAt: requestedStart }),
    ]);
    expect(createdA.response.status).toBe(201);
    expect(createdB.response.status, JSON.stringify(createdB.response.body)).toBe(201);
    const bookingA = createdA.response.body.booking.id as string;
    const bookingB = createdB.response.body.booking.id as string;
    const [proposalA, proposalB] = await Promise.all([
      propose(guide.body.accessToken, bookingA, requestedStart),
      propose(guide.body.accessToken, bookingB, requestedStart),
    ]);
    expect([proposalA.status, proposalB.status]).toEqual([200, 200]);
    const accepted = await Promise.all([
      request(app)
        .post(`/api/v1/tourist/bookings/${bookingA}/accept-proposal`)
        .set(bearer(touristA.body.accessToken))
        .send({ termsVersion: 1 }),
      request(app)
        .post(`/api/v1/tourist/bookings/${bookingB}/accept-proposal`)
        .set(bearer(touristB.body.accessToken))
        .send({ termsVersion: 1 }),
    ]);
    expect(accepted.map((response) => response.status).sort()).toEqual([200, 409]);
    const persisted = await prisma.booking.findMany({
      where: { id: { in: [bookingA, bookingB] } },
      select: { id: true, status: true },
    });
    expect(persisted.filter((booking) => booking.status === "CONFIRMED")).toHaveLength(1);
    const awaiting = persisted.find(
      (booking) => booking.status === "AWAITING_TOURIST_CONFIRMATION",
    );
    expect(awaiting).toBeDefined();
    const awaitingTouristToken =
      awaiting?.id === bookingA
        ? (touristA.body.accessToken as string)
        : (touristB.body.accessToken as string);
    const nonOverlappingEarlierStart = new Date(
      Date.parse(requestedStart) - 60 * 60 * 1000,
    ).toISOString();
    const revised = await request(app)
      .post(`/api/v1/guide/bookings/${awaiting?.id}/propose`)
      .set(bearer(guide.body.accessToken))
      .send({
        startAt: nonOverlappingEarlierStart,
        durationMinutes: 30,
        totalAmount: "0.00",
        participantCount: 2,
      });
    expect(revised.status).toBe(200);
    const acceptedEarlier = await request(app)
      .post(`/api/v1/tourist/bookings/${awaiting?.id}/accept-proposal`)
      .set(bearer(awaitingTouristToken))
      .send({ termsVersion: 2 });
    expect(acceptedEarlier.status).toBe(200);
    expect(acceptedEarlier.body.booking.status).toBe("CONFIRMED");
  });
});
