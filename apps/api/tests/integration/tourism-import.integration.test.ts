import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { env } from "../../src/config/env.ts";
import { createAccessToken } from "../../src/auth/token.ts";
import { hashPassword } from "../../src/auth/password.ts";
import { prisma } from "../../src/db/prisma.ts";
import { importTourismContent } from "../../src/scripts/tourism-import-core.ts";
import { tourismContentManifest } from "../../src/scripts/tourism-content.ts";
import { app } from "../../src/app.ts";

const databaseUrl = new URL(env.DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  databaseUrl.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)
) {
  throw new Error("Tourism import integration tests require the local naitour_test database.");
}

const createdTestUserIds: string[] = [];
let adminToken: string | undefined;

beforeAll(async () => {
  try {
    await prisma.$connect();
    const [database] = await prisma.$queryRaw<{ database_name: string }[]>`
      SELECT current_database() AS database_name
    `;
    if (database?.database_name !== "naitour_test") {
      throw new Error("Unexpected test database.");
    }
    const tourist = await prisma.user.create({
      data: {
        email: `tourism-import-tourist-${randomUUID()}@example.test`,
        passwordHash: await hashPassword("isolated-tourism-test-password"),
        role: "TOURIST",
        touristProfile: { create: { displayName: "Tourism import test tourist" } },
      },
    });
    createdTestUserIds.push(tourist.id);
    const guide = await prisma.user.create({
      data: {
        email: `tourism-import-guide-${randomUUID()}@example.test`,
        passwordHash: await hashPassword("isolated-tourism-test-password"),
        role: "GUIDE",
        guideProfile: { create: { displayName: "Tourism import test guide" } },
      },
    });
    createdTestUserIds.push(guide.id);
  } catch {
    throw new Error("Could not connect to the isolated tourism import test database.");
  }
});

afterAll(async () => {
  if (createdTestUserIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: [...createdTestUserIds] } } });
    createdTestUserIds.length = 0;
  }
  await prisma.$disconnect();
});

async function getAdminToken() {
  if (adminToken) return adminToken;
  const admin = await prisma.user.create({
    data: {
      email: `tourism-import-${randomUUID()}@example.test`,
      passwordHash: await hashPassword("isolated-tourism-test-password"),
      role: "ADMIN",
    },
  });
  createdTestUserIds.push(admin.id);
  adminToken = await createAccessToken({ id: admin.id, role: admin.role });
  return adminToken;
}

describe("tourism content import integration", () => {
  it("creates sourced drafts, reruns without overwrites, and keeps them private", async () => {
    const usersBefore = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        touristProfile: {
          select: { displayName: true, phone: true, createdAt: true, updatedAt: true },
        },
        guideProfile: {
          select: { displayName: true, bio: true, phone: true, createdAt: true, updatedAt: true },
        },
      },
    });
    const categorySlugs = tourismContentManifest.categories.map((item) => item.slug);
    const attractionSlugs = tourismContentManifest.attractions.map((item) => item.slug);
    const activitySlugs = tourismContentManifest.activities.map((item) => item.slug);
    const categorySlugsBefore = new Set(
      (
        await prisma.category.findMany({
          where: { slug: { in: categorySlugs } },
          select: { slug: true },
        })
      ).map((item) => item.slug),
    );
    const attractionSlugsBefore = new Set(
      (
        await prisma.attraction.findMany({
          where: { slug: { in: attractionSlugs } },
          select: { slug: true },
        })
      ).map((item) => item.slug),
    );
    const activitySlugsBefore = new Set(
      (
        await prisma.activity.findMany({
          where: { slug: { in: activitySlugs } },
          select: { slug: true },
        })
      ).map((item) => item.slug),
    );

    const firstRun = await importTourismContent(prisma, { apply: true });
    expect(firstRun.dryRun).toBe(false);
    expect(firstRun.conflicts).toEqual([]);
    expect(firstRun.categories.created + firstRun.categories.existing).toBe(categorySlugs.length);
    expect(firstRun.attractions.created + firstRun.attractions.existing).toBe(
      attractionSlugs.length,
    );
    expect(firstRun.activities.created + firstRun.activities.existing).toBe(activitySlugs.length);
    expect(firstRun.categories.created).toBe(categorySlugs.length - categorySlugsBefore.size);
    expect(firstRun.attractions.created).toBe(attractionSlugs.length - attractionSlugsBefore.size);
    expect(firstRun.activities.created).toBe(activitySlugs.length - activitySlugsBefore.size);
    const expectedSourcesCreated =
      tourismContentManifest.attractions
        .filter((item) => !attractionSlugsBefore.has(item.slug))
        .reduce((count, item) => count + item.sources.length, 0) +
      tourismContentManifest.activities
        .filter((item) => !activitySlugsBefore.has(item.slug))
        .reduce((count, item) => count + item.sources.length, 0);
    expect(firstRun.sources.created).toBe(expectedSourcesCreated);

    const categories = await prisma.category.findMany({
      where: { slug: { in: categorySlugs } },
      select: { id: true, slug: true, isActive: true },
    });
    expect(categories).toHaveLength(categorySlugs.length);
    expect(
      categories
        .filter((category) => !categorySlugsBefore.has(category.slug))
        .every((category) => category.isActive === false),
    ).toBe(true);

    const attractions = await prisma.attraction.findMany({
      where: { slug: { in: attractionSlugs } },
      include: { category: true, sources: true },
      orderBy: { slug: "asc" },
    });
    const activities = await prisma.activity.findMany({
      where: { slug: { in: activitySlugs } },
      include: { category: true, sources: true },
      orderBy: { slug: "asc" },
    });
    expect(attractions).toHaveLength(attractionSlugs.length);
    expect(activities).toHaveLength(activitySlugs.length);
    for (const attraction of attractions) {
      const seed = tourismContentManifest.attractions.find(
        (item) => item.slug === attraction.slug,
      )!;
      expect(attraction.category.slug).toBe(seed.categorySlug);
      expect(attraction.status).toBe("DRAFT");
      expect(attraction.publishedAt).toBeNull();
      expect(attraction.entryFee).toBeNull();
      expect(attraction.operatingHours).toBeNull();
      expect(attraction.imageReferences).toEqual([]);
      expect(attraction.sources).toHaveLength(seed.sources.length);
      for (const expectedSource of seed.sources) {
        const actualSource = attraction.sources.find(
          (item) => item.sourceUrl === expectedSource.url,
        );
        expect(actualSource?.publisher).toBe(expectedSource.publisher);
        expect(actualSource?.verifiedAt.toISOString().slice(0, 10)).toBe(expectedSource.verifiedAt);
        expect(actualSource?.supportedFacts).toEqual(expectedSource.supportedFacts);
      }
    }
    for (const activity of activities) {
      const seed = tourismContentManifest.activities.find((item) => item.slug === activity.slug)!;
      expect(activity.category.slug).toBe(seed.categorySlug);
      expect(activity.status).toBe("DRAFT");
      expect(activity.publishedAt).toBeNull();
      expect(activity.price).toBeNull();
      expect(activity.durationMinutes).toBeNull();
      expect(activity.imageReferences).toEqual([]);
      expect(activity.sources).toHaveLength(seed.sources.length);
      for (const expectedSource of seed.sources) {
        const actualSource = activity.sources.find((item) => item.sourceUrl === expectedSource.url);
        expect(actualSource?.publisher).toBe(expectedSource.publisher);
        expect(actualSource?.verifiedAt.toISOString().slice(0, 10)).toBe(expectedSource.verifiedAt);
        expect(actualSource?.supportedFacts).toEqual(expectedSource.supportedFacts);
      }
    }
    expect(
      attractions.reduce((count, attraction) => count + attraction.sources.length, 0) +
        activities.reduce((count, activity) => count + activity.sources.length, 0),
    ).toBe(19);

    const userIdsBefore = usersBefore.map((user) => user.id);
    const usersAfter = userIdsBefore.length
      ? await prisma.user.findMany({
          where: { id: { in: userIdsBefore } },
          select: {
            id: true,
            email: true,
            passwordHash: true,
            role: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
            touristProfile: {
              select: { displayName: true, phone: true, createdAt: true, updatedAt: true },
            },
            guideProfile: {
              select: {
                displayName: true,
                bio: true,
                phone: true,
                createdAt: true,
                updatedAt: true,
              },
            },
          },
          orderBy: { id: "asc" },
        })
      : [];
    const userRecordsUnchanged =
      JSON.stringify(usersAfter) ===
      JSON.stringify([...usersBefore].sort((left, right) => left.id.localeCompare(right.id)));
    expect(userRecordsUnchanged).toBe(true);

    const snapshotBeforeSecondRun = JSON.stringify(
      await Promise.all([
        prisma.category.findMany({
          where: { slug: { in: categorySlugs } },
          orderBy: { slug: "asc" },
        }),
        prisma.attraction.findMany({
          where: { slug: { in: attractionSlugs } },
          include: { sources: true },
          orderBy: { slug: "asc" },
        }),
        prisma.activity.findMany({
          where: { slug: { in: activitySlugs } },
          include: { sources: true },
          orderBy: { slug: "asc" },
        }),
      ]),
    );
    const secondRun = await importTourismContent(prisma, { apply: true });
    expect(secondRun.conflicts).toEqual([]);
    expect(secondRun.categories.created).toBe(0);
    expect(secondRun.attractions.created).toBe(0);
    expect(secondRun.activities.created).toBe(0);
    expect(secondRun.sources.created).toBe(0);
    expect(secondRun.categories.existing).toBe(categorySlugs.length);
    expect(secondRun.attractions.existing).toBe(attractionSlugs.length);
    expect(secondRun.activities.existing).toBe(activitySlugs.length);
    const snapshotAfterSecondRun = JSON.stringify(
      await Promise.all([
        prisma.category.findMany({
          where: { slug: { in: categorySlugs } },
          orderBy: { slug: "asc" },
        }),
        prisma.attraction.findMany({
          where: { slug: { in: attractionSlugs } },
          include: { sources: true },
          orderBy: { slug: "asc" },
        }),
        prisma.activity.findMany({
          where: { slug: { in: activitySlugs } },
          include: { sources: true },
          orderBy: { slug: "asc" },
        }),
      ]),
    );
    expect(snapshotAfterSecondRun === snapshotBeforeSecondRun).toBe(true);

    const publicCategories = await request(app).get("/api/v1/categories");
    const publicAttractions = await request(app).get("/api/v1/attractions?q=Nairobi");
    const publicActivities = await request(app).get("/api/v1/activities?q=Nairobi");
    expect(publicCategories.status).toBe(200);
    expect(publicAttractions.status).toBe(200);
    expect(publicActivities.status).toBe(200);
    const inactiveCategorySlugs = categories
      .filter((category) => !category.isActive)
      .map((category) => category.slug);
    expect(
      publicCategories.body.categories.some((item: { slug: string }) =>
        inactiveCategorySlugs.includes(item.slug),
      ),
    ).toBe(false);
    expect(
      publicAttractions.body.items.some((item: { slug: string }) =>
        attractionSlugs.includes(item.slug),
      ),
    ).toBe(false);
    expect(
      publicActivities.body.items.some((item: { slug: string }) =>
        activitySlugs.includes(item.slug),
      ),
    ).toBe(false);
    expect((await request(app).get("/api/v1/attractions/nairobi-national-park")).status).toBe(404);
    expect((await request(app).get("/api/v1/activities/karura-forest-trail-biking")).status).toBe(
      404,
    );

    const unauthorized = await request(app).get("/api/v1/admin/attractions?status=DRAFT");
    expect(unauthorized.status).toBe(401);
    const token = await getAdminToken();
    const adminAttractions = await request(app)
      .get("/api/v1/admin/attractions")
      .query({ status: "DRAFT", q: "Nairobi National Museum" })
      .set("Authorization", `Bearer ${token}`);
    expect(adminAttractions.status).toBe(200);
    expect(adminAttractions.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          slug: "nairobi-national-museum",
          sources: expect.arrayContaining([
            expect.objectContaining({
              publisher: "National Museums of Kenya",
              verifiedAt: expect.any(String),
              supportedFacts: expect.arrayContaining(["attraction identity"]),
            }),
          ]),
        }),
      ]),
    );
    const adminActivities = await request(app)
      .get("/api/v1/admin/activities")
      .query({ status: "DRAFT", q: "Karura Forest Trail Biking" })
      .set("Authorization", `Bearer ${token}`);
    expect(adminActivities.status).toBe(200);
    expect(adminActivities.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          slug: "karura-forest-trail-biking",
          sources: expect.arrayContaining([
            expect.objectContaining({ publisher: "Friends of Karura Forest" }),
          ]),
        }),
      ]),
    );
  });

  it("enforces unique source references and content foreign keys", async () => {
    const attraction = await prisma.attraction.findUniqueOrThrow({
      where: { slug: "nairobi-national-museum" },
      include: { sources: true },
    });
    const source = attraction.sources[0]!;
    await expect(
      prisma.attractionSource.create({
        data: {
          attractionId: attraction.id,
          sourceUrl: source.sourceUrl,
          publisher: source.publisher,
          verifiedAt: source.verifiedAt,
          supportedFacts: source.supportedFacts,
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.attractionSource.create({
        data: {
          attractionId: attraction.id,
          sourceUrl: "http://example.test/insecure-source",
          publisher: "Integration test",
          verifiedAt: new Date("2026-11-17T00:00:00.000Z"),
          supportedFacts: ["HTTPS check"],
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.attractionSource.create({
        data: {
          attractionId: attraction.id,
          sourceUrl: "https://example.test/empty-supported-facts",
          publisher: "Integration test",
          verifiedAt: new Date("2026-11-17T00:00:00.000Z"),
          supportedFacts: [],
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.attractionSource.create({
        data: {
          attractionId: attraction.id,
          sourceUrl: "https://example.test/empty-publisher",
          publisher: "   ",
          verifiedAt: new Date("2026-11-17T00:00:00.000Z"),
          supportedFacts: ["publisher check"],
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.attractionSource.create({
        data: {
          attractionId: randomUUID(),
          sourceUrl: "https://example.test/nonexistent-content",
          publisher: "Integration test",
          verifiedAt: new Date("2026-11-17T00:00:00.000Z"),
          supportedFacts: ["foreign key rejection"],
        },
      }),
    ).rejects.toThrow();
  });
});
