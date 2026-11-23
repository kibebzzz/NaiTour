import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { authRequestHeaders, createTestAccessToken } from "./auth-test-utils.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const generatedEmails: string[] = [];
const generatedUserIds: string[] = [];
const generatedServiceIds: string[] = [];
const generatedAttractionIds: string[] = [];
const generatedCategoryIds: string[] = [];
const password = "NaiTour-service-test-2026";
const completeService = {
  title: "Nairobi heritage walk",
  description: "A guided walk through Nairobi's history, architecture and local stories.",
  serviceArea: "Nairobi CBD",
  durationMinutes: 180,
  price: "2500.00",
  languages: ["English", "Kiswahili"],
  availabilityDescription: "Contact the guide to discuss suitable dates.",
};

const configuredDatabase = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown");
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Guide service integration tests require local naitour_test.");
}

function uniqueEmail() {
  const email = `guide-service-${randomUUID()}@example.test`;
  generatedEmails.push(email);
  return email;
}

async function register(role: "GUIDE" | "TOURIST" = "GUIDE") {
  const response = await request(app)
    .post("/api/v1/auth/register")
    .set(authRequestHeaders)
    .send({ email: uniqueEmail(), password, displayName: "Service Test Guide", role });
  if (response.status === 201) generatedUserIds.push(response.body.user.id as string);
  return response;
}

async function createAdmin() {
  const user = await prisma.user.create({
    data: { email: uniqueEmail(), passwordHash: "integration-hash-placeholder", role: "ADMIN" },
  });
  generatedUserIds.push(user.id);
  return user;
}

function bearer(response: { body: { accessToken: string } }) {
  return { Authorization: `Bearer ${response.body.accessToken}` };
}

async function createDraft(token: string, body: object = { title: "Private draft walk" }) {
  return request(app)
    .post("/api/v1/guide/services")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

async function setVerified(userId: string) {
  await prisma.guideProfile.update({
    where: { userId },
    data: { verificationStatus: "VERIFIED", verifiedAt: new Date() },
  });
}

async function createPublishedAttraction() {
  const category = await prisma.category.create({
    data: {
      slug: `guide-service-${randomUUID()}`,
      name: "Synthetic service category",
      isActive: true,
    },
  });
  generatedCategoryIds.push(category.id);
  const attraction = await prisma.attraction.create({
    data: {
      slug: `guide-service-${randomUUID()}`,
      name: "Synthetic public attraction",
      description: "A synthetic published attraction used only for isolated tests.",
      categoryId: category.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });
  generatedAttractionIds.push(attraction.id);
  return attraction;
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated guide service test database.");
  }
});

afterEach(async () => {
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
    generatedEmails.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("guide-owned service APIs", () => {
  it("restricts service endpoints to authenticated GUIDE accounts", async () => {
    const tourist = await register("TOURIST");
    const admin = await createAdmin();
    const adminToken = await createTestAccessToken(admin.id, "ADMIN");
    const anonymous = await request(app).get("/api/v1/guide/services");
    const touristResponse = await request(app).get("/api/v1/guide/services").set(bearer(tourist));
    const adminResponse = await request(app)
      .get("/api/v1/guide/services")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(anonymous.status).toBe(401);
    expect(touristResponse.status).toBe(403);
    expect(adminResponse.status).toBe(403);
  });

  it("creates private drafts with server-derived ownership and hides another guide's service", async () => {
    const guideA = await register();
    const guideB = await register();
    const created = await createDraft(guideA.body.accessToken, {
      title: "Private draft walk",
      guideUserId: guideB.body.user.id,
      status: "PUBLISHED",
    });
    expect(created.status).toBe(400);

    const saved = await createDraft(guideA.body.accessToken);
    expect(saved.status).toBe(201);
    expect(saved.body.service.status).toBe("DRAFT");
    expect(saved.body.service.revision).toBe(1);
    expect("guideUserId" in saved.body.service).toBe(false);
    generatedServiceIds.push(saved.body.service.id);

    const foreignDetail = await request(app)
      .get(`/api/v1/guide/services/${saved.body.service.id}`)
      .set(bearer(guideB));
    const ownList = await request(app).get("/api/v1/guide/services").set(bearer(guideB));
    expect(foreignDetail.status).toBe(404);
    expect(ownList.body.services).toHaveLength(0);
  });

  it("supports the full create, list, search, open, edit, refresh and submit response contract", async () => {
    const guide = await register();
    await setVerified(guide.body.user.id);
    const attraction = await createPublishedAttraction();

    const created = await createDraft(guide.body.accessToken, {
      ...completeService,
      title: "Museum walking experience regression",
      attractionId: attraction.id,
    });
    expect(created.status).toBe(201);
    const serviceId = created.body.service.id as string;
    generatedServiceIds.push(serviceId);
    expect(created.body.service).toMatchObject({
      id: serviceId,
      title: "Museum walking experience regression",
      attractionId: attraction.id,
      attraction: { id: attraction.id, slug: attraction.slug, name: attraction.name },
      durationMinutes: 180,
      price: "2500.00",
      currency: "KES",
      status: "DRAFT",
      revision: 1,
    });
    expect(created.body.service.serviceArea).toBe("Nairobi CBD");
    expect(created.body.service.availabilityDescription).toBe(
      completeService.availabilityDescription,
    );
    expect(created.body.service.languages).toEqual(["English", "Kiswahili"]);
    expect("guideUserId" in created.body.service).toBe(false);

    const optionalFields = await createDraft(guide.body.accessToken, {
      title: "Optional service details",
    });
    expect(optionalFields.status).toBe(201);
    generatedServiceIds.push(optionalFields.body.service.id as string);
    expect(optionalFields.body.service).toMatchObject({
      attractionId: null,
      attraction: null,
      serviceArea: null,
      durationMinutes: null,
      price: null,
      availabilityDescription: null,
      status: "DRAFT",
    });

    const firstPage = await request(app)
      .get("/api/v1/guide/services?page=1&pageSize=1")
      .set(bearer(guide));
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.pagination).toEqual({
      page: 1,
      pageSize: 1,
      totalItems: 2,
      totalPages: 2,
    });
    expect(firstPage.body.services).toHaveLength(1);
    expect(firstPage.body.services[0]).toHaveProperty("attractionId");

    const searched = await request(app)
      .get("/api/v1/guide/services?q=museum%20walking&status=DRAFT&page=1&pageSize=10")
      .set(bearer(guide));
    expect(searched.status).toBe(200);
    expect(searched.body.pagination.totalItems).toBe(1);
    expect(searched.body.services[0]).toMatchObject({
      id: serviceId,
      status: "DRAFT",
      attractionId: attraction.id,
      price: "2500.00",
      durationMinutes: 180,
    });

    const opened = await request(app).get(`/api/v1/guide/services/${serviceId}`).set(bearer(guide));
    expect(opened.status).toBe(200);
    expect(opened.body.service.attractionId).toBe(attraction.id);
    expect(opened.body.service.history[0].eventType).toBe("CREATED");

    const edited = await request(app)
      .patch(`/api/v1/guide/services/${serviceId}`)
      .set(bearer(guide))
      .send({ title: "Museum walking experience revised" });
    expect(edited.status).toBe(200);
    expect(edited.body.service).toMatchObject({
      id: serviceId,
      status: "DRAFT",
      revision: 2,
      attractionId: attraction.id,
    });

    const afterRefresh = await request(app)
      .get("/api/v1/guide/services?q=revised&status=DRAFT")
      .set(bearer(guide));
    expect(afterRefresh.status).toBe(200);
    expect(afterRefresh.body.services.map((item: { id: string }) => item.id)).toContain(serviceId);
    expect(afterRefresh.body.services[0].title).toBe("Museum walking experience revised");

    const submitted = await request(app)
      .post(`/api/v1/guide/services/${serviceId}/submit`)
      .set(bearer(guide));
    expect(submitted.status).toBe(200);
    expect(submitted.body.service).toMatchObject({
      id: serviceId,
      status: "PENDING",
      revision: 2,
      submittedRevision: 2,
      attractionId: attraction.id,
      price: "2500.00",
    });

    const pendingList = await request(app)
      .get("/api/v1/guide/services?status=PENDING&q=revised")
      .set(bearer(guide));
    expect(pendingList.status).toBe(200);
    expect(pendingList.body.services.map((item: { id: string }) => item.id)).toContain(serviceId);
  });

  it("saves edits as new drafts, requires current verification, and locks submitted revisions", async () => {
    const guide = await register();
    const created = await createDraft(guide.body.accessToken, completeService);
    expect(created.status).toBe(201);
    const serviceId = created.body.service.id as string;
    generatedServiceIds.push(serviceId);

    const unverifiedSubmit = await request(app)
      .post(`/api/v1/guide/services/${serviceId}/submit`)
      .set(bearer(guide));
    expect(unverifiedSubmit.status).toBe(409);
    expect(unverifiedSubmit.body.error.code).toBe("GUIDE_VERIFICATION_REQUIRED");

    await setVerified(guide.body.user.id);
    const submitted = await request(app)
      .post(`/api/v1/guide/services/${serviceId}/submit`)
      .set(bearer(guide));
    expect(submitted.status).toBe(200);
    expect(submitted.body.service.status).toBe("PENDING");
    expect(submitted.body.service.submittedRevision).toBe(1);

    const lockedEdit = await request(app)
      .patch(`/api/v1/guide/services/${serviceId}`)
      .set(bearer(guide))
      .send({ title: "Changed while pending" });
    const lockedArchive = await request(app)
      .post(`/api/v1/guide/services/${serviceId}/archive`)
      .set(bearer(guide));
    expect(lockedEdit.status).toBe(409);
    expect(lockedEdit.body.error.code).toBe("SERVICE_UNDER_REVIEW");
    expect(lockedArchive.status).toBe(409);
    expect((await prisma.guideService.findUniqueOrThrow({ where: { id: serviceId } })).status).toBe(
      "PENDING",
    );
  });

  it("requires published attractions in active categories and never modifies the attraction", async () => {
    const guide = await register();
    const attraction = await createPublishedAttraction();
    const priorUpdatedAt = attraction.updatedAt.toISOString();
    const saved = await createDraft(guide.body.accessToken, {
      title: "Venue-linked service",
      attractionId: attraction.id,
    });
    expect(saved.status).toBe(201);
    generatedServiceIds.push(saved.body.service.id);
    expect(saved.body.service.attraction.id).toBe(attraction.id);

    const category = await prisma.category.findUniqueOrThrow({
      where: { id: attraction.categoryId },
    });
    await prisma.category.update({ where: { id: category.id }, data: { isActive: false } });
    const blocked = await createDraft(guide.body.accessToken, {
      title: "Blocked inactive venue",
      attractionId: attraction.id,
    });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe("ATTRACTION_UNAVAILABLE");
    const unchanged = await prisma.attraction.findUniqueOrThrow({ where: { id: attraction.id } });
    expect(unchanged.updatedAt.toISOString()).toBe(priorUpdatedAt);
    expect(unchanged.status).toBe("PUBLISHED");

    await prisma.category.update({ where: { id: category.id }, data: { isActive: true } });
    await prisma.attraction.update({ where: { id: attraction.id }, data: { status: "DRAFT" } });
    const unpublishedBlocked = await createDraft(guide.body.accessToken, {
      title: "Blocked unpublished venue",
      attractionId: attraction.id,
    });
    expect(unpublishedBlocked.status).toBe(400);
    expect(unpublishedBlocked.body.error.code).toBe("ATTRACTION_UNAVAILABLE");
  });

  it("returns rejected services to DRAFT when their owner edits them", async () => {
    const guide = await register();
    const rejected = await prisma.guideService.create({
      data: {
        guideUserId: guide.body.user.id,
        title: "Rejected city walk",
        description: "A previously reviewed description for a synthetic service test.",
        serviceArea: "Nairobi CBD",
        languages: ["English"],
        status: "REJECTED",
        applicantFeedback: "Please clarify the meeting area.",
      },
    });
    generatedServiceIds.push(rejected.id);
    const response = await request(app)
      .patch(`/api/v1/guide/services/${rejected.id}`)
      .set(bearer(guide))
      .send({ serviceArea: "Nairobi CBD and Museum Hill" });
    expect(response.status).toBe(200);
    expect(response.body.service.status).toBe("DRAFT");
    expect(response.body.service.revision).toBe(2);
    expect(response.body.service.history[0].fromStatus).toBe("REJECTED");
  });

  it("resets an edited published revision to DRAFT and exposes no moderation internals", async () => {
    const guide = await register();
    await setVerified(guide.body.user.id);
    const service = await prisma.guideService.create({
      data: {
        guideUserId: guide.body.user.id,
        ...completeService,
        price: "2500.00",
        languages: completeService.languages,
        status: "PUBLISHED",
        revision: 1,
        submittedRevision: 1,
        submittedAt: new Date(),
        publishedAt: new Date(),
        approvedGuideVerifiedAt: new Date(),
        reviewedAt: new Date(),
        applicantFeedback: "Previously approved.",
        privateReviewNote: "Synthetic internal note must never be serialized.",
      },
    });
    generatedServiceIds.push(service.id);

    const response = await request(app)
      .patch(`/api/v1/guide/services/${service.id}`)
      .set(bearer(guide))
      .send({ title: "Updated heritage walking experience" });
    expect(response.status).toBe(200);
    expect(response.body.service.status).toBe("DRAFT");
    expect(response.body.service.revision).toBe(2);
    expect(response.body.service.publishedAt).toBeNull();
    expect(
      response.body.service.history.some(
        (event: { eventType: string }) => event.eventType === "UPDATED",
      ),
    ).toBe(true);
    expect(JSON.stringify(response.body)).not.toContain("internal note");
    expect("privateReviewNote" in response.body.service).toBe(false);
    expect("approvedGuideVerifiedAt" in response.body.service).toBe(false);
    expect("reviewedByUserId" in response.body.service).toBe(false);
  });

  it("archives without deleting and rejects unsupported filters or invalid money precision", async () => {
    const guide = await register();
    const created = await createDraft(guide.body.accessToken, { title: "Archive candidate" });
    expect(created.status).toBe(201);
    const serviceId = created.body.service.id as string;
    generatedServiceIds.push(serviceId);

    const invalidPrice = await request(app)
      .patch(`/api/v1/guide/services/${serviceId}`)
      .set(bearer(guide))
      .send({ price: "12.345" });
    expect(invalidPrice.status).toBe(400);

    const invalidFilter = await request(app)
      .get("/api/v1/guide/services?guideUserId=somebody-else")
      .set(bearer(guide));
    expect(invalidFilter.status).toBe(400);

    const archived = await request(app)
      .post(`/api/v1/guide/services/${serviceId}/archive`)
      .set(bearer(guide));
    expect(archived.status).toBe(200);
    expect(archived.body.service.status).toBe("ARCHIVED");
    expect(await prisma.guideService.count({ where: { id: serviceId } })).toBe(1);
  });
});
