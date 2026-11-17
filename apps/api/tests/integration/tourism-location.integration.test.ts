import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createAccessToken } from "../../src/auth/token.ts";
import { hashPassword } from "../../src/auth/password.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
if (
  process.env.NODE_ENV !== "test" ||
  databaseUrl.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)
) {
  throw new Error("Tourism location integration tests require local naitour_test.");
}

const categoryIds: string[] = [];
const attractionIds: string[] = [];
const activityIds: string[] = [];
const userIds: string[] = [];
let baseline: {
  attractions: unknown;
  activities: unknown;
  categories: unknown;
  attractionSources: unknown;
  activitySources: unknown;
  users: unknown;
  touristProfiles: unknown;
  guideProfiles: unknown;
} | null = null;

function uniqueSlug(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

async function createCategory() {
  const category = await prisma.category.create({
    data: { name: "Location test category", slug: uniqueSlug("location-test"), isActive: true },
  });
  categoryIds.push(category.id);
  return category;
}

async function snapshotBaseline() {
  const [
    attractions,
    activities,
    categories,
    attractionSources,
    activitySources,
    users,
    touristProfiles,
    guideProfiles,
  ] = await Promise.all([
    prisma.attraction.findMany({
      orderBy: { slug: "asc" },
      select: { id: true, slug: true, categoryId: true, status: true, publishedAt: true },
    }),
    prisma.activity.findMany({
      orderBy: { slug: "asc" },
      select: { id: true, slug: true, categoryId: true, status: true, publishedAt: true },
    }),
    prisma.category.findMany({
      orderBy: { slug: "asc" },
      select: { id: true, slug: true, isActive: true },
    }),
    prisma.attractionSource.findMany({
      orderBy: { id: "asc" },
      select: { id: true, attractionId: true, sourceUrl: true, publisher: true, verifiedAt: true },
    }),
    prisma.activitySource.findMany({
      orderBy: { id: "asc" },
      select: { id: true, activityId: true, sourceUrl: true, publisher: true, verifiedAt: true },
    }),
    prisma.user.findMany({
      orderBy: { id: "asc" },
      select: { id: true, role: true, isActive: true, createdAt: true, updatedAt: true },
    }),
    prisma.touristProfile.findMany({
      orderBy: { userId: "asc" },
      select: { userId: true, displayName: true, phone: true, createdAt: true, updatedAt: true },
    }),
    prisma.guideProfile.findMany({
      orderBy: { userId: "asc" },
      select: { userId: true, displayName: true, phone: true, createdAt: true, updatedAt: true },
    }),
  ]);
  return {
    attractions,
    activities,
    categories,
    attractionSources,
    activitySources,
    users,
    touristProfiles,
    guideProfiles,
  };
}

async function createAdminToken() {
  const user = await prisma.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      passwordHash: await hashPassword("location-integration-password-2026"),
      role: "ADMIN",
    },
  });
  userIds.push(user.id);
  return createAccessToken({ id: user.id, role: user.role });
}

beforeAll(async () => {
  await prisma.$connect();
  const identity = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  if (identity[0]?.database_name !== "naitour_test") {
    throw new Error("Tourism location integration tests connected outside naitour_test.");
  }
  baseline = await snapshotBaseline();
});

afterEach(async () => {
  if (activityIds.length) {
    await prisma.activity.deleteMany({ where: { id: { in: [...activityIds] } } });
    activityIds.length = 0;
  }
  if (attractionIds.length) {
    await prisma.attraction.deleteMany({ where: { id: { in: [...attractionIds] } } });
    attractionIds.length = 0;
  }
  if (categoryIds.length) {
    await prisma.category.deleteMany({ where: { id: { in: [...categoryIds] } } });
    categoryIds.length = 0;
  }
  if (userIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: [...userIds] } } });
    userIds.length = 0;
  }
});

afterAll(async () => {
  if (baseline) expect(await snapshotBaseline()).toEqual(baseline);
  await prisma.$disconnect();
});

describe("tourism location filtering and venue relationships", () => {
  it("matches approved attraction area, address and visitor access with apostrophe variants", async () => {
    const category = await createCategory();
    const langata = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("langata-attraction"),
        name: "Location test wildlife site",
        description: "A controlled integration fixture.",
        categoryId: category.id,
        locationName: "Lang'ata, Nairobi",
        address: "Nyumbi Road, off Duma Road",
        visitorAccessInformation: "Lang'ata Road route information.",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    attractionIds.push(langata.id);

    const karen = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("karen-attraction"),
        name: "Location test museum in Karen",
        description: "A controlled integration fixture.",
        categoryId: category.id,
        locationName: "Karen, Nairobi",
        address: "Karen Road",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    attractionIds.push(karen.id);

    const museumHill = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("museum-hill-attraction"),
        name: "Location test museum on Museum Hill",
        description: "A controlled integration fixture.",
        categoryId: category.id,
        locationName: "Museum Hill, Nairobi",
        address: "Museum Hill Road",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    attractionIds.push(museumHill.id);

    const arboretum = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("arboretum-attraction"),
        name: "Location test arboretum",
        description: "A controlled integration fixture.",
        categoryId: category.id,
        locationName: "Nairobi Arboretum, Nairobi",
        address: "State House Road and Arboretum Drive",
        visitorAccessInformation: "The lower gate is in Kileleshwa.",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    attractionIds.push(arboretum.id);

    const curlyApostrophe = String.fromCharCode(0x2019);
    for (const query of ["Langata", "Lang'ata", `Lang${curlyApostrophe}ata`, "LANGATA"]) {
      const response = await request(app).get(
        `/api/v1/attractions?location=${encodeURIComponent(query)}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { id: string }) => item.id)).toContain(langata.id);
    }

    const addressMatch = await request(app).get(
      `/api/v1/attractions?location=${encodeURIComponent("Nyumbi Road")}`,
    );
    expect(addressMatch.status).toBe(200);
    expect(addressMatch.body.items.map((item: { id: string }) => item.id)).toContain(langata.id);

    const visitorAccessMatch = await request(app).get(
      `/api/v1/attractions?location=${encodeURIComponent("Langata Road")}`,
    );
    expect(visitorAccessMatch.status).toBe(200);
    expect(visitorAccessMatch.body.items.map((item: { id: string }) => item.id)).toContain(
      langata.id,
    );

    const detail = await request(app).get(`/api/v1/attractions/${langata.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.attraction.visitorAccessInformation).toBe(
      "Lang'ata Road route information.",
    );

    for (const [query, expectedId] of [
      ["karen", karen.id],
      ["museum hill", museumHill.id],
      ["Kileleshwa", arboretum.id],
    ]) {
      const response = await request(app).get(
        `/api/v1/attractions?location=${encodeURIComponent(query)}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { id: string }) => item.id)).toContain(expectedId);
    }

    const noMatch = await request(app).get("/api/v1/attractions?location=UnsupportedPlace");
    expect(noMatch.status).toBe(200);
    expect(noMatch.body.items).toHaveLength(0);

    const wildcard = await request(app).get("/api/v1/attractions?location=%25");
    expect(wildcard.status).toBe(200);
    expect(wildcard.body.items).toHaveLength(0);
  });

  it("searches activity venue area/address, returns inherited location and keeps standalone locations", async () => {
    const category = await createCategory();
    const karura = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("karura-venue"),
        name: "Location test forest",
        description: "A controlled integration fixture.",
        categoryId: category.id,
        locationName: "Northern Nairobi",
        address: "Limuru Road, Kiambu Road, and Thigiri Lane",
        visitorAccessInformation: "Gate C on Kiambu Road; Gate F on Thigiri Lane.",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    attractionIds.push(karura.id);

    const adminToken = await createAdminToken();
    const created = await request(app)
      .post("/api/v1/admin/activities")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        slug: uniqueSlug("linked-karura-activity"),
        name: "Location test forest activity",
        description: "A controlled integration fixture.",
        categoryId: category.id,
        attractionId: karura.id,
        locationName: null,
        meetingPoint: null,
        status: "PUBLISHED",
      });
    expect(created.status).toBe(201);
    const linkedActivityId = created.body.activity.id as string;
    const linkedSlug = created.body.activity.slug as string;
    activityIds.push(linkedActivityId);
    expect(created.body.activity.attractionId).toBe(karura.id);

    for (const query of ["northern nairobi", "Kiambu Road", "Thigiri Lane", "Gate F"]) {
      const response = await request(app).get(
        `/api/v1/activities?location=${encodeURIComponent(query)}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { id: string }) => item.id)).toContain(
        linkedActivityId,
      );
    }

    const detail = await request(app).get(`/api/v1/activities/${linkedSlug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.activity).toMatchObject({
      locationName: "Northern Nairobi",
      address: "Limuru Road, Kiambu Road, and Thigiri Lane",
      venue: { id: karura.id, name: "Location test forest" },
      visitorAccessInformation: "Gate C on Kiambu Road; Gate F on Thigiri Lane.",
    });

    const standalone = await prisma.activity.create({
      data: {
        slug: uniqueSlug("standalone-activity"),
        name: "Standalone location activity",
        description: "A controlled integration fixture.",
        categoryId: category.id,
        locationName: "Lang'ata, Nairobi",
        meetingPoint: "Nyumbi Road",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    activityIds.push(standalone.id);
    for (const query of ["Langata", "LANGATA", "Nyumbi Road"]) {
      const standaloneResults = await request(app).get(
        `/api/v1/activities?location=${encodeURIComponent(query)}`,
      );
      expect(standaloneResults.status).toBe(200);
      expect(standaloneResults.body.items.map((item: { id: string }) => item.id)).toContain(
        standalone.id,
      );
    }
  });

  it("restricts deleting a venue while an activity references it", async () => {
    const category = await createCategory();
    const venue = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("restricted-venue"),
        name: "Restricted venue fixture",
        description: "A controlled referential integrity test.",
        categoryId: category.id,
      },
    });
    attractionIds.push(venue.id);
    const activity = await prisma.activity.create({
      data: {
        slug: uniqueSlug("restricted-venue-activity"),
        name: "Restricted venue activity",
        description: "A controlled referential integrity test.",
        categoryId: category.id,
        attractionId: venue.id,
      },
    });
    activityIds.push(activity.id);

    await expect(prisma.attraction.delete({ where: { id: venue.id } })).rejects.toThrow();
    expect(await prisma.activity.findUnique({ where: { id: activity.id } })).not.toBeNull();
  });

  it("preserves updatedAt when applying location-only Prisma updates", async () => {
    const category = await createCategory();
    const attraction = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("timestamp-venue"),
        name: "Timestamp preservation venue",
        description: "A controlled timestamp test fixture.",
        categoryId: category.id,
      },
    });
    attractionIds.push(attraction.id);
    const activity = await prisma.activity.create({
      data: {
        slug: uniqueSlug("timestamp-activity"),
        name: "Timestamp preservation activity",
        description: "A controlled timestamp test fixture.",
        categoryId: category.id,
      },
    });
    activityIds.push(activity.id);

    const preservedAt = new Date("2026-01-01T00:00:00.000Z");
    await prisma.attraction.update({
      where: { id: attraction.id },
      data: { updatedAt: preservedAt },
    });
    await prisma.activity.update({ where: { id: activity.id }, data: { updatedAt: preservedAt } });

    await prisma.attraction.update({
      where: { id: attraction.id },
      data: { locationName: "Karen, Nairobi", address: "Karen Road", updatedAt: preservedAt },
    });
    await prisma.activity.update({
      where: { id: activity.id },
      data: {
        locationName: null,
        meetingPoint: null,
        attraction: { connect: { id: attraction.id } },
        updatedAt: preservedAt,
      },
    });

    const [updatedAttraction, updatedActivity] = await Promise.all([
      prisma.attraction.findUniqueOrThrow({ where: { id: attraction.id } }),
      prisma.activity.findUniqueOrThrow({ where: { id: activity.id } }),
    ]);
    expect(updatedAttraction).toMatchObject({
      locationName: "Karen, Nairobi",
      address: "Karen Road",
      updatedAt: preservedAt,
    });
    expect(updatedActivity).toMatchObject({
      locationName: null,
      meetingPoint: null,
      attractionId: attraction.id,
      updatedAt: preservedAt,
    });
  });

  it("keeps imported draft tourism records hidden from public detail endpoints", async () => {
    const attractionSlugs = [
      "nairobi-national-park",
      "nairobi-safari-walk",
      "nairobi-animal-orphanage",
      "nairobi-national-museum",
      "nairobi-gallery",
      "karen-blixen-museum",
      "nairobi-arboretum",
      "karura-forest",
      "giraffe-centre",
      "sheldrick-wildlife-trust-nairobi-nursery",
    ];
    const activitySlugs = [
      "nairobi-national-park-game-drive",
      "nairobi-animal-orphanage-guided-education-visit",
      "nairobi-arboretum-self-guided-tree-walk",
      "karura-forest-walking-jogging",
      "karura-forest-trail-biking",
      "karura-forest-birdwatching",
      "karen-blixen-museum-guided-tour",
      "giraffe-centre-conservation-learning-visit",
      "sheldrick-nairobi-nursery-prebooked-visit",
    ];

    for (const slug of attractionSlugs) {
      expect((await prisma.attraction.findUnique({ where: { slug } }))?.status).toBe("DRAFT");
      expect((await request(app).get(`/api/v1/attractions/${slug}`)).status).toBe(404);
    }
    for (const slug of activitySlugs) {
      expect((await prisma.activity.findUnique({ where: { slug } }))?.status).toBe("DRAFT");
      expect((await request(app).get(`/api/v1/activities/${slug}`)).status).toBe(404);
    }

    const [attractions, activities, categories] = await Promise.all([
      request(app).get("/api/v1/attractions"),
      request(app).get("/api/v1/activities"),
      request(app).get("/api/v1/categories"),
    ]);
    expect(attractions.body.items).toHaveLength(0);
    expect(activities.body.items).toHaveLength(0);
    expect(categories.body.categories).toHaveLength(0);
  });
});
