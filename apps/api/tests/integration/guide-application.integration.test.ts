import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { authRequestHeaders, createTestAccessToken } from "./auth-test-utils.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const generatedEmails: string[] = [];
const generatedUserIds: string[] = [];
const generatedDocumentIds: string[] = [];
const password = "NaiTour-guide-application-test-2026";
const completeApplication = {
  displayName: "Guide Integration Profile",
  bio: "I lead thoughtful experiences through Nairobi's history, culture, and nature.",
  languages: ["English", "Kiswahili"],
  guidingSpecializations: ["Culture", "Urban nature"],
  serviceAreas: ["Nairobi CBD", "Karen"],
  experienceSummary: "I have several years of experience guiding local walking tours.",
};

const configuredDatabase = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/unknown");
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Guide application integration tests require local naitour_test.");
}

function uniqueEmail(): string {
  const email = `guide-application-${randomUUID()}@example.test`;
  generatedEmails.push(email);
  return email;
}

async function register(role: "GUIDE" | "TOURIST" = "GUIDE") {
  const response = await request(app)
    .post("/api/v1/auth/register")
    .set(authRequestHeaders)
    .send({ email: uniqueEmail(), password, displayName: "New Guide Account", role });
  if (response.status === 201) generatedUserIds.push(response.body.user.id as string);
  return response;
}

async function createAdmin() {
  const user = await prisma.user.create({
    data: { email: uniqueEmail(), passwordHash: "integration-hash-placeholder", role: "ADMIN" },
  });
  generatedUserIds.push(user.id);
  return user;
}

async function createIdentityDocument(
  guideUserId: string,
  reviewStatus: "PENDING" | "REJECTED" = "PENDING",
) {
  const document = await prisma.guideVerificationDocument.create({
    data: {
      guideUserId,
      documentType: "IDENTITY",
      storageKey: randomBytes(32).toString("hex"),
      mimeType: "application/pdf",
      byteSize: 32,
      reviewStatus,
    },
    select: { id: true },
  });
  generatedDocumentIds.push(document.id);
  return document;
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated guide application test database.");
  }
});

afterEach(async () => {
  if (generatedUserIds.length > 0) {
    await prisma.guideVerificationHistory.deleteMany({
      where: {
        OR: [
          { guideUserId: { in: [...generatedUserIds] } },
          { actorUserId: { in: [...generatedUserIds] } },
        ],
      },
    });
    await prisma.guideProfile.updateMany({
      where: { userId: { in: [...generatedUserIds] } },
      data: { verifiedByUserId: null },
    });
  }
  if (generatedEmails.length > 0) {
    if (generatedDocumentIds.length > 0) {
      await prisma.guideVerificationDocument.deleteMany({
        where: { id: { in: [...generatedDocumentIds] } },
      });
      generatedDocumentIds.length = 0;
    }
    await prisma.user.deleteMany({ where: { email: { in: [...generatedEmails] } } });
    generatedEmails.length = 0;
    generatedUserIds.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("guide application integration", () => {
  it("restricts guide application endpoints to authenticated GUIDE accounts", async () => {
    const tourist = await register("TOURIST");
    const admin = await createAdmin();
    const adminToken = await createTestAccessToken(admin.id, "ADMIN");

    const anonymous = await request(app).get("/api/v1/guide/application");
    const touristResponse = await request(app)
      .get("/api/v1/guide/application")
      .set("Authorization", `Bearer ${tourist.body.accessToken}`);
    const adminResponse = await request(app)
      .get("/api/v1/guide/application")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(anonymous.status).toBe(401);
    expect(touristResponse.status).toBe(403);
    expect(adminResponse.status).toBe(403);
  });

  it("keeps GUIDE application reads and edits scoped to the authenticated guide", async () => {
    const guideA = await register();
    const guideB = await register();

    const first = await request(app)
      .get("/api/v1/guide/application")
      .set("Authorization", `Bearer ${guideA.body.accessToken}`);
    expect(first.status).toBe(200);
    expect(first.body.application.verificationStatus).toBe("DRAFT");
    expect(first.body.application).not.toHaveProperty("userId");

    const injectedOwner = await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${guideA.body.accessToken}`)
      .send({ userId: guideB.body.user.id, displayName: "Attempted cross-guide edit" });
    expect(injectedOwner.status).toBe(400);

    const update = await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${guideA.body.accessToken}`)
      .send({ displayName: "Guide A Updated" });
    expect(update.status).toBe(200);
    expect(update.body.application.displayName).toBe("Guide A Updated");

    const second = await request(app)
      .get("/api/v1/guide/application")
      .set("Authorization", `Bearer ${guideB.body.accessToken}`);
    expect(second.body.application.displayName).toBe("New Guide Account");
  });

  it("validates completeness, records DRAFT to PENDING submission, and blocks pending edits", async () => {
    const guide = await register();
    const token = guide.body.accessToken as string;

    const incomplete = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`);
    expect(incomplete.status).toBe(400);
    expect(incomplete.body.error.code).toBe("APPLICATION_INCOMPLETE");

    const saved = await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${token}`)
      .send(completeApplication);
    expect(saved.status).toBe(200);
    expect(saved.body.application.verificationStatus).toBe("DRAFT");

    const missingIdentity = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`);
    expect(missingIdentity.status).toBe(400);
    expect(missingIdentity.body.error.code).toBe("IDENTITY_DOCUMENT_REQUIRED");

    await createIdentityDocument(guide.body.user.id as string, "REJECTED");
    const rejectedIdentity = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`);
    expect(rejectedIdentity.status).toBe(400);
    expect(rejectedIdentity.body.error.code).toBe("IDENTITY_DOCUMENT_REQUIRED");

    await createIdentityDocument(guide.body.user.id as string);

    const submitted = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`);
    expect(submitted.status).toBe(200);
    expect(submitted.body.application.verificationStatus).toBe("PENDING");
    expect(submitted.body.application.history[0]).toMatchObject({
      eventType: "APPLICATION_SUBMITTED",
      fromStatus: "DRAFT",
      toStatus: "PENDING",
    });
    const submittedIdentity = await prisma.guideVerificationDocument.findFirstOrThrow({
      where: { guideUserId: guide.body.user.id, documentType: "IDENTITY" },
    });
    expect(submittedIdentity.retentionHoldReason).toBe("ACTIVE_APPEAL");
    expect(submittedIdentity.retentionDeleteAfter).toBeNull();

    const profile = await prisma.guideProfile.findUniqueOrThrow({
      where: { userId: guide.body.user.id },
    });
    const event = await prisma.guideVerificationHistory.findFirstOrThrow({
      where: { guideUserId: profile.userId },
    });
    expect(event.actorUserId).toBe(profile.userId);

    const pendingEdit = await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${token}`)
      .send({ bio: "A changed biography while pending." });
    expect(pendingEdit.status).toBe(409);

    const legacyProfileEdit = await request(app)
      .patch("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ displayName: "Pending bypass attempt" });
    expect(legacyProfileEdit.status).toBe(409);

    const forbiddenStatusEdit = await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${token}`)
      .send({ verificationStatus: "VERIFIED" });
    expect(forbiddenStatusEdit.status).toBe(400);
    const forgedSubmission = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({ verificationStatus: "VERIFIED" });
    expect(forgedSubmission.status).toBe(400);
    const repeatedSubmit = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`);
    expect(repeatedSubmit.status).toBe(409);
  });

  it("allows rejected applications to be edited and resubmitted", async () => {
    const guide = await register();
    const token = guide.body.accessToken as string;
    await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${token}`)
      .send(completeApplication)
      .expect(200);

    const guideUserId = guide.body.user.id as string;
    await prisma.guideProfile.update({
      where: { userId: guideUserId },
      data: { verificationStatus: "REJECTED" },
    });
    await prisma.guideVerificationHistory.create({
      data: {
        guideUserId,
        actorUserId: guideUserId,
        eventType: "APPLICATION_REJECTED",
        fromStatus: "PENDING",
        toStatus: "REJECTED",
        applicantFeedback: "Please add more detail about relevant guiding experience.",
        privateNote: "Internal reviewer note must not be exposed.",
      },
    });

    const rejected = await request(app)
      .get("/api/v1/guide/application")
      .set("Authorization", `Bearer ${token}`);
    expect(rejected.body.application.verificationStatus).toBe("REJECTED");
    expect(rejected.body.application.history[0].feedback).toBe(
      "Please add more detail about relevant guiding experience.",
    );
    expect(JSON.stringify(rejected.body)).not.toContain("Internal reviewer note");

    const update = await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${token}`)
      .send({ experienceSummary: "I have extensive experience guiding community tours." });
    expect(update.status).toBe(200);
    expect(update.body.application.verificationStatus).toBe("REJECTED");

    const missingIdentity = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`);
    expect(missingIdentity.status).toBe(400);
    expect(missingIdentity.body.error.code).toBe("IDENTITY_DOCUMENT_REQUIRED");
    await createIdentityDocument(guide.body.user.id as string);

    const resubmitted = await request(app)
      .post("/api/v1/guide/application/submit")
      .set("Authorization", `Bearer ${token}`);
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.body.application.verificationStatus).toBe("PENDING");
    expect(resubmitted.body.application.history[0].eventType).toBe("APPLICATION_RESUBMITTED");
  });

  it("returns a VERIFIED profile to DRAFT when its public application details change", async () => {
    const guide = await register();
    const admin = await createAdmin();
    const guideUserId = guide.body.user.id as string;
    await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${guide.body.accessToken}`)
      .send(completeApplication)
      .expect(200);

    await prisma.guideProfile.update({
      where: { userId: guideUserId },
      data: {
        verificationStatus: "VERIFIED",
        verifiedAt: new Date(),
        verifiedByUserId: admin.id,
      },
    });

    const updated = await request(app)
      .patch("/api/v1/guide/application")
      .set("Authorization", `Bearer ${guide.body.accessToken}`)
      .send({ displayName: "Updated Verified Guide" });

    expect(updated.status).toBe(200);
    expect(updated.body.application.verificationStatus).toBe("DRAFT");
    expect(updated.body.application.verifiedAt).toBeNull();
    expect(updated.body.application.history[0].eventType).toBe("VERIFIED_PROFILE_EDITED");
  });

  it("preserves existing guide authentication and GET/PATCH profile compatibility", async () => {
    const guide = await register();
    const token = guide.body.accessToken as string;
    const legacyRead = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`);
    expect(legacyRead.status).toBe(200);
    expect(legacyRead.body.user.role).toBe("GUIDE");
    expect(legacyRead.body.user.profile.displayName).toBe("New Guide Account");

    const legacyUpdate = await request(app)
      .patch("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ phone: "+254700000000" });
    expect(legacyUpdate.status).toBe(200);
    expect(legacyUpdate.body.user.profile.phone).toBe("+254700000000");
  });
});
