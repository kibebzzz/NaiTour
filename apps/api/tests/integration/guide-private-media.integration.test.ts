import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.ts";
import { prisma } from "../../src/db/prisma.ts";
import {
  toAdminGuideDocumentMetadata,
  toGuideDocumentOwnerView,
} from "../../src/storage/private-media.ts";

const generatedEmails: string[] = [];
const generatedGuideIds: string[] = [];
const configuredDatabase = new URL(env.DATABASE_URL);

if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Guide private-media integration tests require local naitour_test.");
}

function uniqueEmail() {
  const email = `guide-private-media-${randomUUID()}@example.test`;
  generatedEmails.push(email);
  return email;
}

async function createGuide(displayName: string) {
  const user = await prisma.user.create({
    data: {
      email: uniqueEmail(),
      passwordHash: "synthetic-integration-test-hash",
      role: "GUIDE",
      guideProfile: { create: { displayName } },
    },
  });
  generatedGuideIds.push(user.id);
  return user;
}

beforeAll(async () => {
  await prisma.$connect();
  const rows = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  if (rows[0]?.database_name !== "naitour_test") {
    throw new Error("Guide private-media tests stopped outside naitour_test.");
  }
});

afterEach(async () => {
  if (generatedGuideIds.length > 0) {
    await prisma.guideProfile.updateMany({
      where: { userId: { in: [...generatedGuideIds] } },
      data: { publicPhotoAssetId: null },
    });
    await prisma.guideVerificationDocument.deleteMany({
      where: { guideUserId: { in: [...generatedGuideIds] } },
    });
    await prisma.guideProfilePhotoAsset.deleteMany({
      where: { guideUserId: { in: [...generatedGuideIds] } },
    });
  }
  if (generatedEmails.length > 0) {
    await prisma.user.deleteMany({ where: { email: { in: [...generatedEmails] } } });
    generatedEmails.length = 0;
    generatedGuideIds.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("guide private-media schema foundation on naitour_test", () => {
  it("preserves the default DRAFT application and creates pending private asset metadata", async () => {
    const guide = await createGuide("Synthetic Media Test Guide");
    const profile = await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } });
    expect(profile.verificationStatus).toBe("DRAFT");
    expect(profile.publicPhotoAssetId).toBeNull();

    const photo = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: "a".repeat(64),
        mimeType: "image/webp",
        byteSize: 48_000,
        sha256: "b".repeat(64),
        width: 320,
        height: 320,
      },
    });
    const document = await prisma.guideVerificationDocument.create({
      data: {
        guideUserId: guide.id,
        documentType: "IDENTITY",
        storageKey: "c".repeat(64),
        mimeType: "application/pdf",
        byteSize: 180_000,
        sha256: "d".repeat(64),
      },
    });

    expect(photo.reviewStatus).toBe("PENDING");
    expect(document.reviewStatus).toBe("PENDING");
    expect(document.reviewedByUserId).toBeNull();
    expect(document.purgedAt).toBeNull();
  });

  it("prevents a guide profile from pointing at another guide's photo asset", async () => {
    const guideA = await createGuide("Synthetic Guide A");
    const guideB = await createGuide("Synthetic Guide B");
    const photoB = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guideB.id,
        storageKey: "e".repeat(64),
        mimeType: "image/jpeg",
        byteSize: 64_000,
        width: 300,
        height: 300,
      },
    });

    await expect(
      prisma.guideProfile.update({
        where: { userId: guideA.id },
        data: { publicPhotoAssetId: photoB.id },
      }),
    ).rejects.toBeTruthy();

    const profileA = await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guideA.id } });
    expect(profileA.publicPhotoAssetId).toBeNull();
  });

  it("enforces private-media size and content-type constraints in PostgreSQL", async () => {
    const guide = await createGuide("Synthetic Constraint Test Guide");

    await expect(
      prisma.guideVerificationDocument.create({
        data: {
          guideUserId: guide.id,
          documentType: "IDENTITY",
          storageKey: "f".repeat(64),
          mimeType: "text/html",
          byteSize: 1_000,
        },
      }),
    ).rejects.toBeTruthy();

    await expect(
      prisma.guideProfilePhotoAsset.create({
        data: {
          guideUserId: guide.id,
          storageKey: "0".repeat(64),
          mimeType: "image/png",
          byteSize: 5 * 1024 * 1024 + 1,
          width: 320,
          height: 320,
        },
      }),
    ).rejects.toBeTruthy();

    expect(await prisma.guideVerificationDocument.count({ where: { guideUserId: guide.id } })).toBe(
      0,
    );
    expect(await prisma.guideProfilePhotoAsset.count({ where: { guideUserId: guide.id } })).toBe(0);
  });

  it("serializes owner and admin metadata without exposing storage keys or file hashes", async () => {
    const guide = await createGuide("Synthetic Privacy Test Guide");
    const stored = await prisma.guideVerificationDocument.create({
      data: {
        guideUserId: guide.id,
        documentType: "IDENTITY",
        storageKey: "1".repeat(64),
        mimeType: "application/pdf",
        byteSize: 12_000,
        sha256: "2".repeat(64),
        privateReviewNote: "synthetic private note",
      },
    });

    const ownerView = toGuideDocumentOwnerView(stored);
    const adminView = toAdminGuideDocumentMetadata(stored);
    expect(ownerView).not.toHaveProperty("storageKey");
    expect(ownerView).not.toHaveProperty("sha256");
    expect(ownerView).not.toHaveProperty("privateReviewNote");
    expect(adminView).not.toHaveProperty("storageKey");
    expect(adminView).not.toHaveProperty("sha256");
    expect(adminView.privateReviewNote).toBe("synthetic private note");
  });
});
