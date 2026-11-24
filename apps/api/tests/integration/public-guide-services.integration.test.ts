import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const generatedUserIds: string[] = [];
const generatedServiceIds: string[] = [];
const generatedAttractionIds: string[] = [];
const generatedCategoryIds: string[] = [];
const generatedPhotoIds: string[] = [];

const configuredDatabase = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown");
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Public guide service integration tests require local naitour_test.");
}

type GuideFixture = { id: string; verifiedAt: Date };

async function createGuide(
  options: { verified?: boolean; active?: boolean; photo?: boolean } = {},
) {
  const id = randomUUID();
  const user = await prisma.user.create({
    data: {
      id,
      email: `public-service-${id}@example.test`,
      passwordHash: "synthetic-public-service-test-hash",
      role: "GUIDE",
      isActive: options.active ?? true,
    },
  });
  generatedUserIds.push(user.id);
  const verifiedAt = new Date("2026-11-20T12:00:00.000Z");
  await prisma.guideProfile.create({
    data: {
      userId: user.id,
      displayName: `Synthetic Guide ${id.slice(0, 6)}`,
      bio: "A synthetic public profile used in integration testing.",
      phone: "+254700000001",
      languages: ["English", "Kiswahili"],
      guidingSpecializations: ["Heritage walks"],
      serviceAreas: ["Karen", "Nairobi CBD"],
      experienceSummary: "Synthetic experience summary.",
      verificationStatus: options.verified === false ? "PENDING" : "VERIFIED",
      verifiedAt: options.verified === false ? null : verifiedAt,
    },
  });
  if (options.photo) {
    const photo = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: user.id,
        storageKey: randomUUID().replaceAll("-", "").padEnd(64, "a").slice(0, 64),
        mimeType: "image/webp",
        byteSize: 100,
        width: 32,
        height: 32,
        reviewStatus: "APPROVED",
      },
    });
    generatedPhotoIds.push(photo.id);
    await prisma.guideProfile.update({
      where: { userId: user.id },
      data: { publicPhotoAssetId: photo.id },
    });
  }
  return { id: user.id, verifiedAt } satisfies GuideFixture;
}

async function createCategory(active = true) {
  const category = await prisma.category.create({
    data: {
      slug: `public-service-${randomUUID()}`,
      name: "Synthetic service category",
      isActive: active,
    },
  });
  generatedCategoryIds.push(category.id);
  return category;
}

async function createAttraction(
  categoryId: string,
  status: "PUBLISHED" | "DRAFT" = "PUBLISHED",
  location: { locationName?: string; address?: string } = {},
) {
  const attraction = await prisma.attraction.create({
    data: {
      slug: `public-service-${randomUUID()}`,
      name: `Synthetic public venue ${randomUUID().slice(0, 6)}`,
      description: "Synthetic attraction used only for isolated integration tests.",
      ...(location.locationName !== undefined ? { locationName: location.locationName } : {}),
      ...(location.address !== undefined ? { address: location.address } : {}),
      categoryId,
      status,
      publishedAt: status === "PUBLISHED" ? new Date() : null,
    },
  });
  generatedAttractionIds.push(attraction.id);
  return attraction;
}

async function createService(
  guide: GuideFixture,
  options: {
    status?: "DRAFT" | "PENDING" | "PUBLISHED" | "REJECTED" | "SUSPENDED" | "ARCHIVED";
    title?: string;
    description?: string;
    serviceArea?: string | null;
    languages?: string[];
    price?: string | null;
    attractionId?: string | null;
    revision?: number;
    submittedRevision?: number | null;
    approvedGuideVerifiedAt?: Date | null;
  } = {},
) {
  const status = options.status ?? "PUBLISHED";
  const revision = options.revision ?? 1;
  const service = await prisma.guideService.create({
    data: {
      guideUserId: guide.id,
      title: options.title ?? `Nairobi heritage walk ${randomUUID().slice(0, 6)}`,
      description:
        options.description ?? "A synthetic guided walk through Nairobi history and local stories.",
      serviceArea: options.serviceArea === undefined ? "Nairobi CBD" : options.serviceArea,
      durationMinutes: 180,
      price: options.price === undefined ? "2500.00" : options.price,
      currency: "KES",
      languages: options.languages ?? ["English", "Kiswahili"],
      availabilityDescription: "General information only; no live slot data.",
      attractionId: options.attractionId ?? null,
      status,
      revision,
      submittedRevision:
        options.submittedRevision === undefined
          ? status === "PUBLISHED" || status === "PENDING"
            ? revision
            : null
          : options.submittedRevision,
      submittedAt: status === "PUBLISHED" || status === "PENDING" ? new Date() : null,
      publishedAt: status === "PUBLISHED" ? new Date() : null,
      approvedGuideVerifiedAt:
        status === "PUBLISHED" ? (options.approvedGuideVerifiedAt ?? guide.verifiedAt) : null,
      applicantFeedback: "Private applicant feedback must not be public.",
      privateReviewNote: "Private reviewer note must not be public.",
    },
  });
  generatedServiceIds.push(service.id);
  return service;
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated public guide service test database.");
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
  if (generatedPhotoIds.length > 0) {
    await prisma.guideProfile.updateMany({
      where: { publicPhotoAssetId: { in: generatedPhotoIds } },
      data: { publicPhotoAssetId: null },
    });
    await prisma.guideProfilePhotoAsset.deleteMany({ where: { id: { in: generatedPhotoIds } } });
    generatedPhotoIds.length = 0;
  }
  if (generatedUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: generatedUserIds } } });
    generatedUserIds.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("public guide service discovery", () => {
  it("lists only currently eligible published services and strips private fields", async () => {
    const guide = await createGuide({ photo: true });
    const activeCategory = await createCategory();
    const publishedAttraction = await createAttraction(activeCategory.id);
    const eligible = await createService(guide, {
      title: "Nairobi verified heritage walk",
      attractionId: publishedAttraction.id,
    });
    const ineligibleStatuses = ["DRAFT", "PENDING", "REJECTED", "SUSPENDED", "ARCHIVED"] as const;
    for (const status of ineligibleStatuses) await createService(guide, { status });

    const inactiveGuide = await createGuide({ active: false });
    await createService(inactiveGuide);
    const unverifiedGuide = await createGuide({ verified: false });
    await createService(unverifiedGuide);
    const changedVerification = await createService(guide, {
      title: "Changed verification snapshot",
      approvedGuideVerifiedAt: new Date("2026-11-19T12:00:00.000Z"),
    });
    const changedRevision = await createService(guide, {
      title: "Changed submitted revision",
      revision: 2,
      submittedRevision: 1,
    });
    const inactiveCategory = await createCategory(false);
    const inactiveCategoryAttraction = await createAttraction(inactiveCategory.id);
    await createService(guide, {
      title: "Inactive category venue service",
      attractionId: inactiveCategoryAttraction.id,
    });
    const unpublishedAttraction = await createAttraction(activeCategory.id, "DRAFT");
    await createService(guide, {
      title: "Unpublished venue service",
      attractionId: unpublishedAttraction.id,
    });

    expect(eligible.status).toBe("PUBLISHED");
    expect(changedVerification.status).toBe("PUBLISHED");
    expect(changedRevision.status).toBe("PUBLISHED");
    const response = await request(app)
      .get(
        "/api/v1/guide-services?q=verified%20heritage&language=English&serviceArea=Nairobi%20CBD",
      )
      .expect(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body.services).toHaveLength(1);
    expect(response.body.services[0].id).toBe(eligible.id);
    expect(response.body.services[0].attraction).toMatchObject({
      id: publishedAttraction.id,
      slug: publishedAttraction.slug,
      name: publishedAttraction.name,
    });
    expect(response.body.services[0].guide).toMatchObject({
      id: guide.id,
      isVerified: true,
      profilePhotoUrl: `/api/v1/guides/${guide.id}/profile-photo`,
    });
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toMatch(
      /"(?:privateReviewNote|applicantFeedback|reviewedByUserId|storageKey|phone|email|passwordHash|history)"\s*:/i,
    );
    expect(response.body.services[0].price).toBe("2500.00");
  });

  it("supports server-side pagination, search, filters and deterministic sorting", async () => {
    const guide = await createGuide();
    const category = await createCategory();
    const attraction = await createAttraction(category.id);
    const first = await createService(guide, {
      title: "A low-cost museum walk",
      price: "1000.00",
      languages: ["English"],
      serviceArea: "Museum Hill",
      attractionId: attraction.id,
    });
    const second = await createService(guide, {
      title: "B cultural city walk",
      price: "3500.00",
      languages: ["Kiswahili"],
      serviceArea: "Nairobi CBD",
    });
    await createService(guide, { title: "C open city walk", price: null });

    const pageOne = await request(app)
      .get("/api/v1/guide-services?page=1&pageSize=2&sort=price-asc")
      .expect(200);
    const pageTwo = await request(app)
      .get("/api/v1/guide-services?page=2&pageSize=2&sort=price-asc")
      .expect(200);
    const filtered = await request(app)
      .get(
        `/api/v1/guide-services?attractionId=${attraction.id}&attraction=Synthetic&serviceArea=Hill`,
      )
      .expect(200);
    const invalidFilter = await request(app)
      .get("/api/v1/guide-services?pageSize=100&status=PUBLISHED")
      .expect(400);

    expect(pageOne.body.services.map((service: { id: string }) => service.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(pageTwo.body.services.map((service: { title: string }) => service.title)).toEqual([
      "C open city walk",
    ]);
    expect(pageOne.body.pagination).toMatchObject({
      page: 1,
      pageSize: 2,
      totalItems: 3,
      totalPages: 2,
    });
    expect(pageTwo.body.pagination.page).toBe(2);
    expect(filtered.body.services).toHaveLength(1);
    expect(filtered.body.services[0].id).toBe(first.id);
    expect(invalidFilter.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("filters by an active attraction category and matches service area or linked venue location", async () => {
    const guide = await createGuide();
    const museumCategory = await createCategory();
    const gardenCategory = await createCategory();
    const inactiveCategory = await createCategory(false);
    const museum = await createAttraction(museumCategory.id, "PUBLISHED", {
      locationName: "Museum Hill",
      address: "Museum Hill Road, Nairobi",
    });
    const garden = await createAttraction(gardenCategory.id, "PUBLISHED", {
      locationName: "Karura Forest",
      address: "Limuru Road, Nairobi",
    });
    const inactiveVenue = await createAttraction(inactiveCategory.id, "PUBLISHED", {
      locationName: "Inactive test venue",
    });
    const museumService = await createService(guide, {
      title: "Museum-linked synthetic experience",
      serviceArea: null,
      attractionId: museum.id,
    });
    const gardenService = await createService(guide, {
      title: "Garden-linked synthetic experience",
      serviceArea: null,
      attractionId: garden.id,
    });
    const standalone = await createService(guide, {
      title: "Standalone synthetic experience",
      serviceArea: "Nairobi CBD",
      attractionId: null,
    });
    const standaloneAreaMatch = await createService(guide, {
      title: "Standalone area-matched synthetic experience",
      serviceArea: "Museum Hill",
      attractionId: null,
    });
    await createService(guide, {
      title: "Inactive category synthetic experience",
      attractionId: inactiveVenue.id,
    });

    const byMuseumCategory = await request(app)
      .get(`/api/v1/guide-services?categoryId=${museumCategory.id}`)
      .expect(200);
    const byGardenCategory = await request(app)
      .get(`/api/v1/guide-services?categoryId=${gardenCategory.id}`)
      .expect(200);
    const byInactiveCategory = await request(app)
      .get(`/api/v1/guide-services?categoryId=${inactiveCategory.id}`)
      .expect(200);
    const byVenueArea = await request(app)
      .get(`/api/v1/guide-services?serviceArea=Museum%20Hill`)
      .expect(200);
    const combined = await request(app)
      .get(
        `/api/v1/guide-services?categoryId=${museumCategory.id}&guideId=${guide.id}&attractionId=${museum.id}&serviceArea=Hill`,
      )
      .expect(200);

    expect(byMuseumCategory.body.services.map((item: { id: string }) => item.id)).toEqual([
      museumService.id,
    ]);
    expect(byGardenCategory.body.services.map((item: { id: string }) => item.id)).toEqual([
      gardenService.id,
    ]);
    expect(byInactiveCategory.body.services).toEqual([]);
    expect(byVenueArea.body.services.map((item: { id: string }) => item.id)).toContain(
      museumService.id,
    );
    expect(byVenueArea.body.services.map((item: { id: string }) => item.id)).toContain(
      standaloneAreaMatch.id,
    );
    expect(byVenueArea.body.services.map((item: { id: string }) => item.id)).not.toContain(
      standalone.id,
    );
    expect(combined.body.services.map((item: { id: string }) => item.id)).toEqual([
      museumService.id,
    ]);
  });

  it("filters public experiences to one guide without exposing that guide's ineligible services", async () => {
    const selectedGuide = await createGuide();
    const otherGuide = await createGuide();
    const selected = await createService(selectedGuide, { title: "Selected guide experience" });
    await createService(selectedGuide, { title: "Selected guide draft", status: "DRAFT" });
    await createService(otherGuide, { title: "Another guide experience" });

    const response = await request(app)
      .get(`/api/v1/guide-services?guideId=${selectedGuide.id}&pageSize=3`)
      .expect(200);
    const invalidGuideId = await request(app)
      .get("/api/v1/guide-services?guideId=not-a-uuid")
      .expect(400);

    expect(response.body.services).toHaveLength(1);
    expect(response.body.services[0].id).toBe(selected.id);
    expect(response.body.services[0].guide.id).toBe(selectedGuide.id);
    expect(invalidGuideId.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("hides edited revisions, deactivated accounts and unavailable detail IDs behind generic 404s", async () => {
    const guide = await createGuide();
    const service = await createService(guide, { title: "Visible until a guide edit" });
    await prisma.guideService.update({ where: { id: service.id }, data: { revision: 2 } });
    const staleRevision = await request(app)
      .get(`/api/v1/guide-services/${service.id}`)
      .expect(404);
    expect(staleRevision.body.error).toEqual({
      code: "SERVICE_NOT_FOUND",
      message: "This service is not available.",
    });

    const currentService = await createService(guide, { title: "Active profile listing" });
    await prisma.user.update({ where: { id: guide.id }, data: { isActive: false } });
    expect((await request(app).get(`/api/v1/guide-services/${currentService.id}`)).status).toBe(
      404,
    );
    expect((await request(app).get(`/api/v1/guide-services/${randomUUID()}`)).status).toBe(404);
    expect((await request(app).get("/api/v1/guide-services/not-a-uuid")).status).toBe(404);
  });
});
