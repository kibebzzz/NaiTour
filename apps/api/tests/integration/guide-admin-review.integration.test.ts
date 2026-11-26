import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../src/app.ts";
import { env } from "../../src/config/env.ts";
import { prisma } from "../../src/db/prisma.ts";
import { authRequestHeaders, createTestAccessToken } from "./auth-test-utils.ts";

const configuredDatabase = new URL(env.DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Guide administrator review integration tests require local naitour_test.");
}

const emails: string[] = [];
const userIds: string[] = [];
const guideIds: string[] = [];
const identityDocumentIds: string[] = [];
const photoIds: string[] = [];
const syntheticPasswordHash = "synthetic-admin-review-test-hash";
const completeProfile = {
  displayName: "Synthetic Review Guide",
  bio: "I lead thoughtful experiences through Nairobi's history, culture, and nature.",
  languages: ["English", "Kiswahili"],
  guidingSpecializations: ["Culture", "Urban nature"],
  serviceAreas: ["Nairobi CBD", "Karen"],
  experienceSummary: "I have several years of experience guiding local walking tours.",
};

function email() {
  const value = `guide-admin-review-${randomUUID()}@example.test`;
  emails.push(value);
  return value;
}

async function user(role: "ADMIN" | "GUIDE" | "TOURIST") {
  const record = await prisma.user.create({
    data: {
      email: email(),
      passwordHash: syntheticPasswordHash,
      role,
      ...(role === "GUIDE" ? { guideProfile: { create: { ...completeProfile } } } : {}),
    },
  });
  userIds.push(record.id);
  if (role === "GUIDE") guideIds.push(record.id);
  return record;
}

async function token(id: string, role: "ADMIN" | "GUIDE" | "TOURIST") {
  return createTestAccessToken(id, role);
}

async function identityDocument(
  guideUserId: string,
  adminId: string,
  reviewStatus: "PENDING" | "APPROVED" = "PENDING",
) {
  const record = await prisma.guideVerificationDocument.create({
    data: {
      guideUserId,
      documentType: "IDENTITY",
      storageKey: randomBytes(32).toString("hex"),
      mimeType: "application/pdf",
      byteSize: 128,
      reviewStatus,
      ...(reviewStatus === "APPROVED" ? { reviewedAt: new Date(), reviewedByUserId: adminId } : {}),
    },
  });
  identityDocumentIds.push(record.id);
  return record;
}

async function setPending(guideUserId: string) {
  await prisma.guideProfile.update({
    where: { userId: guideUserId },
    data: { verificationStatus: "PENDING", verificationSubmittedAt: new Date() },
  });
}

async function cleanStaleSyntheticFixtures() {
  const fixtures = await prisma.user.findMany({
    where: {
      email: { startsWith: "guide-admin-review-" },
      passwordHash: syntheticPasswordHash,
    },
    select: { id: true },
  });
  const ids = fixtures.map((fixture) => fixture.id);
  if (ids.length === 0) return;
  await prisma.adminAuditEvent.deleteMany({ where: { actorUserId: { in: ids } } });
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

async function adminRequest(adminId: string) {
  return { ...authRequestHeaders, Authorization: `Bearer ${await token(adminId, "ADMIN")}` };
}

async function logEvidenceAccess(adminId: string, evidenceId: string, type: "DOCUMENT" | "PHOTO") {
  await prisma.adminAuditEvent.create({
    data: {
      actorUserId: adminId,
      action:
        type === "DOCUMENT" ? "PRIVATE_GUIDE_DOCUMENT_ACCESSED" : "PRIVATE_GUIDE_PHOTO_ACCESSED",
      targetType: type === "DOCUMENT" ? "GUIDE_VERIFICATION_DOCUMENT" : "GUIDE_PROFILE_PHOTO",
      targetId: evidenceId,
    },
  });
}

beforeAll(async () => {
  await prisma.$connect();
  const [row] = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  if (row?.database_name !== "naitour_test") {
    throw new Error("Guide administrator review tests stopped outside naitour_test.");
  }
  await cleanStaleSyntheticFixtures();
});

afterEach(async () => {
  if (userIds.length) {
    await prisma.adminAuditEvent.deleteMany({ where: { actorUserId: { in: userIds } } });
  }
  if (guideIds.length) {
    await prisma.guideVerificationHistory.deleteMany({
      where: { OR: [{ guideUserId: { in: guideIds } }, { actorUserId: { in: userIds } }] },
    });
    await prisma.guideProfile.updateMany({
      where: { userId: { in: guideIds } },
      data: { publicPhotoAssetId: null, verifiedByUserId: null },
    });
    await prisma.guideVerificationDocument.deleteMany({ where: { guideUserId: { in: guideIds } } });
    await prisma.guideProfilePhotoAsset.deleteMany({ where: { guideUserId: { in: guideIds } } });
  }
  if (emails.length) {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  }
  emails.length = 0;
  userIds.length = 0;
  guideIds.length = 0;
  identityDocumentIds.length = 0;
  photoIds.length = 0;
});

afterAll(async () => prisma.$disconnect());

describe("ADMIN guide verification review API (naitour_test only)", () => {
  it("restricts queues and review operations to authenticated administrators", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    const tourist = await user("TOURIST");
    const guideToken = await token(guide.id, "GUIDE");
    const touristToken = await token(tourist.id, "TOURIST");
    const guideProfile = await prisma.guideProfile.findUniqueOrThrow({
      where: { userId: guide.id },
    });
    const photo = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: randomBytes(32).toString("hex"),
        mimeType: "image/webp",
        byteSize: 1200,
        width: 200,
        height: 200,
      },
    });
    photoIds.push(photo.id);
    const document = await identityDocument(guide.id, admin.id);
    const url = `/api/v1/admin/guide-applications/${guide.id}/photos/${photo.id}/approve`;
    const anonymous = await request(app).get("/api/v1/admin/guide-applications");
    const guideRead = await request(app)
      .get("/api/v1/admin/guide-applications")
      .set({ ...authRequestHeaders, Authorization: `Bearer ${guideToken}` });
    const touristRead = await request(app)
      .get("/api/v1/admin/guide-applications")
      .set({ ...authRequestHeaders, Authorization: `Bearer ${touristToken}` });
    const anonymousDetail = await request(app).get(`/api/v1/admin/guide-applications/${guide.id}`);
    const guideDetail = await request(app)
      .get(`/api/v1/admin/guide-applications/${guide.id}`)
      .set({ ...authRequestHeaders, Authorization: `Bearer ${guideToken}` });
    const touristDetail = await request(app)
      .get(`/api/v1/admin/guide-applications/${guide.id}`)
      .set({ ...authRequestHeaders, Authorization: `Bearer ${touristToken}` });
    const anonymousWrite = await request(app)
      .post(url)
      .send({ privateNote: "Reviewed synthetic photo." });
    const guideWrite = await request(app)
      .post(url)
      .set({ ...authRequestHeaders, Authorization: `Bearer ${guideToken}` })
      .send({ privateNote: "Reviewed synthetic photo." });
    const touristWrite = await request(app)
      .post(url)
      .set({ ...authRequestHeaders, Authorization: `Bearer ${touristToken}` })
      .send({ privateNote: "Reviewed synthetic photo." });
    const adminRead = await request(app)
      .get("/api/v1/admin/guide-applications")
      .set(await adminRequest(admin.id));
    const guidePrivatePhotoRead = await request(app)
      .get(`/api/v1/admin/guide-profile-photos/${photo.id}/content`)
      .set({ ...authRequestHeaders, Authorization: `Bearer ${await token(guide.id, "GUIDE")}` });
    const guidePrivateDocumentRead = await request(app)
      .get(`/api/v1/admin/guide-verification-documents/${document.id}/content`)
      .set({ ...authRequestHeaders, Authorization: `Bearer ${await token(guide.id, "GUIDE")}` });

    expect(anonymous.status).toBe(401);
    expect(anonymousDetail.status).toBe(401);
    expect(anonymousWrite.status).toBe(401);
    expect(guideRead.status).toBe(403);
    expect(guideDetail.status).toBe(403);
    expect(touristRead.status).toBe(403);
    expect(touristDetail.status).toBe(403);
    expect(guideWrite.status).toBe(403);
    expect(touristWrite.status).toBe(403);
    expect(adminRead.status).toBe(200);
    expect(guidePrivatePhotoRead.status).toBe(403);
    expect(guidePrivateDocumentRead.status).toBe(403);
    expect(guideProfile.verificationStatus).toBe("DRAFT");
    expect(document.reviewStatus).toBe("PENDING");
    expect(photo.reviewStatus).toBe("PENDING");
  });

  it("returns bounded private review details and prevents cross-guide evidence actions", async () => {
    const admin = await user("ADMIN");
    const guideA = await user("GUIDE");
    const guideB = await user("GUIDE");
    const documentB = await identityDocument(guideB.id, admin.id);
    await prisma.guideVerificationDocument.update({
      where: { id: documentB.id },
      data: { privateReviewNote: "synthetic internal marker" },
    });
    const adminHeaders = await adminRequest(admin.id);
    const detail = await request(app)
      .get(`/api/v1/admin/guide-applications/${guideB.id}`)
      .set(adminHeaders);
    const crossGuide = await request(app)
      .post(`/api/v1/admin/guide-applications/${guideA.id}/documents/${documentB.id}/approve`)
      .set(adminHeaders)
      .send({ privateNote: "Reviewed the submitted identity document." });

    expect(detail.status).toBe(200);
    expect(detail.body.documents[0]).toMatchObject({
      id: documentB.id,
      privateReviewNote: "synthetic internal marker",
    });
    expect(detail.body.documents[0]).not.toHaveProperty("storageKey");
    expect(detail.body.documents[0]).not.toHaveProperty("sha256");
    expect(crossGuide.status).toBe(409);
    expect(
      (await prisma.guideVerificationDocument.findUniqueOrThrow({ where: { id: documentB.id } }))
        .reviewStatus,
    ).toBe("PENDING");
  });

  it("approves a complete pending guide only with approved usable identity and records reviewer plus retention", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    await setPending(guide.id);
    const document = await identityDocument(guide.id, admin.id, "APPROVED");
    const response = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/approve`)
      .set(await adminRequest(admin.id))
      .send({ privateNote: "Synthetic identity and application reviewed." });

    expect(response.status).toBe(200);
    const profile = await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } });
    const savedDocument = await prisma.guideVerificationDocument.findUniqueOrThrow({
      where: { id: document.id },
    });
    const history = await prisma.guideVerificationHistory.findFirstOrThrow({
      where: { guideUserId: guide.id },
    });
    expect(profile).toMatchObject({ verificationStatus: "VERIFIED", verifiedByUserId: admin.id });
    expect(profile.verifiedAt).toBeInstanceOf(Date);
    expect(savedDocument.retentionDeleteAfter!.getTime()).toBeGreaterThan(
      Date.now() + 89 * 86400000,
    );
    expect(savedDocument.retentionDeleteAfter!.getTime()).toBeLessThan(Date.now() + 91 * 86400000);
    expect(history).toMatchObject({
      actorUserId: admin.id,
      eventType: "APPLICATION_APPROVED",
      fromStatus: "PENDING",
      toStatus: "VERIFIED",
      privateNote: "Synthetic identity and application reviewed.",
    });
  });

  it("keeps approval blocked until an identity document is approved and the application is still pending", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    await setPending(guide.id);
    const route = `/api/v1/admin/guide-applications/${guide.id}/approve`;
    const headers = await adminRequest(admin.id);
    const noIdentity = await request(app)
      .post(route)
      .set(headers)
      .send({ privateNote: "Synthetic application reviewed." });
    expect(noIdentity.status).toBe(409);
    expect(noIdentity.body.error.code).toBe("APPROVED_IDENTITY_REQUIRED");

    const identity = await identityDocument(guide.id, admin.id);
    const pendingIdentity = await request(app)
      .post(route)
      .set(headers)
      .send({ privateNote: "Synthetic application reviewed." });
    expect(pendingIdentity.status).toBe(409);
    expect(pendingIdentity.body.error.code).toBe("APPROVED_IDENTITY_REQUIRED");

    await prisma.guideVerificationDocument.update({
      where: { id: identity.id },
      data: { reviewStatus: "APPROVED", reviewedAt: new Date(), reviewedByUserId: admin.id },
    });
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { verificationStatus: "DRAFT", verificationSubmittedAt: null },
    });
    const staleApplication = await request(app)
      .post(route)
      .set(headers)
      .send({ privateNote: "Synthetic application reviewed." });
    expect(staleApplication.status).toBe(409);
    expect(staleApplication.body.error.code).toBe("APPLICATION_NOT_PENDING");
    expect(
      await prisma.guideVerificationHistory.count({
        where: { guideUserId: guide.id, eventType: "APPLICATION_APPROVED" },
      }),
    ).toBe(0);
  });

  it("records document reviewer decisions and refuses administrator self-review", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    const document = await identityDocument(guide.id, admin.id);
    await logEvidenceAccess(admin.id, document.id, "DOCUMENT");
    const approved = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/documents/${document.id}/approve`)
      .set(await adminRequest(admin.id))
      .send({ privateNote: "Synthetic identity document inspected." });
    expect(approved.status).toBe(200);
    const reviewed = await prisma.guideVerificationDocument.findUniqueOrThrow({
      where: { id: document.id },
    });
    expect(reviewed).toMatchObject({
      reviewStatus: "APPROVED",
      reviewedByUserId: admin.id,
      privateReviewNote: "Synthetic identity document inspected.",
    });
    expect(reviewed.reviewedAt).toBeInstanceOf(Date);

    const selfAdmin = await user("ADMIN");
    await prisma.guideProfile.create({
      data: { userId: selfAdmin.id, displayName: "Synthetic admin guide" },
    });
    guideIds.push(selfAdmin.id);
    await setPending(selfAdmin.id);
    const selfIdentity = await identityDocument(selfAdmin.id, admin.id, "APPROVED");
    const selfReview = await request(app)
      .post(`/api/v1/admin/guide-applications/${selfAdmin.id}/approve`)
      .set(await adminRequest(selfAdmin.id))
      .send({ privateNote: "Attempted self review." });
    expect(selfReview.status).toBe(403);
    expect(selfReview.body.error.code).toBe("SELF_REVIEW_FORBIDDEN");
    expect(
      (await prisma.guideProfile.findUniqueOrThrow({ where: { userId: selfAdmin.id } }))
        .verificationStatus,
    ).toBe("PENDING");
    expect(selfIdentity.reviewStatus).toBe("APPROVED");
  });

  it("requires a recent same-ADMIN access audit before deciding private evidence", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    const document = await identityDocument(guide.id, admin.id);
    const url = `/api/v1/admin/guide-applications/${guide.id}/documents/${document.id}/approve`;
    const firstAttempt = await request(app)
      .post(url)
      .set(await adminRequest(admin.id))
      .send({ privateNote: "Synthetic identity reviewed after preview." });
    expect(firstAttempt.status).toBe(409);
    expect(firstAttempt.body.error.code).toBe("EVIDENCE_ACCESS_REQUIRED");
    expect(
      (await prisma.guideVerificationDocument.findUniqueOrThrow({ where: { id: document.id } }))
        .reviewStatus,
    ).toBe("PENDING");

    await logEvidenceAccess(admin.id, document.id, "DOCUMENT");
    const approved = await request(app)
      .post(url)
      .set(await adminRequest(admin.id))
      .send({ privateNote: "Synthetic identity reviewed after preview." });
    expect(approved.status).toBe(200);
    const auditCount = await prisma.adminAuditEvent.count({
      where: { actorUserId: admin.id, targetId: document.id },
    });
    expect(auditCount).toBe(2);
  });

  it("returns applicant-safe rejection feedback and permits a reviewed guide to resubmit", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    await setPending(guide.id);
    await identityDocument(guide.id, admin.id, "APPROVED");
    const rejected = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/reject`)
      .set(await adminRequest(admin.id))
      .send({
        privateNote: "Synthetic profile needs a more precise experience summary.",
        applicantFeedback: "Please add more detail about your guiding experience.",
      });
    const guideToken = await token(guide.id, "GUIDE");
    const privateApplication = await request(app)
      .get("/api/v1/guide/application")
      .set({ ...authRequestHeaders, Authorization: `Bearer ${guideToken}` });
    const resubmitted = await request(app)
      .post("/api/v1/guide/application/submit")
      .set({ ...authRequestHeaders, Authorization: `Bearer ${guideToken}` });
    expect(rejected.status).toBe(200);
    expect(privateApplication.body.application.history[0].feedback).toBe(
      "Please add more detail about your guiding experience.",
    );
    expect(privateApplication.body.application.history[0]).not.toHaveProperty("privateNote");
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.body.application.verificationStatus).toBe("PENDING");
    expect(resubmitted.body.application.history[0].eventType).toBe("APPLICATION_RESUBMITTED");
  });

  it("blocks incomplete or unsupported professional credential claims without changing status", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    await setPending(guide.id);
    await identityDocument(guide.id, admin.id, "APPROVED");
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { guidingSpecializations: ["Certified nature guide"] },
    });
    const response = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/approve`)
      .set(await adminRequest(admin.id))
      .send({ privateNote: "Synthetic claim check." });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("CREDENTIAL_EVIDENCE_REQUIRED");
    expect(
      (await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } }))
        .verificationStatus,
    ).toBe("PENDING");
  });

  it("rejects an identity document with applicant feedback and safely rejects the pending application", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    await setPending(guide.id);
    const document = await identityDocument(guide.id, admin.id);
    await logEvidenceAccess(admin.id, document.id, "DOCUMENT");
    const response = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/documents/${document.id}/reject`)
      .set(await adminRequest(admin.id))
      .send({
        privateNote: "Synthetic scan is not legible enough for review.",
        applicantFeedback: "Please upload a clearer, readable identity document.",
      });
    const guideToken = await token(guide.id, "GUIDE");
    const ownerDocuments = await request(app)
      .get("/api/v1/guide/verification-documents")
      .set({ ...authRequestHeaders, Authorization: `Bearer ${guideToken}` });
    const status = await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } });

    expect(response.status).toBe(200);
    expect(status.verificationStatus).toBe("REJECTED");
    expect(ownerDocuments.body.documents[0].applicantFeedback).toBe(
      "Please upload a clearer, readable identity document.",
    );
    expect(ownerDocuments.body.documents[0]).not.toHaveProperty("privateReviewNote");
    expect(ownerDocuments.body.documents[0]).not.toHaveProperty("storageKey");
  });

  it("approves a photo without publishing it early, and rejected replacements keep the prior approved photo", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    const oldPhoto = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: randomBytes(32).toString("hex"),
        mimeType: "image/webp",
        byteSize: 1200,
        width: 200,
        height: 200,
        reviewStatus: "APPROVED",
        reviewedAt: new Date(),
        reviewedByUserId: admin.id,
      },
    });
    const newPhoto = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: randomBytes(32).toString("hex"),
        mimeType: "image/webp",
        byteSize: 1300,
        width: 200,
        height: 200,
      },
    });
    photoIds.push(oldPhoto.id, newPhoto.id);
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: {
        verificationStatus: "VERIFIED",
        verifiedAt: new Date(),
        verifiedByUserId: admin.id,
        publicPhotoAssetId: oldPhoto.id,
      },
    });
    const pendingDetail = await request(app)
      .get(`/api/v1/admin/guide-applications/${guide.id}`)
      .set(await adminRequest(admin.id));
    await logEvidenceAccess(admin.id, newPhoto.id, "PHOTO");
    const approved = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/photos/${newPhoto.id}/approve`)
      .set(await adminRequest(admin.id))
      .send({ privateNote: "Synthetic public portrait review complete." });
    expect(
      pendingDetail.body.photos.find((photo: { id: string }) => photo.id === newPhoto.id)
        .contentAvailable,
    ).toBe(true);
    expect(
      pendingDetail.body.photos.find((photo: { id: string }) => photo.id === newPhoto.id)
        .contentUrl,
    ).toBe(`/api/v1/admin/guide-profile-photos/${newPhoto.id}/content`);
    expect(approved.status).toBe(200);
    expect(
      (await prisma.guideProfile.findUniqueOrThrow({ where: { userId: guide.id } }))
        .publicPhotoAssetId,
    ).toBe(newPhoto.id);

    const rejectedReplacement = await prisma.guideProfilePhotoAsset.create({
      data: {
        guideUserId: guide.id,
        storageKey: randomBytes(32).toString("hex"),
        mimeType: "image/webp",
        byteSize: 1400,
        width: 200,
        height: 200,
      },
    });
    photoIds.push(rejectedReplacement.id);
    await logEvidenceAccess(admin.id, rejectedReplacement.id, "PHOTO");
    const rejected = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/photos/${rejectedReplacement.id}/reject`)
      .set(await adminRequest(admin.id))
      .send({
        privateNote: "Synthetic photo does not meet presentation standards.",
        applicantFeedback: "Please select a clear, current profile photograph.",
      });
    expect(rejected.status).toBe(200);
    const finalProfile = await prisma.guideProfile.findUniqueOrThrow({
      where: { userId: guide.id },
    });
    expect(finalProfile.verificationStatus).toBe("VERIFIED");
    expect(finalProfile.publicPhotoAssetId).toBe(newPhoto.id);
  });

  it("suspends a verified guide and permits an ADMIN-controlled re-review with an appeal hold", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    const identity = await identityDocument(guide.id, admin.id, "APPROVED");
    await prisma.guideProfile.update({
      where: { userId: guide.id },
      data: { verificationStatus: "VERIFIED", verifiedAt: new Date(), verifiedByUserId: admin.id },
    });
    const suspended = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/suspend`)
      .set(await adminRequest(admin.id))
      .send({
        privateNote: "Synthetic review identified a policy concern.",
        applicantFeedback: "Your profile is temporarily suspended pending review.",
      });
    const reopened = await request(app)
      .post(`/api/v1/admin/guide-applications/${guide.id}/re-review`)
      .set(await adminRequest(admin.id))
      .send({
        privateNote: "Synthetic appeal review reopened.",
        applicantFeedback: "Your case is under renewed administrator review.",
      });
    const saved = await prisma.guideVerificationDocument.findUniqueOrThrow({
      where: { id: identity.id },
    });
    const events = await prisma.guideVerificationHistory.findMany({
      where: { guideUserId: guide.id },
      orderBy: { createdAt: "asc" },
    });
    expect(suspended.status).toBe(200);
    expect(suspended.body.application.verificationStatus).toBe("SUSPENDED");
    expect(reopened.status).toBe(200);
    expect(reopened.body.application.verificationStatus).toBe("PENDING");
    expect(saved.retentionHoldReason).toBe("ACTIVE_APPEAL");
    expect(events.map((event) => event.eventType)).toEqual([
      "APPLICATION_SUSPENDED",
      "APPLICATION_REACTIVATED",
    ]);
  });

  it("serializes concurrent approvals so only one review event is committed", async () => {
    const admin = await user("ADMIN");
    const guide = await user("GUIDE");
    await setPending(guide.id);
    await identityDocument(guide.id, admin.id, "APPROVED");
    const headers = await adminRequest(admin.id);
    const route = `/api/v1/admin/guide-applications/${guide.id}/approve`;
    const results = await Promise.all([
      request(app).post(route).set(headers).send({ privateNote: "Concurrent synthetic review A." }),
      request(app).post(route).set(headers).send({ privateNote: "Concurrent synthetic review B." }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(
      await prisma.guideVerificationHistory.count({
        where: { guideUserId: guide.id, eventType: "APPLICATION_APPROVED" },
      }),
    ).toBe(1);
  });
});
