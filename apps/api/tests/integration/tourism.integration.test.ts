import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { env } from "../../src/config/env.ts";
import { createAccessToken } from "../../src/auth/token.ts";
import { hashPassword } from "../../src/auth/password.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const databaseUrl = new URL(env.DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  databaseUrl.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)
) {
  throw new Error("Tourism integration tests require the local naitour_test database.");
}

const categoryIds: string[] = [];
const attractionIds: string[] = [];
const activityIds: string[] = [];
const userIds: string[] = [];

function uniqueSlug(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

async function createCategory() {
  const category = await prisma.category.create({
    data: { name: "Integration category", slug: uniqueSlug("test-category") },
  });
  categoryIds.push(category.id);
  return category;
}

async function createAdminToken() {
  const user = await prisma.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      passwordHash: await hashPassword("tourism-test-password-2026"),
      role: "ADMIN",
    },
  });
  userIds.push(user.id);
  return createAccessToken({ id: user.id, role: user.role });
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated tourism test database.");
  }
});

afterEach(async () => {
  const deletedAttractions = [...attractionIds];
  const deletedActivities = [...activityIds];
  const deletedCategories = [...categoryIds];
  const deletedUsers = [...userIds];
  if (attractionIds.length) {
    await prisma.attraction.deleteMany({ where: { id: { in: [...attractionIds] } } });
    attractionIds.length = 0;
  }
  if (activityIds.length) {
    await prisma.activity.deleteMany({ where: { id: { in: [...activityIds] } } });
    activityIds.length = 0;
  }
  if (categoryIds.length) {
    await prisma.category.deleteMany({ where: { id: { in: [...categoryIds] } } });
    categoryIds.length = 0;
  }
  if (userIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: [...userIds] } } });
    userIds.length = 0;
  }
  const [remainingAttractions, remainingActivities, remainingCategories, remainingUsers] =
    await Promise.all([
      prisma.attraction.count({ where: { id: { in: deletedAttractions } } }),
      prisma.activity.count({ where: { id: { in: deletedActivities } } }),
      prisma.category.count({ where: { id: { in: deletedCategories } } }),
      prisma.user.count({ where: { id: { in: deletedUsers } } }),
    ]);
  expect(remainingAttractions + remainingActivities + remainingCategories + remainingUsers).toBe(0);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("tourism discovery integration", () => {
  it("allows visitors to browse only published attractions, with validated filters and pagination", async () => {
    const category = await createCategory();
    const visible = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("karura-forest"),
        name: "Karura Forest Visitor Trail",
        description: "A forest walk among Nairobi nature trails.",
        locationName: "Gigiri Nairobi",
        address: "Karura Forest, Nairobi",
        categoryId: category.id,
        entryFee: "550.00",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    attractionIds.push(visible.id);
    const hidden = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("draft-attraction"),
        name: "Unpublished attraction",
        description: "This record must not be public.",
        categoryId: category.id,
        status: "DRAFT",
      },
    });
    attractionIds.push(hidden.id);

    const results = await request(app).get(
      `/api/v1/attractions?q=forest&category=${category.slug}&location=Nairobi&minPrice=500&maxPrice=600&page=1&pageSize=1`,
    );
    expect(results.status).toBe(200);
    expect(results.body.items).toHaveLength(1);
    expect(results.body.items[0].id).toBe(visible.id);
    expect(results.body.items[0].currency.trim()).toBe("KES");
    expect(results.body.pagination).toMatchObject({ page: 1, pageSize: 1, totalItems: 1 });
    expect((await request(app).get("/api/v1/categories")).body.categories).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: category.id })]),
    );

    const detail = await request(app).get(`/api/v1/attractions/${visible.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.attraction.id).toBe(visible.id);
    expect((await request(app).get(`/api/v1/attractions/${hidden.slug}`)).status).toBe(404);
  });

  it("keeps archived attractions and unpublished activities out of public discovery", async () => {
    const category = await createCategory();
    const archivedAttraction = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("archived-attraction"),
        name: "Archived Attraction",
        description: "This attraction has been archived.",
        categoryId: category.id,
        status: "ARCHIVED",
      },
    });
    attractionIds.push(archivedAttraction.id);
    const draftActivity = await prisma.activity.create({
      data: {
        slug: uniqueSlug("draft-activity"),
        name: "Draft Activity",
        description: "This activity is not published.",
        categoryId: category.id,
        status: "DRAFT",
      },
    });
    activityIds.push(draftActivity.id);

    const attractions = await request(app).get(
      `/api/v1/attractions?q=archived&category=${category.slug}`,
    );
    const activities = await request(app).get(
      `/api/v1/activities?q=draft&category=${category.slug}`,
    );
    expect(attractions.status).toBe(200);
    expect(activities.status).toBe(200);
    expect(attractions.body.items).toHaveLength(0);
    expect(activities.body.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/attractions/${archivedAttraction.slug}`)).status).toBe(
      404,
    );
    expect((await request(app).get(`/api/v1/activities/${draftActivity.slug}`)).status).toBe(404);
  });

  it("exposes only an allowlisted official visitor URL on public detail responses", async () => {
    const category = await createCategory();
    const attraction = await prisma.attraction.create({
      data: {
        slug: uniqueSlug("source-attraction"),
        name: "Source-linked attraction",
        description: "Public detail response source projection test.",
        categoryId: category.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
        sources: {
          create: {
            sourceUrl: "https://kws.go.ke/park/nairobi-safari-walk/",
            publisher: "Internal publisher metadata",
            verifiedAt: new Date("2026-11-17T00:00:00Z"),
            supportedFacts: ["internal source fact"],
          },
        },
      },
    });
    attractionIds.push(attraction.id);

    const activity = await prisma.activity.create({
      data: {
        slug: uniqueSlug("unreviewed-source-activity"),
        name: "Source-linked activity",
        description: "Unsafe source host should not be made public.",
        categoryId: category.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
        sources: {
          create: {
            sourceUrl: "https://museums.or.ke.example.test/visitor-information",
            publisher: "Internal publisher metadata",
            verifiedAt: new Date("2026-11-17T00:00:00Z"),
            supportedFacts: ["internal source fact"],
          },
        },
      },
    });
    activityIds.push(activity.id);

    const attractionResponse = await request(app).get(`/api/v1/attractions/${attraction.slug}`);
    expect(attractionResponse.status).toBe(200);
    expect(attractionResponse.body.attraction.officialVisitorInformationUrl).toBe(
      "https://kws.go.ke/park/nairobi-safari-walk/",
    );
    expect(attractionResponse.body.attraction).not.toHaveProperty("sources");
    expect(attractionResponse.body.attraction).not.toHaveProperty("publisher");
    expect(attractionResponse.body.attraction).not.toHaveProperty("supportedFacts");

    const activityResponse = await request(app).get(`/api/v1/activities/${activity.slug}`);
    expect(activityResponse.status).toBe(200);
    expect(activityResponse.body.activity.officialVisitorInformationUrl).toBeNull();
    expect(activityResponse.body.activity).not.toHaveProperty("sources");
  });

  it("filters activities by search, category, price and duration and rejects invalid ranges", async () => {
    const category = await createCategory();
    const activity = await prisma.activity.create({
      data: {
        slug: uniqueSlug("city-walk"),
        name: "Downtown Nairobi History Walk",
        description: "A guided heritage walk through central Nairobi.",
        locationName: "Central Nairobi",
        categoryId: category.id,
        price: "2500.50",
        durationMinutes: 120,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    activityIds.push(activity.id);

    const results = await request(app).get(
      `/api/v1/activities?q=heritage&category=${category.slug}&location=Central&minPrice=2000&maxPrice=3000&minDuration=60&maxDuration=180`,
    );
    expect(results.status).toBe(200);
    expect(results.body.items.map((item: { id: string }) => item.id)).toContain(activity.id);
    expect(results.body.items[0].currency.trim()).toBe("KES");
    expect((await request(app).get(`/api/v1/activities/${activity.slug}`)).status).toBe(200);

    const invalid = await request(app).get("/api/v1/activities?minPrice=900&maxPrice=100");
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    const invalidPage = await request(app).get("/api/v1/activities?page=0");
    expect(invalidPage.status).toBe(400);
  });

  it("lets only administrators manage categories and publish content", async () => {
    const adminToken = await createAdminToken();
    const tourist = await prisma.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        passwordHash: await hashPassword("tourism-test-password-2026"),
        role: "TOURIST",
      },
    });
    userIds.push(tourist.id);
    const touristToken = await createAccessToken({ id: tourist.id, role: tourist.role });

    const denied = await request(app)
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${touristToken}`)
      .send({ name: "Forbidden category", slug: uniqueSlug("forbidden") });
    expect(denied.status).toBe(403);
    const deniedAttraction = await request(app)
      .post("/api/v1/admin/attractions")
      .set("Authorization", `Bearer ${touristToken}`)
      .send({});
    expect(deniedAttraction.status).toBe(403);
    const deniedActivity = await request(app)
      .post("/api/v1/admin/activities")
      .set("Authorization", `Bearer ${touristToken}`)
      .send({});
    expect(deniedActivity.status).toBe(403);
    const deniedActivityUpdate = await request(app)
      .patch(`/api/v1/admin/activities/${randomUUID()}`)
      .set("Authorization", `Bearer ${touristToken}`)
      .send({ status: "PUBLISHED" });
    expect(deniedActivityUpdate.status).toBe(403);
    expect((await request(app).get("/api/v1/admin/categories")).status).toBe(401);

    const createdCategory = await request(app)
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Admin managed category", slug: uniqueSlug("managed") });
    expect(createdCategory.status).toBe(201);
    const category = createdCategory.body.category as { id: string; slug: string };
    categoryIds.push(category.id);

    const duplicateCategory = await request(app)
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Duplicate category", slug: category.slug });
    expect(duplicateCategory.status).toBe(409);

    const created = await request(app)
      .post("/api/v1/admin/attractions")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        slug: uniqueSlug("published-attraction"),
        name: "Published through admin API",
        description: "Content entered through the protected endpoint.",
        categoryId: category.id,
        status: "PUBLISHED",
      });
    expect(created.status).toBe(201);
    const attraction = created.body.attraction as { id: string; slug: string; currency: string };
    attractionIds.push(attraction.id);
    expect(attraction.currency.trim()).toBe("KES");
    expect((await request(app).get(`/api/v1/attractions/${attraction.slug}`)).status).toBe(200);
    await expect(prisma.category.delete({ where: { id: category.id } })).rejects.toThrow();

    const updated = await request(app)
      .patch(`/api/v1/admin/attractions/${attraction.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Updated through admin API" });
    expect(updated.status).toBe(200);
    expect(updated.body.attraction.name).toBe("Updated through admin API");

    const createdActivity = await request(app)
      .post("/api/v1/admin/activities")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        slug: uniqueSlug("admin-activity"),
        name: "Admin managed activity",
        description: "An activity created through the protected endpoint.",
        categoryId: category.id,
        status: "DRAFT",
        price: 10.12,
        durationMinutes: 60,
      });
    expect(createdActivity.status).toBe(201);
    const activity = createdActivity.body.activity as {
      id: string;
      slug: string;
      currency: string;
    };
    activityIds.push(activity.id);
    expect(activity.currency.trim()).toBe("KES");
    expect((await request(app).get(`/api/v1/activities/${activity.slug}`)).status).toBe(404);

    const publishedActivity = await request(app)
      .patch(`/api/v1/admin/activities/${activity.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "PUBLISHED" });
    expect(publishedActivity.status).toBe(200);
    expect((await request(app).get(`/api/v1/activities/${activity.slug}`)).status).toBe(200);

    const invalidMoney = await request(app)
      .post("/api/v1/admin/activities")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        slug: uniqueSlug("invalid-precision"),
        name: "Invalid precision",
        description: "A test amount with excessive precision.",
        categoryId: category.id,
        status: "DRAFT",
        price: 10.123,
      });
    expect(invalidMoney.status).toBe(400);

    const deactivated = await request(app)
      .patch(`/api/v1/admin/categories/${category.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);
    expect((await request(app).get(`/api/v1/attractions/${attraction.slug}`)).status).toBe(404);
  });

  it("enforces nonnegative prices and positive durations in PostgreSQL", async () => {
    const category = await createCategory();
    await expect(
      prisma.attraction.create({
        data: {
          slug: uniqueSlug("negative-entry-fee"),
          name: "Negative entry fee",
          description: "Database constraint test.",
          categoryId: category.id,
          entryFee: "-0.01",
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.activity.create({
        data: {
          slug: uniqueSlug("negative-price"),
          name: "Negative activity price",
          description: "Database constraint test.",
          categoryId: category.id,
          price: "-0.01",
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.activity.create({
        data: {
          slug: uniqueSlug("zero-duration"),
          name: "Zero duration activity",
          description: "Database constraint test.",
          categoryId: category.id,
          durationMinutes: 0,
        },
      }),
    ).rejects.toThrow();
  });
});
