import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { authRequestHeaders, createTestAccessToken } from "./auth-test-utils.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";
import { isGuideServiceCurrentlyPublic } from "../../src/guide/service-visibility.ts";

const generatedUserIds: string[] = [];
const generatedServiceIds: string[] = [];
const generatedAttractionIds: string[] = [];
const generatedCategoryIds: string[] = [];
const password = "NaiTour-admin-service-test-2026";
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
  throw new Error("Guide service moderation integration tests require local naitour_test.");
}

function uniqueEmail(role: string) {
  return `admin-guide-service-${role}-${randomUUID()}@example.test`;
}

async function register(role: "GUIDE" | "TOURIST" = "GUIDE") {
  const response = await request(app)
    .post("/api/v1/auth/register")
    .set(authRequestHeaders)
    .send({
      email: uniqueEmail(role.toLowerCase()),
      password,
      displayName: "Synthetic Review Guide",
      role,
    });
  if (response.status === 201) generatedUserIds.push(response.body.user.id as string);
  return response;
}

async function createAdmin() {
  const user = await prisma.user.create({
    data: {
      email: uniqueEmail("admin"),
      passwordHash: "synthetic-integration-hash",
      role: "ADMIN",
    },
  });
  generatedUserIds.push(user.id);
  return { user, token: await createTestAccessToken(user.id, "ADMIN") };
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function setVerified(userId: string) {
  return prisma.guideProfile.update({
    where: { userId },
    data: { verificationStatus: "VERIFIED", verifiedAt: new Date("2026-11-20T12:00:00.000Z") },
    select: { verifiedAt: true },
  });
}

async function createPendingService(
  guideUserId: string,
  overrides: { revision?: number; attractionId?: string | null; status?: "ARCHIVED" } = {},
) {
  const service = await prisma.guideService.create({
    data: {
      guideUserId,
      ...completeService,
      price: completeService.price,
      languages: completeService.languages,
      status: "PENDING",
      submittedRevision: 1,
      submittedAt: new Date("2026-11-20T12:30:00.000Z"),
      ...overrides,
    },
  });
  generatedServiceIds.push(service.id);
  return service;
}

async function makeAttraction(isActive: boolean, status: "PUBLISHED" | "DRAFT" = "PUBLISHED") {
  const category = await prisma.category.create({
    data: { slug: `moderation-${randomUUID()}`, name: "Synthetic review category", isActive },
  });
  generatedCategoryIds.push(category.id);
  const attraction = await prisma.attraction.create({
    data: {
      slug: `moderation-${randomUUID()}`,
      name: "Synthetic review attraction",
      description: "Synthetic test attraction only.",
      categoryId: category.id,
      status,
      publishedAt: status === "PUBLISHED" ? new Date() : null,
    },
  });
  generatedAttractionIds.push(attraction.id);
  return attraction;
}

async function createPublishedService(guideUserId: string) {
  const profile = await prisma.guideProfile.findUniqueOrThrow({
    where: { userId: guideUserId },
    select: { verifiedAt: true },
  });
  const service = await prisma.guideService.create({
    data: {
      guideUserId,
      ...completeService,
      price: completeService.price,
      languages: completeService.languages,
      status: "PUBLISHED",
      revision: 1,
      submittedRevision: 1,
      submittedAt: new Date("2026-11-20T12:00:00.000Z"),
      publishedAt: new Date("2026-11-20T12:30:00.000Z"),
      approvedGuideVerifiedAt: profile.verifiedAt,
    },
  });
  generatedServiceIds.push(service.id);
  return service;
}

async function approve(
  adminToken: string,
  serviceId: string,
  privateNote = "Reviewed against current policy.",
) {
  return request(app)
    .post(`/api/v1/admin/guide-services/${serviceId}/approve`)
    .set(bearer(adminToken))
    .send({ privateNote });
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated guide service moderation test database.");
  }
});

afterEach(async () => {
  if (generatedServiceIds.length > 0) {
    await prisma.guideServiceReviewHistory.deleteMany({
      where: { serviceId: { in: generatedServiceIds } },
    });
    await prisma.guideService.deleteMany({ where: { id: { in: generatedServiceIds } } });
    generatedServiceIds.length = 0;
  }
  if (generatedAttractionIds.length > 0) {
    await prisma.attraction.deleteMany({ where: { id: { in: generatedAttractionIds } } });
    generatedAttractionIds.length = 0;
  }
  if (generatedCategoryIds.length > 0) {
    await prisma.category.deleteMany({ where: { id: { in: generatedCategoryIds } } });
    generatedCategoryIds.length = 0;
  }
  if (generatedUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: generatedUserIds } } });
    generatedUserIds.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("ADMIN guide service moderation APIs", () => {
  it("blocks anonymous, GUIDE and TOURIST access to review routes", async () => {
    const guide = await register("GUIDE");
    const tourist = await register("TOURIST");
    const anonymous = await request(app).get("/api/v1/admin/guide-services");
    const guideQueue = await request(app)
      .get("/api/v1/admin/guide-services")
      .set(bearer(guide.body.accessToken as string));
    const touristQueue = await request(app)
      .get("/api/v1/admin/guide-services")
      .set(bearer(tourist.body.accessToken as string));
    expect(anonymous.status).toBe(401);
    expect(guideQueue.status).toBe(403);
    expect(touristQueue.status).toBe(403);
  });

  it("provides a bounded searchable queue and ADMIN-only detail without contact fields", async () => {
    const guide = await register("GUIDE");
    const admin = await createAdmin();
    const pending = await createPendingService(guide.body.user.id);
    const privateNote = "Do not expose this reviewer note to guide accounts.";
    await prisma.guideService.update({
      where: { id: pending.id },
      data: {
        privateReviewNote: privateNote,
        applicantFeedback: "Please clarify the meeting area.",
      },
    });
    const queue = await request(app)
      .get(`/api/v1/admin/guide-services?q=${encodeURIComponent(pending.title)}&page=1&pageSize=5`)
      .set(bearer(admin.token));
    const detail = await request(app)
      .get(`/api/v1/admin/guide-services/${pending.id}`)
      .set(bearer(admin.token));
    const invalidQuery = await request(app)
      .get("/api/v1/admin/guide-services?pageSize=51&unexpected=true")
      .set(bearer(admin.token));
    expect(queue.status).toBe(200);
    expect(queue.body.services.map((service: { id: string }) => service.id)).toEqual([pending.id]);
    expect(queue.body.pagination.totalItems).toBe(1);
    expect(JSON.stringify(queue.body)).not.toContain(privateNote);
    expect(detail.status).toBe(200);
    expect(detail.body.service.privateReviewNote).toBe(privateNote);
    expect("phone" in detail.body.service.guide).toBe(false);
    expect("email" in detail.body.service.guide).toBe(false);
    expect("storageKey" in detail.body.service).toBe(false);
    expect(invalidQuery.status).toBe(400);
    const guideDetail = await request(app)
      .get(`/api/v1/admin/guide-services/${pending.id}`)
      .set(bearer(guide.body.accessToken as string));
    expect(guideDetail.status).toBe(403);
  });

  it("approves only the current submitted revision and appends actor-bound history", async () => {
    const guide = await register("GUIDE");
    const admin = await createAdmin();
    const verified = await setVerified(guide.body.user.id);
    const pending = await createPendingService(guide.body.user.id);
    const response = await approve(admin.token, pending.id);
    expect(response.status).toBe(200);
    expect(response.body.service.status).toBe("PUBLISHED");
    expect(response.body.service.submittedRevision).toBe(response.body.service.revision);
    expect(new Date(response.body.service.approvedGuideVerifiedAt).getTime()).toBe(
      verified.verifiedAt!.getTime(),
    );
    expect(response.body.service.history[0]).toMatchObject({
      eventType: "APPROVED",
      fromStatus: "PENDING",
      toStatus: "PUBLISHED",
      actorUserId: admin.user.id,
      serviceRevision: pending.revision,
    });
    expect((await approve(admin.token, pending.id)).status).toBe(409);

    const stale = await createPendingService(guide.body.user.id, { revision: 2 });
    const staleResponse = await approve(admin.token, stale.id);
    expect(staleResponse.status).toBe(409);
    expect(staleResponse.body.error.code).toBe("SERVICE_REVISION_CONFLICT");

    const archived = await createPendingService(guide.body.user.id, { status: "ARCHIVED" });
    expect((await approve(admin.token, archived.id)).status).toBe(409);
  });

  it("allows only one of two concurrent moderation decisions to publish a pending revision", async () => {
    const guide = await register("GUIDE");
    const admin = await createAdmin();
    await setVerified(guide.body.user.id);
    const pending = await createPendingService(guide.body.user.id);

    const results = await Promise.all([
      approve(admin.token, pending.id, "Concurrent review A."),
      approve(admin.token, pending.id, "Concurrent review B."),
    ]);

    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    const stored = await prisma.guideService.findUniqueOrThrow({
      where: { id: pending.id },
      select: { status: true, history: { select: { eventType: true } } },
    });
    expect(stored.status).toBe("PUBLISHED");
    expect(stored.history).toHaveLength(1);
    expect(stored.history[0]?.eventType).toBe("APPROVED");
  });

  it("rejects pending services with separate private notes and applicant feedback", async () => {
    const guide = await register("GUIDE");
    const admin = await createAdmin();
    const pending = await createPendingService(guide.body.user.id);
    const privateNote = "Internal moderation rationale for synthetic test.";
    const applicantFeedback = "Please clarify the meeting point before resubmitting.";
    const rejected = await request(app)
      .post(`/api/v1/admin/guide-services/${pending.id}/reject`)
      .set(bearer(admin.token))
      .send({ privateNote, applicantFeedback });
    const ownerDetail = await request(app)
      .get(`/api/v1/guide/services/${pending.id}`)
      .set(bearer(guide.body.accessToken as string));
    expect(rejected.status).toBe(200);
    expect(rejected.body.service.status).toBe("REJECTED");
    expect(rejected.body.service.history[0]).toMatchObject({
      eventType: "REJECTED",
      applicantFeedback,
      privateNote,
    });
    expect(ownerDetail.status).toBe(200);
    expect(JSON.stringify(ownerDetail.body)).toContain(applicantFeedback);
    expect(JSON.stringify(ownerDetail.body)).not.toContain(privateNote);
    expect("privateReviewNote" in ownerDetail.body.service).toBe(false);
    expect(
      (
        await request(app)
          .post(`/api/v1/admin/guide-services/${pending.id}/reject`)
          .set(bearer(admin.token))
          .send({ privateNote, applicantFeedback })
      ).status,
    ).toBe(409);
  });

  it("denies approval when the guide is unverified, inactive or the attraction is ineligible", async () => {
    const admin = await createAdmin();
    const guide = await register("GUIDE");
    const unverified = await createPendingService(guide.body.user.id);
    expect((await approve(admin.token, unverified.id)).body.error.code).toBe("GUIDE_NOT_ELIGIBLE");

    await setVerified(guide.body.user.id);
    const inactiveGuide = await createPendingService(guide.body.user.id);
    await prisma.user.update({ where: { id: guide.body.user.id }, data: { isActive: false } });
    expect((await approve(admin.token, inactiveGuide.id)).body.error.code).toBe(
      "GUIDE_NOT_ELIGIBLE",
    );
    await prisma.user.update({ where: { id: guide.body.user.id }, data: { isActive: true } });

    const inactiveCategory = await makeAttraction(false);
    const ineligibleVenue = await createPendingService(guide.body.user.id, {
      attractionId: inactiveCategory.id,
    });
    const response = await approve(admin.token, ineligibleVenue.id);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("ATTRACTION_NOT_ELIGIBLE");

    const unpublishedAttraction = await makeAttraction(true, "DRAFT");
    const unpublishedVenue = await createPendingService(guide.body.user.id, {
      attractionId: unpublishedAttraction.id,
    });
    const unpublishedResponse = await approve(admin.token, unpublishedVenue.id);
    expect(unpublishedResponse.status).toBe(409);
    expect(unpublishedResponse.body.error.code).toBe("ATTRACTION_NOT_ELIGIBLE");
  });

  it("suspends published services immediately and reopens only as pending", async () => {
    const guide = await register("GUIDE");
    const admin = await createAdmin();
    const profile = await setVerified(guide.body.user.id);
    const published = await createPublishedService(guide.body.user.id);
    const visibleState = {
      role: "GUIDE" as const,
      accountActive: true,
      verificationStatus: "VERIFIED" as const,
      guideVerifiedAt: profile.verifiedAt,
      serviceStatus: "PUBLISHED" as const,
      serviceRevision: published.revision,
      submittedRevision: published.submittedRevision,
      servicePublishedAt: published.publishedAt,
      approvedGuideVerifiedAt: published.approvedGuideVerifiedAt,
      linkedAttraction: null,
    };
    expect(isGuideServiceCurrentlyPublic(visibleState)).toBe(true);
    const suspended = await request(app)
      .post(`/api/v1/admin/guide-services/${published.id}/suspend`)
      .set(bearer(admin.token))
      .send({ privateNote: "Temporary policy review." });
    expect(suspended.status).toBe(200);
    expect(suspended.body.service.status).toBe("SUSPENDED");
    expect(suspended.body.service.publishedAt).toBeNull();
    expect(
      isGuideServiceCurrentlyPublic({
        ...visibleState,
        serviceStatus: "SUSPENDED",
        servicePublishedAt: null,
      }),
    ).toBe(false);

    const reopened = await request(app)
      .post(`/api/v1/admin/guide-services/${published.id}/reopen`)
      .set(bearer(admin.token))
      .send({ privateNote: "Reopened for a fresh review." });
    expect(reopened.status).toBe(200);
    expect(reopened.body.service.status).toBe("PENDING");
    expect(reopened.body.service.publishedAt).toBeNull();
    expect(
      isGuideServiceCurrentlyPublic({
        ...visibleState,
        serviceStatus: "PENDING",
        servicePublishedAt: null,
      }),
    ).toBe(false);

    await prisma.guideProfile.update({
      where: { userId: guide.body.user.id },
      data: { verifiedAt: new Date() },
    });
    const reopenedAgain = await request(app)
      .get(`/api/v1/admin/guide-services/${published.id}`)
      .set(bearer(admin.token));
    expect(reopenedAgain.body.service.status).toBe("PENDING");
    expect(
      isGuideServiceCurrentlyPublic({
        ...visibleState,
        guideVerifiedAt: new Date("2026-11-21T00:00:00.000Z"),
        serviceStatus: "PENDING",
        servicePublishedAt: null,
      }),
    ).toBe(false);
    expect(
      reopenedAgain.body.service.history.map((event: { eventType: string }) => event.eventType),
    ).toEqual(["REOPENED", "SUSPENDED"]);
  });

  it("does not allow an administrator to review their own guide-owned service", async () => {
    const admin = await createAdmin();
    await prisma.guideProfile.create({
      data: {
        userId: admin.user.id,
        displayName: "Synthetic dual-role profile",
        verificationStatus: "VERIFIED",
        verifiedAt: new Date(),
      },
    });
    const ownService = await createPendingService(admin.user.id);
    const response = await approve(admin.token, ownService.id);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("SERVICE_NOT_FOUND");
  });
});
