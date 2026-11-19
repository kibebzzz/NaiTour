import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { hashPassword } from "../../src/auth/password.ts";
import { createAccessToken } from "../../src/auth/token.ts";
import { env } from "../../src/config/env.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const databaseUrl = new URL(env.DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  databaseUrl.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)
) {
  throw new Error("Entrance integration tests require the local naitour_test database.");
}

const categoryIds: string[] = [];
const attractionIds: string[] = [];
const entranceIds: string[] = [];
const sourceIds: string[] = [];
const userIds: string[] = [];

function slug(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

async function createCategory(isActive = true) {
  const category = await prisma.category.create({
    data: { slug: slug("entrance-category"), name: "Entrance integration category", isActive },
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
      slug: slug("entrance-attraction"),
      name: "Entrance integration attraction",
      description: "Controlled integration fixture.",
      categoryId: category.id,
      status: options.status ?? "PUBLISHED",
      ...(options.status === "PUBLISHED" || options.status === undefined
        ? { publishedAt: new Date() }
        : {}),
    },
  });
  attractionIds.push(attraction.id);
  return { attraction, category };
}

async function createAdmin() {
  const user = await prisma.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      passwordHash: await hashPassword("entrance-test-password-2026"),
      role: "ADMIN",
    },
  });
  userIds.push(user.id);
  return createAccessToken({ id: user.id, role: user.role });
}

async function createTourist() {
  const user = await prisma.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      passwordHash: await hashPassword("entrance-test-password-2026"),
      role: "TOURIST",
    },
  });
  userIds.push(user.id);
  return createAccessToken({ id: user.id, role: user.role });
}

async function createEntrance(
  token: string,
  attractionId: string,
  options: { identifier?: string; name?: string; visitorAccessNotes?: string | null } = {},
) {
  const response = await request(app)
    .post(`/api/v1/admin/attractions/${attractionId}/entrances`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      identifier: options.identifier ?? slug("gate"),
      name: options.name ?? "Verified visitor gate",
      latitude: -1.235123,
      longitude: 36.821945,
      ...(options.visitorAccessNotes !== undefined
        ? { visitorAccessNotes: options.visitorAccessNotes }
        : {}),
      accuracyMeters: 15,
    });
  if (response.status === 201) entranceIds.push(response.body.entrance.id as string);
  return response;
}

async function addSource(
  token: string,
  entranceId: string,
  supportedFacts: string[] = ["ENTRANCE_IDENTITY", "COORDINATES"],
) {
  const response = await request(app)
    .post(`/api/v1/admin/entrances/${entranceId}/sources`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      sourceUrl: `https://operator.example.test/visitor-information/${randomUUID()}`,
      publisher: "Controlled official operator fixture",
      verifiedAt: "2026-11-18",
      supportedFacts,
    });
  if (response.status === 201) sourceIds.push(response.body.source.id as string);
  return response;
}

async function approveSource(token: string, entranceId: string, sourceId: string) {
  return request(app)
    .post(`/api/v1/admin/entrances/${entranceId}/sources/${sourceId}/approve`)
    .set("Authorization", `Bearer ${token}`)
    .send({});
}

async function verify(token: string, entranceId: string) {
  return request(app)
    .post(`/api/v1/admin/entrances/${entranceId}/verify`)
    .set("Authorization", `Bearer ${token}`)
    .send({});
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated entrance integration test database.");
  }
});

afterEach(async () => {
  const oldSourceIds = [...sourceIds];
  const oldEntranceIds = [...entranceIds];
  const oldAttractionIds = [...attractionIds];
  const oldCategoryIds = [...categoryIds];
  const oldUserIds = [...userIds];
  if (sourceIds.length) {
    await prisma.attractionEntranceSource.deleteMany({ where: { id: { in: oldSourceIds } } });
    sourceIds.length = 0;
  }
  if (entranceIds.length) {
    await prisma.attractionEntrance.deleteMany({ where: { id: { in: oldEntranceIds } } });
    entranceIds.length = 0;
  }
  if (attractionIds.length) {
    await prisma.attraction.deleteMany({ where: { id: { in: oldAttractionIds } } });
    attractionIds.length = 0;
  }
  if (categoryIds.length) {
    await prisma.category.deleteMany({ where: { id: { in: oldCategoryIds } } });
    categoryIds.length = 0;
  }
  if (userIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: oldUserIds } } });
    userIds.length = 0;
  }
  const [
    remainingSources,
    remainingEntrances,
    remainingAttractions,
    remainingCategories,
    remainingUsers,
  ] = await Promise.all([
    prisma.attractionEntranceSource.count({ where: { id: { in: oldSourceIds } } }),
    prisma.attractionEntrance.count({ where: { id: { in: oldEntranceIds } } }),
    prisma.attraction.count({ where: { id: { in: oldAttractionIds } } }),
    prisma.category.count({ where: { id: { in: oldCategoryIds } } }),
    prisma.user.count({ where: { id: { in: oldUserIds } } }),
  ]);
  expect(
    remainingSources +
      remainingEntrances +
      remainingAttractions +
      remainingCategories +
      remainingUsers,
  ).toBe(0);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("verified attraction entrance API", () => {
  it("requires ADMIN access and validates coordinates before creating pending entrances", async () => {
    const adminToken = await createAdmin();
    const touristToken = await createTourist();
    const { attraction } = await createAttraction();

    expect(
      (await request(app).get(`/api/v1/admin/attractions/${attraction.id}/entrances`)).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .get(`/api/v1/admin/attractions/${attraction.id}/entrances`)
          .set("Authorization", `Bearer ${touristToken}`)
      ).status,
    ).toBe(403);

    const invalidCoordinate = await request(app)
      .post(`/api/v1/admin/attractions/${attraction.id}/entrances`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ identifier: "bad-gate", name: "Bad gate", latitude: 90.000001, longitude: 36.8 });
    expect(invalidCoordinate.status).toBe(400);

    const overPrecise = await request(app)
      .post(`/api/v1/admin/attractions/${attraction.id}/entrances`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        identifier: "precise-gate",
        name: "Precise gate",
        latitude: -1.1234567,
        longitude: 36.8,
      });
    expect(overPrecise.status).toBe(400);

    const created = await createEntrance(adminToken, attraction.id, { identifier: "main-gate" });
    expect(created.status).toBe(201);
    expect(created.body.entrance).toMatchObject({
      identifier: "main-gate",
      verificationStatus: "PENDING",
      latitude: -1.235123,
      longitude: 36.821945,
    });

    const touristCannotCreate = await request(app)
      .post(`/api/v1/admin/attractions/${attraction.id}/entrances`)
      .set("Authorization", `Bearer ${touristToken}`)
      .send({ identifier: "tourist-gate", name: "Unauthorized", latitude: 0, longitude: 0 });
    expect(touristCannotCreate.status).toBe(403);
    const touristCannotEdit = await request(app)
      .patch(`/api/v1/admin/entrances/${created.body.entrance.id}`)
      .set("Authorization", `Bearer ${touristToken}`)
      .send({ name: "Unauthorized edit" });
    expect(touristCannotEdit.status).toBe(403);
    const touristCannotAddSource = await request(app)
      .post(`/api/v1/admin/entrances/${created.body.entrance.id}/sources`)
      .set("Authorization", `Bearer ${touristToken}`)
      .send({});
    expect(touristCannotAddSource.status).toBe(403);
    const touristCannotVerify = await request(app)
      .post(`/api/v1/admin/entrances/${created.body.entrance.id}/verify`)
      .set("Authorization", `Bearer ${touristToken}`)
      .send({});
    expect(touristCannotVerify.status).toBe(403);

    const reviewSource = await addSource(adminToken, created.body.entrance.id);
    const reviewSourceId = reviewSource.body.source.id as string;
    const deniedReviewActions = await Promise.all([
      request(app)
        .post(`/api/v1/admin/entrances/${created.body.entrance.id}/reject`)
        .set("Authorization", `Bearer ${touristToken}`)
        .send({ reviewNotes: "Tourists cannot review entrances." }),
      request(app)
        .post(`/api/v1/admin/entrances/${created.body.entrance.id}/unverify`)
        .set("Authorization", `Bearer ${touristToken}`)
        .send({}),
      request(app)
        .post(`/api/v1/admin/entrances/${created.body.entrance.id}/archive`)
        .set("Authorization", `Bearer ${touristToken}`)
        .send({}),
      request(app)
        .post(
          `/api/v1/admin/entrances/${created.body.entrance.id}/sources/${reviewSourceId}/approve`,
        )
        .set("Authorization", `Bearer ${touristToken}`)
        .send({}),
      request(app)
        .post(
          `/api/v1/admin/entrances/${created.body.entrance.id}/sources/${reviewSourceId}/reject`,
        )
        .set("Authorization", `Bearer ${touristToken}`)
        .send({ reviewNotes: "Tourists cannot review sources." }),
      request(app)
        .post(
          `/api/v1/admin/entrances/${created.body.entrance.id}/sources/${reviewSourceId}/archive`,
        )
        .set("Authorization", `Bearer ${touristToken}`)
        .send({}),
    ]);
    expect(deniedReviewActions.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403, 403]);

    expect((await request(app).get("/api/v1/attractions/map")).body.items).toHaveLength(0);

    const unsupportedFact = await request(app)
      .post(`/api/v1/admin/entrances/${created.body.entrance.id}/sources`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sourceUrl: "https://operator.example.test/unsupported-fact",
        publisher: "Test publisher",
        verifiedAt: "2026-11-18",
        supportedFacts: ["COORDINATES", "UNSUPPORTED_FACT"],
      });
    expect(unsupportedFact.status).toBe(400);

    await expect(
      prisma.attractionEntranceSource.create({
        data: {
          entranceId: created.body.entrance.id,
          sourceUrl: `https://operator.example.test/db-unsupported-${randomUUID()}`,
          publisher: "Database constraint fixture",
          verifiedAt: new Date("2026-11-18T00:00:00.000Z"),
          supportedFacts: ["COORDINATES", "UNSUPPORTED_FACT"],
        },
      }),
    ).rejects.toThrow();

    const duplicate = await request(app)
      .post(`/api/v1/admin/attractions/${attraction.id}/entrances`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ identifier: "main-gate", name: "Duplicate gate", latitude: 0, longitude: 0 });
    expect(duplicate.status).toBe(409);

    await expect(
      prisma.attractionEntrance.create({
        data: {
          attractionId: attraction.id,
          identifier: "db-out-of-range",
          name: "Database check fixture",
          latitude: "91.000000",
          longitude: "36.821945",
        },
      }),
    ).rejects.toThrow();
  });

  it("requires evidence before verification and exposes only verified, published map points", async () => {
    const adminToken = await createAdmin();
    const visible = await createAttraction();
    const draft = await createAttraction({ status: "DRAFT" });
    const inactive = await createAttraction({ active: false });

    const visibleEntrance = await createEntrance(adminToken, visible.attraction.id, {
      identifier: "north-gate",
      visitorAccessNotes: "Use the public north visitor entrance.",
    });
    const visibleId = visibleEntrance.body.entrance.id as string;
    const missingEvidence = await verify(adminToken, visibleId);
    expect(missingEvidence.status).toBe(400);
    expect(missingEvidence.body.error.code).toBe("INSUFFICIENT_EVIDENCE");

    const invalidSource = await request(app)
      .post(`/api/v1/admin/entrances/${visibleId}/sources`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sourceUrl: "http://operator.example.test/entrance",
        publisher: "Test publisher",
        verifiedAt: "2026-11-18",
        supportedFacts: ["ENTRANCE_IDENTITY", "COORDINATES"],
      });
    expect(invalidSource.status).toBe(400);

    const identityEvidence = await addSource(adminToken, visibleId, [
      "ENTRANCE_IDENTITY",
      "COORDINATES",
    ]);
    expect(
      (await approveSource(adminToken, visibleId, identityEvidence.body.source.id)).status,
    ).toBe(200);
    const missingAccessEvidence = await verify(adminToken, visibleId);
    expect(missingAccessEvidence.status).toBe(400);
    expect(missingAccessEvidence.body.error.code).toBe("UNSUPPORTED_ACCESS_INFORMATION");
    const accessEvidence = await addSource(adminToken, visibleId, ["VISITOR_ACCESS"]);
    const sources = await request(app)
      .get(`/api/v1/admin/entrances/${visibleId}/sources?page=1&pageSize=10`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(sources.status).toBe(200);
    expect(sources.body.items).toHaveLength(2);
    expect(sources.body.pagination.totalItems).toBe(2);
    expect((await approveSource(adminToken, visibleId, accessEvidence.body.source.id)).status).toBe(
      200,
    );
    const verified = await verify(adminToken, visibleId);
    expect(verified.status).toBe(200);
    expect(verified.body.entrance.verificationStatus).toBe("VERIFIED");
    expect(verified.body.entrance.verifiedByUserId).toBeDefined();

    const draftEntrance = await createEntrance(adminToken, draft.attraction.id);
    const draftEvidence = await addSource(adminToken, draftEntrance.body.entrance.id, [
      "ENTRANCE_IDENTITY",
      "COORDINATES",
    ]);
    await approveSource(adminToken, draftEntrance.body.entrance.id, draftEvidence.body.source.id);
    expect((await verify(adminToken, draftEntrance.body.entrance.id)).status).toBe(200);

    const inactiveEntrance = await createEntrance(adminToken, inactive.attraction.id);
    const inactiveEvidence = await addSource(adminToken, inactiveEntrance.body.entrance.id, [
      "ENTRANCE_IDENTITY",
      "COORDINATES",
    ]);
    await approveSource(
      adminToken,
      inactiveEntrance.body.entrance.id,
      inactiveEvidence.body.source.id,
    );
    expect((await verify(adminToken, inactiveEntrance.body.entrance.id)).status).toBe(200);

    const map = await request(app).get("/api/v1/attractions/map");
    expect(map.status).toBe(200);
    expect(map.body.items).toHaveLength(1);
    expect(map.body.items[0]).toMatchObject({
      location: {
        locationType: "VERIFIED_ENTRANCE",
        id: visibleId,
        latitude: -1.235123,
        longitude: 36.821945,
      },
      attraction: { id: visible.attraction.id, slug: visible.attraction.slug },
    });
    expect(map.body.items[0].location).not.toHaveProperty("reviewNotes");
    expect(map.body.items[0].location).not.toHaveProperty("reviewedByUserId");
    expect(map.body.items[0].location).not.toHaveProperty("verifiedByUserId");
    expect(map.body.items[0].location).not.toHaveProperty("sources");

    const detail = await request(app).get(`/api/v1/attractions/${visible.attraction.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.attraction.entrances).toHaveLength(1);
    expect(detail.body.attraction.entrances[0].id).toBe(visibleId);
    expect(detail.body.attraction.entrances[0]).not.toHaveProperty("reviewNotes");
    expect(detail.body.attraction.entrances[0]).not.toHaveProperty("verifiedByUserId");
    expect((await request(app).get(`/api/v1/attractions/${draft.attraction.slug}`)).status).toBe(
      404,
    );
    expect((await request(app).get(`/api/v1/attractions/${inactive.attraction.slug}`)).status).toBe(
      404,
    );

    expect((await request(app).get("/api/v1/attractions/map?pageSize=101")).status).toBe(400);
    expect((await request(app).get("/api/v1/attractions/map?south=-2&west=36")).status).toBe(400);
    expect(
      (await request(app).get("/api/v1/attractions/map?category=missing-category")).body.items,
    ).toHaveLength(0);
  });

  it("supports review transitions, invalidates verification on edits, and archives without deletion", async () => {
    const adminToken = await createAdmin();
    const { attraction } = await createAttraction();
    const created = await createEntrance(adminToken, attraction.id, { identifier: "east-gate" });
    const entranceId = created.body.entrance.id as string;
    const source = await addSource(adminToken, entranceId);
    expect(source.status).toBe(201);

    const rejected = await request(app)
      .post(`/api/v1/admin/entrances/${entranceId}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reviewNotes: "The source does not establish the visitor entrance." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.entrance.verificationStatus).toBe("REJECTED");
    expect(rejected.body.entrance.reviewNotes).toBe(
      "The source does not establish the visitor entrance.",
    );
    expect(
      (await request(app).get(`/api/v1/attractions/${attraction.slug}`)).body.attraction.entrances,
    ).toHaveLength(0);

    expect((await verify(adminToken, entranceId)).status).toBe(400);
    expect((await approveSource(adminToken, entranceId, source.body.source.id)).status).toBe(200);
    expect((await verify(adminToken, entranceId)).status).toBe(200);
    const edited = await request(app)
      .patch(`/api/v1/admin/entrances/${entranceId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Updated entrance name" });
    expect(edited.status).toBe(200);
    expect(edited.body.entrance.verificationStatus).toBe("PENDING");
    expect(edited.body.entrance.verifiedAt).toBeNull();

    const invalidatedEvidence = await prisma.attractionEntranceSource.findUniqueOrThrow({
      where: { id: source.body.source.id },
    });
    expect(invalidatedEvidence.status).toBe("PENDING");
    expect(invalidatedEvidence.reviewedAt).toBeNull();
    expect((await verify(adminToken, entranceId)).status).toBe(400);
    expect((await approveSource(adminToken, entranceId, source.body.source.id)).status).toBe(200);
    expect((await verify(adminToken, entranceId)).status).toBe(200);
    const unverified = await request(app)
      .post(`/api/v1/admin/entrances/${entranceId}/unverify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reviewNotes: "Rechecking the location source." });
    expect(unverified.status).toBe(200);
    expect(unverified.body.entrance.verificationStatus).toBe("PENDING");
    expect((await request(app).get("/api/v1/attractions/map")).body.items).toHaveLength(0);

    expect((await verify(adminToken, entranceId)).status).toBe(200);
    const changedSource = await request(app)
      .patch(`/api/v1/admin/entrances/${entranceId}/sources/${source.body.source.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ publisher: "Updated source publisher" });
    expect(changedSource.status).toBe(200);
    expect(
      (await prisma.attractionEntrance.findUniqueOrThrow({ where: { id: entranceId } }))
        .verificationStatus,
    ).toBe("PENDING");
    expect((await verify(adminToken, entranceId)).status).toBe(400);
    expect((await approveSource(adminToken, entranceId, source.body.source.id)).status).toBe(200);
    expect((await verify(adminToken, entranceId)).status).toBe(200);

    const rejectedSource = await request(app)
      .post(`/api/v1/admin/entrances/${entranceId}/sources/${source.body.source.id}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reviewNotes: "This source cannot confirm the coordinate." });
    expect(rejectedSource.status).toBe(200);
    expect(rejectedSource.body.source.status).toBe("REJECTED");
    expect(
      (await prisma.attractionEntrance.findUniqueOrThrow({ where: { id: entranceId } }))
        .verificationStatus,
    ).toBe("PENDING");

    const replacementEvidence = await addSource(adminToken, entranceId);
    await approveSource(adminToken, entranceId, replacementEvidence.body.source.id);
    expect((await verify(adminToken, entranceId)).status).toBe(200);
    const archivedSource = await request(app)
      .post(
        `/api/v1/admin/entrances/${entranceId}/sources/${replacementEvidence.body.source.id}/archive`,
      )
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(archivedSource.status).toBe(200);
    expect(
      (await prisma.attractionEntrance.findUniqueOrThrow({ where: { id: entranceId } }))
        .verificationStatus,
    ).toBe("PENDING");

    expect((await verify(adminToken, entranceId)).status).toBe(400);
    const newSource = await addSource(adminToken, entranceId);
    expect(newSource.status).toBe(201);
    await approveSource(adminToken, entranceId, newSource.body.source.id);
    expect((await verify(adminToken, entranceId)).status).toBe(200);

    await expect(prisma.attraction.delete({ where: { id: attraction.id } })).rejects.toThrow();
    const archived = await request(app)
      .post(`/api/v1/admin/entrances/${entranceId}/archive`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});
    expect(archived.status).toBe(200);
    expect(archived.body.entrance.verificationStatus).toBe("ARCHIVED");
    expect(archived.body.entrance.archivedByUserId).toBeDefined();
    expect((await request(app).get("/api/v1/attractions/map")).body.items).toHaveLength(0);
    expect(
      (await request(app).get(`/api/v1/attractions/${attraction.slug}`)).body.attraction.entrances,
    ).toHaveLength(0);
    const archivedEdit = await request(app)
      .patch(`/api/v1/admin/entrances/${entranceId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "No longer editable" });
    expect(archivedEdit.status).toBe(409);
  });

  it("paginates verified public map entrances across stable pages", async () => {
    const adminToken = await createAdmin();
    const { attraction } = await createAttraction();
    const first = await createEntrance(adminToken, attraction.id, {
      identifier: "first-entrance",
      name: "First verified entrance",
    });
    const second = await createEntrance(adminToken, attraction.id, {
      identifier: "second-entrance",
      name: "Second verified entrance",
    });
    for (const entranceId of [
      first.body.entrance.id as string,
      second.body.entrance.id as string,
    ]) {
      const evidence = await addSource(adminToken, entranceId);
      expect((await approveSource(adminToken, entranceId, evidence.body.source.id)).status).toBe(
        200,
      );
      expect((await verify(adminToken, entranceId)).status).toBe(200);
    }

    const pageOne = await request(app).get("/api/v1/attractions/map?page=1&pageSize=1");
    const pageTwo = await request(app).get("/api/v1/attractions/map?page=2&pageSize=1");
    expect(pageOne.status).toBe(200);
    expect(pageTwo.status).toBe(200);
    expect(pageOne.body.items).toHaveLength(1);
    expect(pageTwo.body.items).toHaveLength(1);
    expect(pageOne.body.pagination).toMatchObject({
      page: 1,
      pageSize: 1,
      totalItems: 2,
      totalPages: 2,
    });
    expect(pageTwo.body.pagination).toMatchObject({
      page: 2,
      pageSize: 1,
      totalItems: 2,
      totalPages: 2,
    });
    expect(pageOne.body.items[0].location.id).not.toBe(pageTwo.body.items[0].location.id);
    expect([
      pageOne.body.items[0].location.identifier,
      pageTwo.body.items[0].location.identifier,
    ]).toEqual(["first-entrance", "second-entrance"]);
  });
});
