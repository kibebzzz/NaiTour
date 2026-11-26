import express from "express";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import type { Response as SuperAgentResponse } from "superagent";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { UserRole } from "../../src/generated/prisma/client.ts";
import { createTestAccessToken, authRequestHeaders } from "./auth-test-utils.ts";
import { prisma } from "../../src/db/prisma.ts";
import { env } from "../../src/config/env.ts";
import { createAdminGuideMediaRouter } from "../../src/routes/admin-guide-media.ts";
import { adminGuideReviewRouter } from "../../src/routes/admin-guide-review.ts";
import { guideRouter } from "../../src/routes/guide.ts";
import { PrivateStorageError, type PrivateStorage } from "../../src/storage/private-storage.ts";
import {
  createGuidePrivateMediaRouter,
  createPublicGuidePhotoRouter,
} from "../../src/routes/guide-private-media.ts";
import { LocalPrivateStorage } from "../../src/storage/private-storage.ts";
import { processProfilePhoto } from "../../src/storage/private-media-processing.ts";

const generatedUserIds: string[] = [];
const generatedEmails: string[] = [];
const syntheticPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWOQrMiDIwbiOACZUw/xaFUHugAAAABJRU5ErkJggg==",
  "base64",
);
const syntheticPdf = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "ascii",
);
const configuredDatabase = new URL(env.DATABASE_URL);

if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Guide upload integration tests require local naitour_test.");
}

let storageRoot = "";
let storage!: LocalPrivateStorage;
let writeFailure: unknown = null;
const storageProxy: PrivateStorage = {
  writeObject: (...args) => {
    if (writeFailure) return Promise.reject(writeFailure);
    return storage.writeObject(...args);
  },
  openReadStream: (...args) => storage.openReadStream(...args),
  deleteObject: (...args) => storage.deleteObject(...args),
};
const app = express();
app.use(express.json());
app.use("/api/v1/guides", createPublicGuidePhotoRouter(storageProxy));
app.use("/api/v1/guide", guideRouter);
app.use("/api/v1/guide", createGuidePrivateMediaRouter(storageProxy));
app.use("/api/v1/admin", createAdminGuideMediaRouter(storageProxy));
app.use("/api/v1/admin", adminGuideReviewRouter);

function uniqueEmail(role: string) {
  const email = `guide-media-${role.toLowerCase()}-${randomUUID()}@example.test`;
  generatedEmails.push(email);
  return email;
}

async function createUser(role: UserRole, displayName = `Synthetic ${role}`) {
  const user = await prisma.user.create({
    data: {
      email: uniqueEmail(role),
      passwordHash: "synthetic-integration-test-hash",
      role,
      ...(role === "GUIDE" ? { guideProfile: { create: { displayName } } } : {}),
    },
  });
  generatedUserIds.push(user.id);
  return { user, token: await createTestAccessToken(user.id, role) };
}

function withAuth(token: string) {
  return { ...authRequestHeaders, Authorization: `Bearer ${token}` };
}

function parseBuffer(
  response: SuperAgentResponse,
  callback: (error: Error | null, data?: Buffer) => void,
) {
  const chunks: Buffer[] = [];
  response.on("data", (chunk: Buffer | string) =>
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
  );
  response.on("end", () => callback(null, Buffer.concat(chunks)));
  response.on("error", (error) => callback(error as Error));
}

async function cleanupSyntheticUsers(ids: string[], deleteStoredFiles: boolean) {
  if (ids.length === 0) return;
  const documentRows = await prisma.guideVerificationDocument.findMany({
    where: { guideUserId: { in: ids } },
    select: { storageKey: true },
  });
  const photoRows = await prisma.guideProfilePhotoAsset.findMany({
    where: { guideUserId: { in: ids } },
    select: { storageKey: true },
  });
  if (deleteStoredFiles) {
    for (const key of [...documentRows, ...photoRows].flatMap((row) => row.storageKey ?? [])) {
      await storage.deleteObject(key).catch(() => undefined);
    }
  }
  await prisma.guideProfile.updateMany({
    where: { userId: { in: ids } },
    data: { publicPhotoAssetId: null },
  });
  await prisma.adminAuditEvent.deleteMany({ where: { actorUserId: { in: ids } } });
  await prisma.authSession.deleteMany({ where: { userId: { in: ids } } });
  await prisma.guideVerificationHistory.deleteMany({
    where: { OR: [{ guideUserId: { in: ids } }, { actorUserId: { in: ids } }] },
  });
  await prisma.guideVerificationDocument.deleteMany({ where: { guideUserId: { in: ids } } });
  await prisma.guideProfilePhotoAsset.deleteMany({ where: { guideUserId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

async function cleanPreviousSyntheticFixtures() {
  const previousUsers = await prisma.user.findMany({
    where: {
      email: { startsWith: "guide-media-" },
      passwordHash: "synthetic-integration-test-hash",
    },
    select: { id: true },
  });
  await cleanupSyntheticUsers(
    previousUsers.map((user) => user.id),
    false,
  );
}

beforeAll(async () => {
  await prisma.$connect();
  const rows = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  if (rows[0]?.database_name !== "naitour_test") {
    throw new Error("Guide upload integration tests stopped outside naitour_test.");
  }
  await cleanPreviousSyntheticFixtures();
  storageRoot = await mkdtemp(join(tmpdir(), "naitour-guide-upload-test-"));
  storage = new LocalPrivateStorage({ root: join(storageRoot, "private-media") });
});

afterEach(async () => {
  writeFailure = null;
  if (generatedUserIds.length > 0) {
    const ids = [...generatedUserIds];
    await cleanupSyntheticUsers(ids, true);
    generatedUserIds.length = 0;
    generatedEmails.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
  if (storageRoot) await rm(storageRoot, { recursive: true, force: true });
});

describe("guide upload and private access routes on naitour_test", () => {
  it("returns safe storage-unavailable responses for local storage failures", async () => {
    const { user: guide, token } = await createUser("GUIDE");
    const permissionFailure = Object.assign(new Error("EACCES C:\\private\\synthetic-path"), {
      code: "EACCES",
    });
    writeFailure = permissionFailure;
    const photo = await request(app)
      .post("/api/v1/guide/profile-photo")
      .set(withAuth(token))
      .attach("file", syntheticPng, { filename: "synthetic.png", contentType: "image/png" })
      .expect(503);
    expect(photo.body.error).toMatchObject({ code: "PRIVATE_STORAGE_UNAVAILABLE" });
    expect(JSON.stringify(photo.body)).not.toContain("synthetic-path");

    writeFailure = new PrivateStorageError("C:\\private\\synthetic-config-path");
    const document = await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(token))
      .field("documentType", "IDENTITY")
      .attach("file", syntheticPdf, { filename: "synthetic.pdf", contentType: "application/pdf" })
      .expect(503);
    expect(document.body.error).toMatchObject({ code: "PRIVATE_STORAGE_UNAVAILABLE" });
    expect(JSON.stringify(document.body)).not.toContain("synthetic-config-path");
    expect(await prisma.guideProfilePhotoAsset.count({ where: { guideUserId: guide.id } })).toBe(0);
    expect(await prisma.guideVerificationDocument.count({ where: { guideUserId: guide.id } })).toBe(
      0,
    );
  });

  it("returns 404 for an approved public photo immediately after guide suspension", async () => {
    const { user: guide } = await createUser("GUIDE", "Synthetic Suspension Guide");
    const { token: adminToken } = await createUser("ADMIN");
    const normalized = await processProfilePhoto(syntheticPng, "image/png");
    const stored = await storage.writeObject(
      (await import("node:stream")).Readable.from([normalized.buffer]),
      normalized.byteSize,
    );
    const photo = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: stored.storageKey,
        mimeType: normalized.mimeType,
        byteSize: normalized.byteSize,
        sha256: normalized.sha256,
        width: normalized.width,
        height: normalized.height,
        reviewStatus: "APPROVED",
      },
    });
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: {
        verificationStatus: "VERIFIED",
        verifiedAt: new Date(),
        publicPhotoAssetId: photo.id,
      },
    });
    const publicPhoto = await request(app)
      .get(`/api/v1/guides/${guide.id}/profile-photo`)
      .expect(200);
    expect(publicPhoto.headers["cache-control"]).toContain("no-store");

    await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/suspend`)
      .set(withAuth(adminToken))
      .send({
        privateNote: "Synthetic suspension regression test.",
        applicantFeedback: "This synthetic guide was suspended for the access regression check.",
      })
      .expect(200);
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(404);
  });

  it("returns 404 for an approved public photo immediately after verified-profile invalidation", async () => {
    const { user: guide, token } = await createUser("GUIDE", "Synthetic Invalidation Guide");
    const normalized = await processProfilePhoto(syntheticPng, "image/png");
    const stored = await storage.writeObject(
      (await import("node:stream")).Readable.from([normalized.buffer]),
      normalized.byteSize,
    );
    const photo = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: stored.storageKey,
        mimeType: normalized.mimeType,
        byteSize: normalized.byteSize,
        sha256: normalized.sha256,
        width: normalized.width,
        height: normalized.height,
        reviewStatus: "APPROVED",
      },
    });
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: {
        verificationStatus: "VERIFIED",
        verifiedAt: new Date(),
        publicPhotoAssetId: photo.id,
      },
    });
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(200);

    await request(app)
      .patch("/api/v1/guide/application")
      .set(withAuth(token))
      .send({ bio: "I have updated my synthetic profile and require verification review again." })
      .expect(200);
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(404);
  });

  it("keeps photo replacements pending and serves only the previously selected approved photo publicly", async () => {
    const { user: guide, token } = await createUser("GUIDE");
    const { token: adminToken } = await createUser("ADMIN");
    const normalized = await processProfilePhoto(syntheticPng, "image/png");
    const oldFile = await storage.writeObject(
      (await import("node:stream")).Readable.from([normalized.buffer]),
      normalized.byteSize,
    );
    const oldPhoto = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: oldFile.storageKey,
        mimeType: normalized.mimeType,
        byteSize: normalized.byteSize,
        sha256: normalized.sha256,
        width: normalized.width,
        height: normalized.height,
        reviewStatus: "APPROVED",
      },
    });
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: {
        verificationStatus: "VERIFIED",
        verifiedAt: new Date(),
        publicPhotoAssetId: oldPhoto.id,
      },
    });

    const uploaded = await request(app)
      .post("/api/v1/guide/profile-photo")
      .set(withAuth(token))
      .attach("file", syntheticPng, { filename: "../../unsafe-name.png", contentType: "image/png" })
      .expect(201);
    expect(uploaded.body.photo.reviewStatus).toBe("PENDING");
    expect(uploaded.body.photo).not.toHaveProperty("storageKey");
    expect(uploaded.body.photo).not.toHaveProperty("sha256");
    expect(uploaded.body.photo).not.toHaveProperty("originalName");

    const profile = await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } });
    expect(profile.verificationStatus).toBe("VERIFIED");
    expect(profile.publicPhotoAssetId).toBe(oldPhoto.id);
    const publicResponse = await request(app)
      .get(`/api/v1/guides/${guide.id}/profile-photo`)
      .expect(200);
    expect(publicResponse.headers["content-type"]).toContain("image/webp");
    expect(publicResponse.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    await prisma.user.update({ where: { id: guide.id }, data: { role: "TOURIST" } });
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(404);
    await prisma.user.update({ where: { id: guide.id }, data: { role: "GUIDE" } });
    await prisma.user.update({ where: { id: guide.id }, data: { isActive: false } });
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(404);
    await prisma.user.update({ where: { id: guide.id }, data: { isActive: true } });

    const firstPendingPhotoId = uploaded.body.photo.id as string;
    const secondUploaded = await request(app)
      .post("/api/v1/guide/profile-photo")
      .set(withAuth(token))
      .attach("file", syntheticPng, { filename: "replacement.png", contentType: "image/png" })
      .expect(201);
    const firstPendingPhoto = await prisma.guideProfilePhotoAsset.findUniqueOrThrow({
      where: { id: firstPendingPhotoId },
    });
    expect(firstPendingPhoto.reviewStatus).toBe("PURGED");
    expect(secondUploaded.body.photo.reviewStatus).toBe("PENDING");
    expect(
      (await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } }))
        .publicPhotoAssetId,
    ).toBe(oldPhoto.id);
    const adminPendingPhoto = await request(app)
      .get(`/api/v1/admin/guide-profile-photos/${secondUploaded.body.photo.id}/content`)
      .set(withAuth(adminToken))
      .expect(200);
    expect(adminPendingPhoto.headers["content-type"]).toContain("image/webp");
    expect(adminPendingPhoto.headers["cache-control"]).toContain("no-store");
  });

  it("enforces owner-only document listing and retrieval, ADMIN retrieval, and safe attachment headers", async () => {
    const { token: guideAToken } = await createUser("GUIDE", "Synthetic Guide A");
    const { token: guideBToken } = await createUser("GUIDE", "Synthetic Guide B");
    const { token: touristToken } = await createUser("TOURIST");
    const { token: adminToken } = await createUser("ADMIN");
    const uploaded = await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(guideAToken))
      .field("documentType", "IDENTITY")
      .attach("file", syntheticPdf, {
        filename: "../../private-id.pdf",
        contentType: "application/pdf",
      })
      .expect(201);
    const documentId = uploaded.body.document.id as string;
    expect(uploaded.body.document).not.toHaveProperty("storageKey");
    expect(uploaded.body.document).not.toHaveProperty("sha256");
    expect(uploaded.body.document).not.toHaveProperty("privateReviewNote");

    const list = await request(app)
      .get("/api/v1/guide/verification-documents?page=1&pageSize=50")
      .set(withAuth(guideAToken))
      .expect(200);
    expect(list.body.documents).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain("storageKey");

    await request(app)
      .get(`/api/v1/guide/verification-documents/${documentId}/content`)
      .set(withAuth(guideBToken))
      .expect(404);
    await request(app)
      .get(`/api/v1/guide/verification-documents/${documentId}/content`)
      .set(withAuth(touristToken))
      .expect(403);
    await request(app)
      .get("/api/v1/guide/verification-documents")
      .set(withAuth(touristToken))
      .expect(403);
    await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(touristToken))
      .field("documentType", "IDENTITY")
      .attach("file", syntheticPdf, { filename: "denied.pdf", contentType: "application/pdf" })
      .expect(403);
    await request(app).get("/api/v1/guide/verification-documents").expect(401);
    expect(
      (
        await request(app)
          .get("/api/v1/guide/verification-documents")
          .set(withAuth(guideBToken))
          .expect(200)
      ).body.documents,
    ).toHaveLength(0);
    await request(app)
      .get(`/api/v1/admin/guide-verification-documents/${documentId}/content`)
      .set(withAuth(touristToken))
      .expect(403);
    await request(app)
      .get(`/api/v1/guide/verification-documents/${documentId}/content`)
      .expect(401);

    const ownerDownload = await request(app)
      .get(`/api/v1/guide/verification-documents/${documentId}/content`)
      .set(withAuth(guideAToken))
      .buffer(true)
      .parse(parseBuffer)
      .expect(200);
    expect(ownerDownload.body).toEqual(syntheticPdf);
    expect(ownerDownload.headers["cache-control"]).toContain("no-store");
    expect(ownerDownload.headers["content-disposition"]).toBe(
      'attachment; filename="verification-document.pdf"',
    );
    expect(ownerDownload.headers["content-security-policy"]).toContain("sandbox");

    const adminDownload = await request(app)
      .get(`/api/v1/admin/guide-verification-documents/${documentId}/content`)
      .set(withAuth(adminToken))
      .buffer(true)
      .parse(parseBuffer)
      .expect(200);
    expect(adminDownload.body).toEqual(syntheticPdf);

    await request(app)
      .put(`/api/v1/guide/verification-documents/${documentId}`)
      .set(withAuth(guideBToken))
      .attach("file", syntheticPdf, { filename: "replacement.pdf", contentType: "application/pdf" })
      .expect(404);
    const failedDuplicate = await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(guideAToken))
      .field("documentType", "IDENTITY")
      .attach("file", syntheticPdf, { filename: "duplicate.pdf", contentType: "application/pdf" })
      .expect(409);
    expect(failedDuplicate.body.error.code).toBe("IDENTITY_DOCUMENT_EXISTS");
    expect(await readdir(storage.root)).toHaveLength(1);
  });

  it("replaces and deletes owner documents safely, purges bytes, and revokes VERIFIED status", async () => {
    const { user: guide, token } = await createUser("GUIDE");
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { verificationStatus: "VERIFIED", verifiedAt: new Date() },
    });
    const uploaded = await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(token))
      .field("documentType", "IDENTITY")
      .attach("file", syntheticPdf, { filename: "identity.pdf", contentType: "application/pdf" })
      .expect(201);
    const profile = await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } });
    expect(profile.verificationStatus).toBe("DRAFT");
    expect(profile.verifiedAt).toBeNull();
    expect(
      await prisma.guideVerificationHistory.findFirst({
        where: { guideUserId: guide.id, eventType: "VERIFIED_PROFILE_EDITED" },
      }),
    ).not.toBeNull();

    const oldId = uploaded.body.document.id as string;
    const replaced = await request(app)
      .put(`/api/v1/guide/verification-documents/${oldId}`)
      .set(withAuth(token))
      .attach("file", syntheticPng, { filename: "replacement.png", contentType: "image/png" })
      .expect(200);
    expect(replaced.body.document.id).not.toBe(oldId);
    expect(replaced.body.document.reviewStatus).toBe("PENDING");
    const oldRecord = await prisma.guideVerificationDocument.findUniqueOrThrow({
      where: { id: oldId },
    });
    expect(oldRecord.reviewStatus).toBe("PURGED");
    expect(oldRecord.storageKey).toBeNull();
    await request(app)
      .get(`/api/v1/guide/verification-documents/${oldId}/content`)
      .set(withAuth(token))
      .expect(404);

    const removed = await request(app)
      .delete(`/api/v1/guide/verification-documents/${replaced.body.document.id}`)
      .set(withAuth(token))
      .expect(200);
    expect(removed.body.reviewStatus).toBe("PURGED");
    const latest = await prisma.guideVerificationDocument.findUniqueOrThrow({
      where: { id: replaced.body.document.id },
    });
    expect(latest.storageKey).toBeNull();
    expect(latest.purgedAt).not.toBeNull();
  });

  it("rejects invalid file content, document mutations while locked, and oversized multipart uploads", async () => {
    const { user: guide, token } = await createUser("GUIDE");
    const forged = await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(token))
      .field("documentType", "IDENTITY")
      .attach("file", Buffer.from("not a PDF"), {
        filename: "fake.pdf",
        contentType: "application/pdf",
      })
      .expect(400);
    expect(forged.body.error.code).toBe("INVALID_FILE_SIGNATURE");

    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { verificationStatus: "PENDING" },
    });
    await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(token))
      .field("documentType", "IDENTITY")
      .attach("file", syntheticPdf, { filename: "identity.pdf", contentType: "application/pdf" })
      .expect(409);
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { verificationStatus: "SUSPENDED" },
    });
    await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(token))
      .field("documentType", "IDENTITY")
      .attach("file", syntheticPdf, { filename: "identity.pdf", contentType: "application/pdf" })
      .expect(409);
    expect(await prisma.guideVerificationDocument.count({ where: { guideUserId: guide.id } })).toBe(
      0,
    );

    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { verificationStatus: "DRAFT" },
    });
    await request(app)
      .post("/api/v1/guide/profile-photo")
      .set(withAuth(token))
      .attach("file", Buffer.alloc(5 * 1024 * 1024 + 1), {
        filename: "large.png",
        contentType: "image/png",
      })
      .expect(413);
    expect(await prisma.guideProfilePhotoAsset.count({ where: { guideUserId: guide.id } })).toBe(0);
    expect(await readdir(storage.root)).toHaveLength(0);
  });

  it("prevents private document access through the public photo route for unverified or inactive guides", async () => {
    const { user: guide } = await createUser("GUIDE");
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(404);
    await prisma.user.update({ where: { id: guide.id }, data: { isActive: false } });
    await request(app).get(`/api/v1/guides/${guide.id}/profile-photo`).expect(404);
  });

  it("enforces the five-active-document limit without leaving a sixth row or file", async () => {
    const { user: guide, token } = await createUser("GUIDE");
    const types = [
      "IDENTITY",
      "PROFESSIONAL_LICENSE",
      "PROFESSIONAL_LICENSE",
      "QUALIFICATION",
      "QUALIFICATION",
    ];
    for (const documentType of types) {
      await request(app)
        .post("/api/v1/guide/verification-documents")
        .set(withAuth(token))
        .field("documentType", documentType)
        .attach("file", syntheticPdf, { filename: "synthetic.pdf", contentType: "application/pdf" })
        .expect(201);
    }
    const rejected = await request(app)
      .post("/api/v1/guide/verification-documents")
      .set(withAuth(token))
      .field("documentType", "QUALIFICATION")
      .attach("file", syntheticPdf, { filename: "sixth.pdf", contentType: "application/pdf" })
      .expect(409);
    expect(rejected.body.error.code).toBe("DOCUMENT_LIMIT_REACHED");
    expect(await prisma.guideVerificationDocument.count({ where: { guideUserId: guide.id } })).toBe(
      5,
    );
    expect(await readdir(storage.root)).toHaveLength(5);
  });
});
