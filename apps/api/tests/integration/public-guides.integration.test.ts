import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../src/app.ts";
import { env } from "../../src/config/env.ts";
import { prisma } from "../../src/db/prisma.ts";
import type { UserRole } from "../../src/generated/prisma/client.ts";

const configuredDatabase = new URL(env.DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Public guide discovery integration tests require local naitour_test.");
}

const syntheticPasswordHash = "synthetic-public-guide-test-hash";
const emailPrefix = `public-guide-${randomUUID()}-`;
const userIds: string[] = [];
const emails: string[] = [];
const completeProfile = {
  bio: "I lead thoughtful experiences through Nairobi history, culture, and nature.",
  phone: "+254700123456",
  languages: ["English", "Kiswahili"],
  guidingSpecializations: ["Heritage walks", "Urban nature"],
  serviceAreas: ["Karen", "Museum Hill"],
  experienceSummary: "I have several years of experience guiding community walking tours.",
};

function uniqueEmail(role: string) {
  const email = `${emailPrefix}${role}-${randomUUID()}@example.test`;
  emails.push(email);
  return email;
}

async function createGuide(options: {
  name: string;
  status?: "DRAFT" | "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  isActive?: boolean;
  role?: UserRole;
  specialization?: string;
  serviceArea?: string;
}) {
  const user = await prisma.user.create({
    data: {
      email: uniqueEmail("guide"),
      passwordHash: syntheticPasswordHash,
      role: options.role ?? "GUIDE",
      isActive: options.isActive ?? true,
      guideProfile: {
        create: {
          ...completeProfile,
          ...(options.specialization ? { guidingSpecializations: [options.specialization] } : {}),
          ...(options.serviceArea ? { serviceAreas: [options.serviceArea] } : {}),
          displayName: options.name,
          verificationStatus: options.status ?? "VERIFIED",
          ...((options.status ?? "VERIFIED") === "VERIFIED" ? { verifiedAt: new Date() } : {}),
        },
      },
    },
  });
  userIds.push(user.id);
  return user;
}

async function cleanStaleSyntheticFixtures() {
  const fixtures = await prisma.user.findMany({
    where: { email: { startsWith: emailPrefix }, passwordHash: syntheticPasswordHash },
    select: { id: true },
  });
  const ids = fixtures.map((fixture) => fixture.id);
  if (ids.length === 0) return;
  await prisma.guideVerificationHistory.deleteMany({
    where: { OR: [{ guideUserId: { in: ids } }, { actorUserId: { in: ids } }] },
  });
  await prisma.guideProfile.updateMany({
    where: { userId: { in: ids } },
    data: { publicPhotoAssetId: null, verifiedByUserId: null },
  });
  await prisma.guideVerificationDocument.deleteMany({ where: { guideUserId: { in: ids } } });
  await prisma.guideProfilePhotoAsset.deleteMany({ where: { guideUserId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

async function attachPrivateEvidence(guideUserId: string) {
  const document = await prisma.guideVerificationDocument.create({
    data: {
      guideUserId,
      documentType: "IDENTITY",
      storageKey: randomBytes(32).toString("hex"),
      mimeType: "application/pdf",
      byteSize: 128,
      reviewStatus: "APPROVED",
      privateReviewNote: "private reviewer note sentinel",
      reviewedAt: new Date(),
    },
  });
  const photo = await prisma.guideProfilePhotoAsset.create({
    data: {
      guideUserId,
      storageKey: randomBytes(32).toString("hex"),
      mimeType: "image/webp",
      byteSize: 128,
      reviewStatus: "APPROVED",
      privateReviewNote: "private photo review sentinel",
      reviewedAt: new Date(),
    },
  });
  await prisma.guideProfile.update({
    where: { userId: guideUserId },
    data: { publicPhotoAssetId: photo.id },
  });
  return { document, photo };
}

beforeAll(async () => {
  await prisma.$connect();
  const [row] = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  if (row?.database_name !== "naitour_test") {
    throw new Error("Public guide discovery tests stopped outside naitour_test.");
  }
  await cleanStaleSyntheticFixtures();
});

afterEach(async () => {
  if (userIds.length) {
    const ids = [...userIds];
    await prisma.guideVerificationHistory.deleteMany({
      where: { OR: [{ guideUserId: { in: ids } }, { actorUserId: { in: ids } }] },
    });
    await prisma.guideProfile.updateMany({
      where: { userId: { in: ids } },
      data: { publicPhotoAssetId: null, verifiedByUserId: null },
    });
    await prisma.guideVerificationDocument.deleteMany({ where: { guideUserId: { in: ids } } });
    await prisma.guideProfilePhotoAsset.deleteMany({ where: { guideUserId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  userIds.length = 0;
  emails.length = 0;
});

afterAll(async () => prisma.$disconnect());

describe("public guide discovery API (naitour_test only)", () => {
  it("lists and details only active, currently verified guides with explicit public fields", async () => {
    const eligible = await createGuide({ name: `${emailPrefix}Verified Guide` });
    const { document, photo } = await attachPrivateEvidence(eligible.id);
    await createGuide({ name: `${emailPrefix}Pending`, status: "PENDING" });
    await createGuide({ name: `${emailPrefix}Draft`, status: "DRAFT" });
    await createGuide({ name: `${emailPrefix}Rejected`, status: "REJECTED" });
    await createGuide({ name: `${emailPrefix}Suspended`, status: "SUSPENDED" });
    await createGuide({ name: `${emailPrefix}Inactive`, isActive: false });
    await createGuide({ name: `${emailPrefix}RoleChanged`, role: "TOURIST" });

    const list = await request(app)
      .get(`/api/v1/guides?q=${encodeURIComponent(emailPrefix)}&page=1&pageSize=20`)
      .expect(200);
    expect(list.headers["cache-control"]).toBe("no-store");
    expect(list.body.guides).toHaveLength(1);
    expect(list.body.guides[0]).toMatchObject({
      id: eligible.id,
      displayName: `${emailPrefix}Verified Guide`,
      isVerified: true,
      profilePhotoUrl: `/api/v1/guides/${eligible.id}/profile-photo`,
      languages: completeProfile.languages,
      guidingSpecializations: completeProfile.guidingSpecializations,
      serviceAreas: completeProfile.serviceAreas,
    });
    expect(list.body.guides[0]).not.toHaveProperty("email");
    expect(list.body.guides[0]).not.toHaveProperty("phone");
    expect(list.body.guides[0]).not.toHaveProperty("verificationHistory");
    expect(JSON.stringify(list.body)).not.toContain(document.storageKey);
    expect(JSON.stringify(list.body)).not.toContain(photo.storageKey);
    expect(JSON.stringify(list.body)).not.toContain("private reviewer note sentinel");
    expect(JSON.stringify(list.body)).not.toContain("private photo review sentinel");
    expect(JSON.stringify(list.body)).not.toContain("filesystem");

    const detail = await request(app).get(`/api/v1/guides/${eligible.id}`).expect(200);
    expect(detail.headers["cache-control"]).toBe("no-store");
    expect(detail.body.guide).toMatchObject({ id: eligible.id, isVerified: true });
    expect(JSON.stringify(detail.body)).not.toContain(emails[0]);
    expect(JSON.stringify(detail.body)).not.toContain(completeProfile.phone);
    expect(JSON.stringify(detail.body)).not.toContain(document.storageKey);
    expect(JSON.stringify(detail.body)).not.toContain("private reviewer note sentinel");

    for (const ineligible of userIds.slice(1)) {
      await request(app).get(`/api/v1/guides/${ineligible}`).expect(404);
    }
  });

  it("searches and filters public fields with stable, bounded pagination", async () => {
    const guides = await Promise.all(
      ["Alpha", "Bravo", "Charlie"].map((suffix) =>
        createGuide({
          name: `${emailPrefix}${suffix}`,
          specialization: `${emailPrefix}heritage`,
          serviceArea: `${emailPrefix}zone`,
        }),
      ),
    );
    const firstPage = await request(app)
      .get(`/api/v1/guides?q=${encodeURIComponent(emailPrefix)}&page=1&pageSize=2`)
      .expect(200);
    const secondPage = await request(app)
      .get(`/api/v1/guides?q=${encodeURIComponent(emailPrefix)}&page=2&pageSize=2`)
      .expect(200);
    expect(firstPage.body.guides).toHaveLength(2);
    expect(secondPage.body.guides).toHaveLength(1);
    expect(firstPage.body.pagination).toMatchObject({ totalItems: 3, totalPages: 2 });
    expect(
      new Set([...firstPage.body.guides, ...secondPage.body.guides].map((g) => g.id)).size,
    ).toBe(3);

    const filtered = await request(app)
      .get(
        `/api/v1/guides?specialization=${encodeURIComponent(`${emailPrefix}HERITAGE`)}&serviceArea=${encodeURIComponent(`${emailPrefix}ZONE`)}`,
      )
      .expect(200);
    expect(filtered.body.guides.map((guide: { id: string }) => guide.id).sort()).toEqual(
      guides.map((guide) => guide.id).sort(),
    );
  });

  it("does not expose a guide after verification is invalidated even when approved evidence remains", async () => {
    const guide = await createGuide({ name: `${emailPrefix}Evidence Does Not Grant Access` });
    const { document } = await attachPrivateEvidence(guide.id);
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { verificationStatus: "DRAFT", verifiedAt: null, verifiedByUserId: null },
    });
    expect(
      (await prisma.guideVerificationDocument.findUniqueOrThrow({ where: { id: document.id } }))
        .reviewStatus,
    ).toBe("APPROVED");
    await request(app)
      .get(`/api/v1/guides?q=${encodeURIComponent("Evidence Does Not Grant Access")}`)
      .expect(200)
      .expect((response) => expect(response.body.guides).toHaveLength(0));
    await request(app).get(`/api/v1/guides/${guide.id}`).expect(404);
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(404);
  });
});
