import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "../../src/generated/prisma/client.ts";
import { prisma } from "../../src/db/prisma.ts";
import {
  applyLocationCorrectionPlan,
  type LocationCorrectionPlan,
  previewLocationCorrectionPlan,
} from "../../src/tourism/location-correction-workflow.ts";

const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
if (
  process.env.NODE_ENV !== "test" ||
  databaseUrl.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)
) {
  throw new Error("Location correction workflow integration tests require local naitour_test.");
}

const categoryIds: string[] = [];
const attractionIds: string[] = [];
const activityIds: string[] = [];
let connectedToTestDatabase = false;

function uniqueSlug(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

async function assertTestDatabase(): Promise<void> {
  const rows = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  if (rows[0]?.database_name !== "naitour_test") {
    throw new Error("Location correction workflow tests stopped outside naitour_test.");
  }
}

async function createFixture() {
  const category = await prisma.category.create({
    data: {
      slug: uniqueSlug("correction-test-category"),
      name: "Location correction test category",
      isActive: false,
    },
  });
  categoryIds.push(category.id);

  const attractionSlug = uniqueSlug("correction-test-attraction");
  const attraction = await prisma.attraction.create({
    data: {
      slug: attractionSlug,
      name: "Location correction test attraction",
      description: "Controlled integration fixture description.",
      categoryId: category.id,
      locationName: "Nairobi",
      address: null,
      visitorAccessInformation: null,
      entryFee: "125.50",
      status: "DRAFT",
      publishedAt: null,
    },
  });
  attractionIds.push(attraction.id);

  const activitySlug = uniqueSlug("correction-test-activity");
  const activity = await prisma.activity.create({
    data: {
      slug: activitySlug,
      name: "Location correction test activity",
      description: "Controlled integration fixture description.",
      categoryId: category.id,
      locationName: "Nairobi",
      meetingPoint: null,
      price: "35.25",
      status: "DRAFT",
      publishedAt: null,
    },
  });
  activityIds.push(activity.id);

  const plan: LocationCorrectionPlan = {
    databaseName: "naitour_test",
    requireExactDatabaseContent: false,
    categories: [{ id: category.id, slug: category.slug, isActive: false }],
    attractions: [
      {
        id: attraction.id,
        slug: attraction.slug,
        categorySlug: category.slug,
        status: "DRAFT",
        locationName: "Karen, Nairobi",
        address: "Karen Road",
        visitorAccessInformation: "Controlled test fixture access note.",
      },
    ],
    activities: [
      {
        id: activity.id,
        slug: activity.slug,
        categorySlug: category.slug,
        status: "DRAFT",
        attractionId: attraction.id,
        attractionSlug: attraction.slug,
      },
    ],
  };
  return { category, attraction, activity, plan };
}

function failingActivityUpdate(transaction: Prisma.TransactionClient): Prisma.TransactionClient {
  const brokenActivity = new Proxy(transaction.activity, {
    get(target, property, receiver) {
      if (property === "updateMany") return async () => ({ count: 0 });
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return new Proxy(transaction, {
    get(target, property, receiver) {
      if (property === "activity") return brokenActivity;
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

beforeAll(async () => {
  await prisma.$connect();
  await assertTestDatabase();
  connectedToTestDatabase = true;
});

afterEach(async () => {
  if (!connectedToTestDatabase) return;
  await assertTestDatabase();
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
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("transactional location correction workflow on naitour_test", () => {
  it("applies only location values, preserves timestamps and is idempotent", async () => {
    await assertTestDatabase();
    const { category, attraction, activity, plan } = await createFixture();
    const preview = await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      return previewLocationCorrectionPlan(transaction, plan);
    });
    expect(preview.writesPerformed).toBe(false);
    expect(preview.updateCounts).toEqual({ attractions: 1, activities: 1 });

    const beforeAttraction = await prisma.attraction.findUniqueOrThrow({
      where: { id: attraction.id },
    });
    const beforeActivity = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    const first = await prisma.$transaction(
      (transaction) => applyLocationCorrectionPlan(transaction, plan),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(first.updatedAttractions).toBe(1);
    expect(first.updatedActivities).toBe(1);

    const afterAttraction = await prisma.attraction.findUniqueOrThrow({
      where: { id: attraction.id },
    });
    const afterActivity = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    expect(afterAttraction.locationName).toBe("Karen, Nairobi");
    expect(afterAttraction.address).toBe("Karen Road");
    expect(afterAttraction.visitorAccessInformation).toBe("Controlled test fixture access note.");
    expect(afterAttraction.updatedAt).toEqual(beforeAttraction.updatedAt);
    expect(afterAttraction.publishedAt).toEqual(beforeAttraction.publishedAt);
    expect(afterAttraction.description).toBe(beforeAttraction.description);
    expect(afterAttraction.entryFee?.toString()).toBe(beforeAttraction.entryFee?.toString());
    expect(afterActivity.locationName).toBeNull();
    expect(afterActivity.meetingPoint).toBeNull();
    expect(afterActivity.attractionId).toBe(attraction.id);
    expect(afterActivity.updatedAt).toEqual(beforeActivity.updatedAt);
    expect(afterActivity.publishedAt).toEqual(beforeActivity.publishedAt);
    expect(afterActivity.description).toBe(beforeActivity.description);
    expect(afterActivity.price?.toString()).toBe(beforeActivity.price?.toString());
    expect((await prisma.category.findUniqueOrThrow({ where: { id: category.id } })).isActive).toBe(
      false,
    );

    const second = await prisma.$transaction(
      (transaction) => applyLocationCorrectionPlan(transaction, plan),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(second.updatedAttractions).toBe(0);
    expect(second.updatedActivities).toBe(0);
    expect(
      (await prisma.attraction.findUniqueOrThrow({ where: { id: attraction.id } })).updatedAt,
    ).toEqual(beforeAttraction.updatedAt);
    expect(
      (await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } })).updatedAt,
    ).toEqual(beforeActivity.updatedAt);
  });

  it("rejects an incorrect database target before any update", async () => {
    await assertTestDatabase();
    const { attraction, activity, plan } = await createFixture();
    const wrongTarget = { ...plan, databaseName: "naitour_dev" as const };
    await expect(
      prisma.$transaction((transaction) => applyLocationCorrectionPlan(transaction, wrongTarget)),
    ).rejects.toThrow("Connected database is not naitour_dev");
    expect(
      (await prisma.attraction.findUniqueOrThrow({ where: { id: attraction.id } })).locationName,
    ).toBe("Nairobi");
    expect(
      (await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } })).attractionId,
    ).toBeNull();
  });

  it("rejects mismatched IDs and changed publication states before writing", async () => {
    await assertTestDatabase();
    const { attraction, activity, plan } = await createFixture();
    const wrongId = randomUUID();
    const mismatchedPlan: LocationCorrectionPlan = {
      ...plan,
      attractions: [{ ...plan.attractions[0]!, id: wrongId }],
      activities: [{ ...plan.activities[0]!, attractionId: wrongId }],
    };
    await expect(
      prisma.$transaction((transaction) =>
        applyLocationCorrectionPlan(transaction, mismatchedPlan),
      ),
    ).rejects.toThrow("Unexpected attraction IDs or slugs");

    const changedStatus: LocationCorrectionPlan = {
      ...plan,
      attractions: [{ ...plan.attractions[0]!, status: "PUBLISHED" }],
    };
    await expect(
      prisma.$transaction((transaction) => applyLocationCorrectionPlan(transaction, changedStatus)),
    ).rejects.toThrow("Unexpected publication state");
    expect(
      (await prisma.attraction.findUniqueOrThrow({ where: { id: attraction.id } })).locationName,
    ).toBe("Nairobi");
    expect(
      (await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } })).attractionId,
    ).toBeNull();
  });

  it("rolls back earlier location writes if a later conditional update does not match", async () => {
    await assertTestDatabase();
    const { attraction, activity, plan } = await createFixture();
    const beforeAttraction = await prisma.attraction.findUniqueOrThrow({
      where: { id: attraction.id },
    });
    const beforeActivity = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });

    await expect(
      prisma.$transaction(
        (transaction) => applyLocationCorrectionPlan(failingActivityUpdate(transaction), plan),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    ).rejects.toThrow("Conditional update failed for activity");

    const afterAttraction = await prisma.attraction.findUniqueOrThrow({
      where: { id: attraction.id },
    });
    const afterActivity = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    expect(afterAttraction.locationName).toBe(beforeAttraction.locationName);
    expect(afterAttraction.updatedAt).toEqual(beforeAttraction.updatedAt);
    expect(afterActivity.locationName).toBe(beforeActivity.locationName);
    expect(afterActivity.attractionId).toBeNull();
    expect(afterActivity.updatedAt).toEqual(beforeActivity.updatedAt);
  });
});
