import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { hashPassword } from "../../src/auth/password.ts";
import { createAccessToken } from "../../src/auth/token.ts";
import { env } from "../../src/config/env.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";
import { Prisma } from "../../src/generated/prisma/client.ts";
import {
  applyGeneralLocationImport,
  generalLocationImportConfirmation,
  previewGeneralLocationImport,
  type GeneralLocationImportStore,
} from "../../src/tourism/general-location-import.ts";

const databaseUrl = new URL(env.DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  databaseUrl.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)
) {
  throw new Error("General-location integration tests require local naitour_test.");
}

const categoryIds: string[] = [];
const attractionIds: string[] = [];
const generalLocationIds: string[] = [];
const entranceIds: string[] = [];
const sourceIds: string[] = [];
const userIds: string[] = [];

function slug(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

async function createCategory(isActive = true) {
  const category = await prisma.category.create({
    data: {
      slug: slug("general-location-category"),
      name: "General location integration",
      isActive,
    },
  });
  categoryIds.push(category.id);
  return category;
}

async function createAttraction(
  options: { status?: "DRAFT" | "PUBLISHED"; active?: boolean } = {},
) {
  const category = await createCategory(options.active ?? true);
  const attraction = await prisma.attraction.create({
    data: {
      slug: slug("general-location-attraction"),
      name: "General location integration attraction",
      description: "Controlled integration fixture.",
      categoryId: category.id,
      status: options.status ?? "PUBLISHED",
      ...(options.status === "DRAFT" ? {} : { publishedAt: new Date() }),
    },
  });
  attractionIds.push(attraction.id);
  return { attraction, category };
}

async function createUser(role: "ADMIN" | "TOURIST") {
  const user = await prisma.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      passwordHash: await hashPassword("general-location-test-password"),
      role,
    },
  });
  userIds.push(user.id);
  return createAccessToken({ id: user.id, role });
}

const payload = {
  latitude: -1.24732,
  longitude: 36.81725,
  accuracyMeters: 250,
  sourceUrl: "https://source.example.test/general-location",
  publisher: "Controlled reliable geographic source",
  sourceCheckedAt: "2026-11-18",
  supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
};

function createImportStore(
  database: typeof prisma | Prisma.TransactionClient = prisma,
): GeneralLocationImportStore {
  return {
    async currentDatabase() {
      const rows = await database.$queryRaw<Array<{ database_name: string }>>`
        SELECT current_database() AS database_name
      `;
      return rows[0]?.database_name ?? "";
    },
    async findAttractions(slugs) {
      const rows = await database.attraction.findMany({
        where: { slug: { in: slugs } },
        select: {
          id: true,
          slug: true,
          status: true,
          category: { select: { isActive: true } },
          generalLocation: { select: { id: true } },
          entrances: {
            where: { verificationStatus: "VERIFIED", archivedAt: null },
            take: 1,
            select: { id: true },
          },
        },
      });
      return rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        status: row.status,
        categoryIsActive: row.category.isActive,
        hasGeneralLocation: row.generalLocation !== null,
        hasVerifiedEntrance: row.entrances.length > 0,
      }));
    },
    async createLocation(attractionId, record) {
      const created = await database.attractionGeneralLocation.create({
        data: {
          attractionId,
          locationType: "GENERAL_ATTRACTION_POINT",
          latitude: record.latitude,
          longitude: record.longitude,
          accuracyMeters: record.accuracyMeters,
          sourceUrl: record.sourceUrl,
          publisher: record.publisher,
          sourceCheckedAt: new Date(`${record.sourceCheckedAt}T00:00:00.000Z`),
          supportedFacts: record.supportedFacts,
        },
        select: { id: true },
      });
      return created;
    },
    async transaction<T>(operation: (transactionStore: GeneralLocationImportStore) => Promise<T>) {
      return prisma.$transaction((transaction) => operation(createImportStore(transaction)), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    },
  };
}

async function createGeneralLocation(token: string, attractionId: string, body = payload) {
  const response = await request(app)
    .post(`/api/v1/admin/attractions/${attractionId}/general-location`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);
  if (response.status === 201) generalLocationIds.push(response.body.generalLocation.id as string);
  return response;
}

async function createAndVerifyEntrance(token: string, attractionId: string) {
  const created = await request(app)
    .post(`/api/v1/admin/attractions/${attractionId}/entrances`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      identifier: "verified-gate",
      name: "Verified visitor gate",
      latitude: -1.25,
      longitude: 36.82,
    });
  expect(created.status).toBe(201);
  const entranceId = created.body.entrance.id as string;
  entranceIds.push(entranceId);
  const source = await request(app)
    .post(`/api/v1/admin/entrances/${entranceId}/sources`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      sourceUrl: `https://source.example.test/verified-gate/${randomUUID()}`,
      publisher: "Controlled entrance source",
      verifiedAt: "2026-11-18",
      supportedFacts: ["ENTRANCE_IDENTITY", "COORDINATES"],
    });
  expect(source.status).toBe(201);
  sourceIds.push(source.body.source.id as string);
  const approval = await request(app)
    .post(`/api/v1/admin/entrances/${entranceId}/sources/${source.body.source.id}/approve`)
    .set("Authorization", `Bearer ${token}`)
    .send({});
  expect(approval.status).toBe(200);
  const verification = await request(app)
    .post(`/api/v1/admin/entrances/${entranceId}/verify`)
    .set("Authorization", `Bearer ${token}`)
    .send({});
  expect(verification.status).toBe(200);
  return entranceId;
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    const rows = await prisma.$queryRaw<Array<{ database_name: string }>>`
      SELECT current_database() AS database_name
    `;
    if (rows[0]?.database_name !== "naitour_test") throw new Error("unexpected target");
  } catch {
    throw new Error("Could not connect to isolated general-location test database.");
  }
});

afterEach(async () => {
  const ids = {
    generalLocationIds: [...generalLocationIds],
    sourceIds: [...sourceIds],
    entranceIds: [...entranceIds],
    attractionIds: [...attractionIds],
    categoryIds: [...categoryIds],
    userIds: [...userIds],
  };
  if (ids.generalLocationIds.length)
    await prisma.attractionGeneralLocation.deleteMany({
      where: { id: { in: ids.generalLocationIds } },
    });
  if (ids.sourceIds.length)
    await prisma.attractionEntranceSource.deleteMany({ where: { id: { in: ids.sourceIds } } });
  if (ids.entranceIds.length)
    await prisma.attractionEntrance.deleteMany({ where: { id: { in: ids.entranceIds } } });
  if (ids.attractionIds.length)
    await prisma.attraction.deleteMany({ where: { id: { in: ids.attractionIds } } });
  if (ids.categoryIds.length)
    await prisma.category.deleteMany({ where: { id: { in: ids.categoryIds } } });
  if (ids.userIds.length) await prisma.user.deleteMany({ where: { id: { in: ids.userIds } } });
  generalLocationIds.length = 0;
  sourceIds.length = 0;
  entranceIds.length = 0;
  attractionIds.length = 0;
  categoryIds.length = 0;
  userIds.length = 0;

  const remaining = await Promise.all([
    prisma.attractionGeneralLocation.count({ where: { id: { in: ids.generalLocationIds } } }),
    prisma.attractionEntranceSource.count({ where: { id: { in: ids.sourceIds } } }),
    prisma.attractionEntrance.count({ where: { id: { in: ids.entranceIds } } }),
    prisma.attraction.count({ where: { id: { in: ids.attractionIds } } }),
    prisma.category.count({ where: { id: { in: ids.categoryIds } } }),
    prisma.user.count({ where: { id: { in: ids.userIds } } }),
  ]);
  expect(remaining.reduce((sum, count) => sum + count, 0)).toBe(0);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("general attraction location API", () => {
  it("requires ADMIN and validates coordinates and evidence", async () => {
    const adminToken = await createUser("ADMIN");
    const touristToken = await createUser("TOURIST");
    const { attraction } = await createAttraction();
    const path = `/api/v1/admin/attractions/${attraction.id}/general-location`;

    expect((await request(app).get(path)).status).toBe(401);
    expect(
      (await request(app).get(path).set("Authorization", `Bearer ${touristToken}`)).status,
    ).toBe(403);
    expect(
      (await request(app).post(path).set("Authorization", `Bearer ${touristToken}`).send(payload))
        .status,
    ).toBe(403);

    const invalid = await request(app)
      .post(path)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ ...payload, latitude: 91 });
    expect(invalid.status).toBe(400);
    const unsupported = await request(app)
      .post(path)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ ...payload, supportedFacts: ["GENERAL_LOCATION"] });
    expect(unsupported.status).toBe(400);
    expect(
      await prisma.attractionGeneralLocation.count({ where: { attractionId: attraction.id } }),
    ).toBe(0);

    await expect(
      prisma.attractionGeneralLocation.create({
        data: {
          attractionId: attraction.id,
          latitude: "91.000000",
          longitude: "36.817250",
          sourceUrl: payload.sourceUrl,
          publisher: payload.publisher,
          sourceCheckedAt: new Date("2026-11-18T00:00:00.000Z"),
          supportedFacts: payload.supportedFacts,
        },
      }),
    ).rejects.toThrow();
  });

  it("returns a distinct general point only as fallback, and supports correction and deactivation", async () => {
    const adminToken = await createUser("ADMIN");
    const touristToken = await createUser("TOURIST");
    const { attraction, category } = await createAttraction();
    const created = await createGeneralLocation(adminToken, attraction.id);
    expect(created.status).toBe(201);
    expect(created.body.generalLocation.locationType).toBe("GENERAL_ATTRACTION_POINT");
    expect(created.body.generalLocation.supportedFacts).toEqual(payload.supportedFacts);
    expect((await createGeneralLocation(adminToken, attraction.id)).status).toBe(409);

    const detail = await request(app).get(`/api/v1/attractions/${attraction.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.attraction.entrances).toEqual([]);
    expect(detail.body.attraction.mapLocations).toMatchObject([
      { locationType: "GENERAL_ATTRACTION_POINT", name: "Approximate attraction point" },
    ]);
    expect(detail.body.attraction.mapLocations[0]).not.toHaveProperty("supportedFacts");

    const map = await request(app).get(`/api/v1/attractions/map?category=${category.slug}`);
    expect(map.status).toBe(200);
    expect(map.body.items).toMatchObject([
      {
        location: { locationType: "GENERAL_ATTRACTION_POINT" },
        attraction: { id: attraction.id, slug: attraction.slug },
      },
    ]);
    expect(map.body.pagination.totalItems).toBe(1);

    const locationId = created.body.generalLocation.id as string;
    const corrected = await request(app)
      .patch(`/api/v1/admin/general-locations/${locationId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ latitude: -1.25, longitude: 36.82 });
    expect(corrected.status).toBe(400);
    const updated = await request(app)
      .patch(`/api/v1/admin/general-locations/${locationId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        latitude: -1.25,
        longitude: 36.82,
        sourceUrl: payload.sourceUrl,
        publisher: "Refreshed source",
        sourceCheckedAt: "2026-11-18",
        supportedFacts: payload.supportedFacts,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.generalLocation.latitude).toBe(-1.25);
    expect(updated.body.generalLocation.publisher).toBe("Refreshed source");

    const deniedDeactivate = await request(app)
      .post(`/api/v1/admin/general-locations/${locationId}/deactivate`)
      .set("Authorization", `Bearer ${touristToken}`)
      .send({});
    expect(deniedDeactivate.status).toBe(403);
    const deactivated = await request(app)
      .post(`/api/v1/admin/general-locations/${locationId}/deactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.generalLocation.isActive).toBe(false);
    expect(
      (await request(app).get(`/api/v1/attractions/map?category=${category.slug}`)).body.items,
    ).toEqual([]);
    expect(
      (await request(app).get(`/api/v1/attractions/${attraction.slug}`)).body.attraction
        .mapLocations,
    ).toEqual([]);
  });

  it("prefers verified entrances and hides draft or inactive-category general points", async () => {
    const adminToken = await createUser("ADMIN");
    const { attraction, category } = await createAttraction();
    const draft = await createAttraction({ status: "DRAFT" });
    const inactiveCategory = await createAttraction({ active: false });
    const general = await createGeneralLocation(adminToken, attraction.id);
    const draftGeneral = await createGeneralLocation(adminToken, draft.attraction.id);
    const inactiveGeneral = await createGeneralLocation(adminToken, inactiveCategory.attraction.id);
    expect([general.status, draftGeneral.status, inactiveGeneral.status]).toEqual([201, 201, 201]);

    await createAndVerifyEntrance(adminToken, attraction.id);
    const map = await request(app).get(`/api/v1/attractions/map?category=${category.slug}`);
    expect(map.status).toBe(200);
    expect(map.body.pagination.totalItems).toBe(1);
    expect(map.body.items[0].location.locationType).toBe("VERIFIED_ENTRANCE");
    expect(map.body.items[0].location.name).toBe("Verified visitor gate");
    const detail = await request(app).get(`/api/v1/attractions/${attraction.slug}`);
    expect(detail.body.attraction.mapLocations).toMatchObject([
      { locationType: "VERIFIED_ENTRANCE", name: "Verified visitor gate" },
    ]);

    const allPublished = await request(app).get("/api/v1/attractions/map");
    const visibleSlugs = allPublished.body.items.map(
      (item: { attraction: { slug: string } }) => item.attraction.slug,
    );
    expect(visibleSlugs).toContain(attraction.slug);
    expect(visibleSlugs).not.toContain(draft.attraction.slug);
    expect(visibleSlugs).not.toContain(inactiveCategory.attraction.slug);
  });

  it("previews, creates, and repeat-skips only the test fixture through the guarded importer", async () => {
    const { attraction } = await createAttraction();
    const importRecord = {
      attractionSlug: attraction.slug,
      latitude: -1.234567,
      longitude: 36.876543,
      accuracyMeters: 500,
      sourceUrl: "https://source.example.test/test-fixture-location",
      publisher: "Controlled test-only fixture source",
      sourceCheckedAt: "2026-11-18",
      supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
    } as const;
    const store = createImportStore();
    const preview = await previewGeneralLocationImport([importRecord], "naitour_test", store);
    expect(preview.canApply).toBe(true);
    expect(preview.items[0].status).toBe("READY_TO_CREATE");
    expect(
      await prisma.attractionGeneralLocation.count({ where: { attractionId: attraction.id } }),
    ).toBe(0);

    const imported = await applyGeneralLocationImport(
      [importRecord],
      "naitour_test",
      generalLocationImportConfirmation("naitour_test"),
      store,
    );
    expect(imported.created).toHaveLength(1);
    expect(imported.skipped).toEqual([]);
    generalLocationIds.push(imported.created[0].id);

    const rerun = await previewGeneralLocationImport([importRecord], "naitour_test", store);
    expect(rerun.items[0].status).toBe("SKIP_ALREADY_EXISTS");
    expect(
      await prisma.attractionGeneralLocation.count({ where: { attractionId: attraction.id } }),
    ).toBe(1);
  });

  it("blocks draft, inactive-category, and verified-entrance targets without partial writes", async () => {
    const adminToken = await createUser("ADMIN");
    const eligible = await createAttraction();
    const draft = await createAttraction({ status: "DRAFT" });
    const inactiveCategory = await createAttraction({ active: false });
    const verifiedEntrance = await createAttraction();
    await createAndVerifyEntrance(adminToken, verifiedEntrance.attraction.id);
    const candidateAttractionIds = [
      eligible.attraction.id,
      draft.attraction.id,
      inactiveCategory.attraction.id,
      verifiedEntrance.attraction.id,
    ];

    const candidates = [eligible, draft, inactiveCategory, verifiedEntrance].map(
      ({ attraction }) => ({ ...payload, attractionSlug: attraction.slug }),
    );
    const store = createImportStore();
    const plan = await previewGeneralLocationImport(candidates, "naitour_test", store);

    expect(plan.items.map(({ status }) => status)).toEqual([
      "READY_TO_CREATE",
      "BLOCKED_ATTRACTION_NOT_PUBLISHED",
      "BLOCKED_CATEGORY_INACTIVE",
      "BLOCKED_VERIFIED_ENTRANCE_EXISTS",
    ]);
    expect(plan.canApply).toBe(false);
    await expect(
      applyGeneralLocationImport(
        candidates,
        "naitour_test",
        generalLocationImportConfirmation("naitour_test"),
        store,
      ),
    ).rejects.toThrow("ineligible attractions; no records were written");
    expect(
      await prisma.attractionGeneralLocation.count({
        where: { attractionId: { in: candidateAttractionIds } },
      }),
    ).toBe(0);
  });
});
