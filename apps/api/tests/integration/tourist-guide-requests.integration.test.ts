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
const generatedContactGuideIds: string[] = [];
const password = "Synthetic-request-test-2026";

const configuredDatabase = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown");
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Tourist-guide request integration tests require local naitour_test.");
}

function uniqueEmail(role: string) {
  return `request-${role}-${randomUUID()}@example.test`;
}

async function register(role: "TOURIST" | "GUIDE" = "TOURIST") {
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

async function makePublishedAttraction(active = true) {
  const category = await prisma.category.create({
    data: { slug: `request-${randomUUID()}`, name: "Synthetic request category", isActive: active },
  });
  generatedCategoryIds.push(category.id);
  const attraction = await prisma.attraction.create({
    data: {
      slug: `request-${randomUUID()}`,
      name: "Synthetic request attraction",
      description: "Synthetic test-only attraction.",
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
  options: { attractionId?: string | null; title?: string } = {},
) {
  const profile = await prisma.guideProfile.findUniqueOrThrow({
    where: { userId: guideUserId },
    select: { verifiedAt: true },
  });
  const service = await prisma.guideService.create({
    data: {
      guideUserId,
      attractionId: options.attractionId ?? null,
      title: options.title ?? `Synthetic request service ${randomUUID().slice(0, 8)}`,
      description: "A synthetic published service for request integration tests.",
      serviceArea: "Nairobi CBD",
      durationMinutes: 90,
      price: "1200.00",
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

async function createRequest(
  touristToken: string,
  serviceId: string,
  extra: Record<string, unknown> = {},
) {
  const response = await request(app)
    .post("/api/v1/tourist/requests")
    .set(bearer(touristToken))
    .send({ serviceId, message: "Could you tell me more about this experience?", ...extra });
  if (response.status === 201) generatedRequestIds.push(response.body.request.id as string);
  return response;
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated tourist-guide request test database.");
  }
});

afterEach(async () => {
  if (generatedRequestIds.length > 0) {
    await prisma.touristGuideRequestEvent.deleteMany({
      where: { requestId: { in: [...generatedRequestIds] } },
    });
    await prisma.touristGuideRequest.deleteMany({
      where: { id: { in: [...generatedRequestIds] } },
    });
    generatedRequestIds.length = 0;
  }
  if (generatedContactGuideIds.length > 0) {
    await prisma.guideBusinessContact.deleteMany({
      where: { guideUserId: { in: [...generatedContactGuideIds] } },
    });
    generatedContactGuideIds.length = 0;
  }
  if (generatedServiceIds.length > 0) {
    await prisma.guideServiceReviewHistory.deleteMany({
      where: { serviceId: { in: [...generatedServiceIds] } },
    });
    await prisma.guideService.deleteMany({ where: { id: { in: [...generatedServiceIds] } } });
    generatedServiceIds.length = 0;
  }
  if (generatedAttractionIds.length > 0) {
    await prisma.attraction.deleteMany({ where: { id: { in: [...generatedAttractionIds] } } });
    generatedAttractionIds.length = 0;
  }
  if (generatedCategoryIds.length > 0) {
    await prisma.category.deleteMany({ where: { id: { in: [...generatedCategoryIds] } } });
    generatedCategoryIds.length = 0;
  }
  if (generatedUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: [...generatedUserIds] } } });
    generatedUserIds.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("tourist-guide structured request APIs", () => {
  it("enforces roles, eligible service creation, participant isolation and cancellation", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    const guideB = await register("GUIDE");
    const verifiedAt = await makeGuideVerified(guide.body.user.id);
    await makeGuideVerified(guideB.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const pendingGuideService = await makePublishedService(guideB.body.user.id);
    await prisma.guideProfile.update({
      where: { userId: guideB.body.user.id },
      data: { verificationStatus: "PENDING", verifiedAt: null },
    });
    expect(verifiedAt).toBeInstanceOf(Date);

    expect((await request(app).post("/api/v1/tourist/requests").send({})).status).toBe(401);
    expect(
      (await request(app).get("/api/v1/tourist/requests").set(bearer(guide.body.accessToken)))
        .status,
    ).toBe(403);
    expect(
      (await request(app).get("/api/v1/guide/requests").set(bearer(tourist.body.accessToken)))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/v1/tourist/requests")
          .set(bearer(tourist.body.accessToken))
          .send({
            serviceId: pendingGuideService.id,
            message: "Is this guide service currently available?",
          })
      ).status,
    ).toBe(404);

    const created = await createRequest(tourist.body.accessToken, service.id, {
      touristUserId: guide.body.user.id,
    });
    expect(created.status).toBe(400);
    const saved = await createRequest(tourist.body.accessToken, service.id);
    expect(saved.status).toBe(201);
    const requestId = saved.body.request.id as string;
    expect(saved.body.request).toMatchObject({
      status: "PENDING",
      service: { id: service.id, title: service.title, revision: 1 },
      guide: { id: guide.body.user.id, displayName: "Synthetic GUIDE", isVerified: true },
      businessContact: null,
    });
    expect(saved.headers["cache-control"]).toContain("no-store");
    const duplicate = await createRequest(tourist.body.accessToken, service.id);
    expect(duplicate.status).toBe(409);

    const touristB = await register("TOURIST");
    const guideBRead = await request(app)
      .get(`/api/v1/guide/requests/${requestId}`)
      .set(bearer(guideB.body.accessToken));
    const touristBRead = await request(app)
      .get(`/api/v1/tourist/requests/${requestId}`)
      .set(bearer(touristB.body.accessToken));
    expect(guideBRead.status).toBe(404);
    expect(touristBRead.status).toBe(404);

    const guideList = await request(app)
      .get("/api/v1/guide/requests?page=1&pageSize=1")
      .set(bearer(guide.body.accessToken));
    expect(guideList.status).toBe(200);
    expect(guideList.body.pagination.totalItems).toBe(1);
    expect(guideList.body.requests[0].tourist.displayName).toBe("Synthetic TOURIST");
    expect(JSON.stringify(guideList.body)).not.toMatch(
      /email|passwordHash|phone|storageKey|reviewer|privateNote/i,
    );

    const cancelled = await request(app)
      .post(`/api/v1/tourist/requests/${requestId}/cancel`)
      .set(bearer(tourist.body.accessToken))
      .send({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.request).toMatchObject({
      status: "CANCELLED",
      cancellationMessage: expect.any(String),
    });
    expect(await prisma.touristGuideRequest.count({ where: { id: requestId } })).toBe(1);
    expect(await prisma.touristGuideRequestEvent.count({ where: { requestId } })).toBe(2);
  });

  it("serializes a single guide response and one clarification, with acceptance-scoped contact", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const contact = await request(app)
      .patch("/api/v1/guide/business-contact")
      .set(bearer(guide.body.accessToken))
      .send({
        businessPhone: "+254 (712) 345-678",
        whatsappPhone: "+44 20 7946 0958",
        sharingEnabled: true,
      });
    expect(contact.status).toBe(200);
    expect(contact.body.contact).toMatchObject({
      businessPhone: "+254712345678",
      whatsappPhone: "+442079460958",
      visibility: "AFTER_ACCEPTANCE",
      sharingEnabled: true,
    });
    generatedContactGuideIds.push(guide.body.user.id);

    const saved = await createRequest(tourist.body.accessToken, service.id);
    const requestId = saved.body.request.id as string;
    const accepted = await request(app)
      .post(`/api/v1/guide/requests/${requestId}/accept`)
      .set(bearer(guide.body.accessToken))
      .send({
        response: "I can discuss the experience with you; this does not confirm a booking.",
      });
    expect(accepted.status).toBe(200);
    const touristDetail = await request(app)
      .get(`/api/v1/tourist/requests/${requestId}`)
      .set(bearer(tourist.body.accessToken));
    expect(touristDetail.body.request.status).toBe("ACCEPTED");
    expect(touristDetail.body.request.businessContact).toMatchObject({
      businessPhone: "+254712345678",
      whatsappUrl: "https://wa.me/442079460958",
    });
    const clarified = await request(app)
      .post(`/api/v1/guide/requests/${requestId}/clarification`)
      .set(bearer(guide.body.accessToken))
      .send({ message: "Please share any accessibility needs in your response." });
    expect(clarified.status).toBe(200);
    expect(clarified.body.request.events.map((event: { type: string }) => event.type)).toEqual([
      "CREATED",
      "ACCEPTED",
      "CLARIFICATION_ADDED",
    ]);
    expect(
      (
        await request(app)
          .post(`/api/v1/guide/requests/${requestId}/clarification`)
          .set(bearer(guide.body.accessToken))
          .send({ message: "Another message is not permitted." })
      ).status,
    ).toBe(409);

    await prisma.guideBusinessContact.update({
      where: { guideUserId: guide.body.user.id },
      data: { visibility: "PUBLIC" },
    });
    const publicProfile = await request(app).get(`/api/v1/guides/${guide.body.user.id}`);
    expect(publicProfile.status).toBe(200);
    expect(publicProfile.body.guide.businessContact).toMatchObject({
      businessPhone: "+254712345678",
      whatsappPhone: "+442079460958",
    });
    const privateProfileFields = JSON.stringify(publicProfile.body);
    expect(Object.keys(publicProfile.body.guide).sort()).toEqual(
      [
        "bio",
        "businessContact",
        "displayName",
        "experienceSummary",
        "id",
        "isVerified",
        "languages",
        "profilePhotoUrl",
        "serviceAreas",
        "guidingSpecializations",
      ].sort(),
    );
    expect(privateProfileFields).not.toMatch(
      /email|passwordHash|guideUserId|storageKey|"phone"\s*:/i,
    );

    await prisma.guideProfile.update({
      where: { userId: guide.body.user.id },
      data: { verificationStatus: "SUSPENDED", verifiedAt: null },
    });
    const unavailableGuide = await request(app).get(`/api/v1/guides/${guide.body.user.id}`);
    expect(unavailableGuide.status).toBe(404);
    const afterSuspension = await request(app)
      .get(`/api/v1/tourist/requests/${requestId}`)
      .set(bearer(tourist.body.accessToken));
    expect(afterSuspension.body.request).toMatchObject({
      status: "CANCELLED",
      businessContact: null,
    });
  });

  it("allows only one of concurrent duplicate creations and one conditional guide decision", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const creations = await Promise.all([
      createRequest(tourist.body.accessToken, service.id),
      createRequest(tourist.body.accessToken, service.id),
    ]);
    expect(creations.map((response) => response.status).sort()).toEqual([201, 409]);
    const requestId = creations.find((response) => response.status === 201)!.body.request
      .id as string;
    const decisions = await Promise.all([
      request(app)
        .post(`/api/v1/guide/requests/${requestId}/accept`)
        .set(bearer(guide.body.accessToken))
        .send({ response: "I acknowledge your inquiry." }),
      request(app)
        .post(`/api/v1/guide/requests/${requestId}/decline`)
        .set(bearer(guide.body.accessToken))
        .send({ response: "I cannot take this inquiry at this time." }),
    ]);
    expect(decisions.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it("declines with an initial response and withdraws pending requests after service or account eligibility changes", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);
    const saved = await createRequest(tourist.body.accessToken, service.id);
    const requestId = saved.body.request.id as string;
    const declined = await request(app)
      .post(`/api/v1/guide/requests/${requestId}/decline`)
      .set(bearer(guide.body.accessToken))
      .send({ response: "I am not available for this experience." });
    expect(declined.status).toBe(200);
    expect(declined.body.request.status).toBe("DECLINED");
    expect(declined.body.request.events[1].response).toBe(
      "I am not available for this experience.",
    );

    const service2 = await makePublishedService(guide.body.user.id);
    const pending = await createRequest(tourist.body.accessToken, service2.id);
    const pendingId = pending.body.request.id as string;
    await prisma.guideService.update({
      where: { id: service2.id },
      data: { status: "DRAFT", publishedAt: null, approvedGuideVerifiedAt: null },
    });
    const list = await request(app)
      .get("/api/v1/tourist/requests")
      .set(bearer(tourist.body.accessToken));
    expect(list.status).toBe(200);
    expect(
      list.body.requests.some(
        (item: { id: string; status: string }) =>
          item.id === pendingId && item.status === "CANCELLED",
      ),
    ).toBe(true);
    const accept = await request(app)
      .post(`/api/v1/guide/requests/${pendingId}/accept`)
      .set(bearer(guide.body.accessToken))
      .send({ response: "This should not be accepted." });
    expect(accept.status).toBe(409);
    const persisted = await prisma.touristGuideRequest.findUniqueOrThrow({
      where: { id: pendingId },
    });
    expect(persisted.cancellationReason).toBe("SERVICE_UNAVAILABLE");
  });

  it("cancels accepted requests when the linked attraction or either account becomes ineligible", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const { attraction, category } = await makePublishedAttraction();
    const service = await makePublishedService(guide.body.user.id, { attractionId: attraction.id });
    const saved = await createRequest(tourist.body.accessToken, service.id);
    const requestId = saved.body.request.id as string;
    const accepted = await request(app)
      .post(`/api/v1/guide/requests/${requestId}/accept`)
      .set(bearer(guide.body.accessToken))
      .send({ response: "I acknowledge this inquiry." });
    expect(accepted.status).toBe(200);

    await prisma.category.update({ where: { id: category.id }, data: { isActive: false } });
    const detail = await request(app)
      .get(`/api/v1/tourist/requests/${requestId}`)
      .set(bearer(tourist.body.accessToken));
    expect(detail.body.request.status).toBe("CANCELLED");
    expect(detail.body.request.businessContact).toBeNull();
    expect(
      (await prisma.touristGuideRequest.findUniqueOrThrow({ where: { id: requestId } }))
        .cancellationReason,
    ).toBe("ATTRACTION_UNAVAILABLE");

    const tourist2 = await register("TOURIST");
    const service2 = await makePublishedService(guide.body.user.id);
    const saved2 = await createRequest(tourist2.body.accessToken, service2.id);
    const requestId2 = saved2.body.request.id as string;
    await prisma.user.update({ where: { id: guide.body.user.id }, data: { isActive: false } });
    const ineligibleList = await request(app)
      .get(`/api/v1/tourist/requests/${requestId2}`)
      .set(bearer(tourist2.body.accessToken));
    expect(ineligibleList.body.request.status).toBe("CANCELLED");
    expect(
      (await prisma.touristGuideRequest.findUniqueOrThrow({ where: { id: requestId2 } }))
        .cancellationReason,
    ).toBe("GUIDE_UNAVAILABLE");
  });

  it("keeps default contact private, requires opt-in, and cancels when the tourist account is inactive", async () => {
    const tourist = await register("TOURIST");
    const guide = await register("GUIDE");
    await makeGuideVerified(guide.body.user.id);
    const service = await makePublishedService(guide.body.user.id);

    const defaults = await request(app)
      .get("/api/v1/guide/business-contact")
      .set(bearer(guide.body.accessToken));
    expect(defaults.body.contact).toMatchObject({
      businessPhone: null,
      whatsappPhone: null,
      sharingEnabled: false,
      visibility: "AFTER_ACCEPTANCE",
    });
    const missing = await request(app)
      .patch("/api/v1/guide/business-contact")
      .set(bearer(guide.body.accessToken))
      .send({ sharingEnabled: true });
    expect(missing.status).toBe(400);
    const invalid = await request(app)
      .patch("/api/v1/guide/business-contact")
      .set(bearer(guide.body.accessToken))
      .send({ businessPhone: "0712345678", sharingEnabled: true });
    expect(invalid.status).toBe(400);

    const saved = await createRequest(tourist.body.accessToken, service.id);
    const requestId = saved.body.request.id as string;
    await prisma.user.update({ where: { id: tourist.body.user.id }, data: { isActive: false } });
    // The guide may read the historical record but cannot receive further responses for an inactive requester.
    const response = await request(app)
      .post(`/api/v1/guide/requests/${requestId}/accept`)
      .set(bearer(guide.body.accessToken))
      .send({ response: "This cannot be accepted." });
    expect(response.status).toBe(409);
    expect(
      (await prisma.touristGuideRequest.findUniqueOrThrow({ where: { id: requestId } }))
        .cancellationReason,
    ).toBe("ACCOUNT_UNAVAILABLE");
    expect(generatedContactGuideIds).toHaveLength(0);
  });
});
