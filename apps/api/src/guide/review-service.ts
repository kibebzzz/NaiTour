import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { writeAdminAuditEvent } from "../admin/audit.ts";
import { cancelOpenRequestsForGuide } from "./request-service.ts";
import { guideApplicationSubmissionSchema } from "./application-schemas.ts";
import {
  canVerifyGuideWithDocuments,
  guideApplicationRequiresCredentialEvidence,
  toAdminGuideDocumentMetadata,
} from "../storage/private-media.ts";

const REVIEW_HISTORY_LIMIT = 100;
const REVIEW_PHOTO_LIMIT = 30;
const REVIEW_DOCUMENT_LIMIT = 10;
const FINAL_REVIEW_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export class GuideReviewError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "GuideReviewError";
    this.status = status;
    this.code = code;
  }
}

function notFound(): never {
  throw new GuideReviewError(404, "GUIDE_APPLICATION_NOT_FOUND", "Guide application not found.");
}

function conflict(code = "REVIEW_STATE_CHANGED"): never {
  throw new GuideReviewError(
    409,
    code,
    "The application or evidence changed during review. Reload the record before continuing.",
  );
}

async function serializable<T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) {
  try {
    return await prisma.$transaction(operation, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      conflict();
    }
    throw error;
  }
}

function serializePhoto(photo: {
  id: string;
  guideUserId: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  reviewStatus: string;
  uploadedAt: Date;
  reviewedAt: Date | null;
  reviewedByUserId: string | null;
  applicantFeedback: string | null;
  privateReviewNote: string | null;
  storageKey: string | null;
  purgedAt: Date | null;
}) {
  const contentAvailable =
    ["PENDING", "APPROVED", "REJECTED"].includes(photo.reviewStatus) &&
    photo.storageKey !== null &&
    photo.purgedAt === null;
  return {
    id: photo.id,
    guideUserId: photo.guideUserId,
    mimeType: photo.mimeType,
    byteSize: photo.byteSize,
    width: photo.width,
    height: photo.height,
    reviewStatus: photo.reviewStatus,
    uploadedAt: photo.uploadedAt.toISOString(),
    reviewedAt: photo.reviewedAt?.toISOString() ?? null,
    reviewedByUserId: photo.reviewedByUserId,
    applicantFeedback: photo.applicantFeedback,
    privateReviewNote: photo.privateReviewNote,
    contentAvailable,
    ...(contentAvailable
      ? { contentUrl: `/api/v1/admin/guide-profile-photos/${photo.id}/content` }
      : {}),
  };
}

export async function listGuideApplications(input: {
  page: number;
  pageSize: number;
  status?: "DRAFT" | "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  q?: string;
}) {
  const where = {
    ...(input.status ? { verificationStatus: input.status } : {}),
    ...(input.q
      ? {
          OR: [
            { displayName: { contains: input.q, mode: "insensitive" as const } },
            { bio: { contains: input.q, mode: "insensitive" as const } },
            { user: { email: { contains: input.q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const [profiles, totalItems] = await Promise.all([
    prisma.guideProfile.findMany({
      where,
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      orderBy: [{ verificationSubmittedAt: { sort: "asc", nulls: "last" } }, { userId: "asc" }],
      select: {
        userId: true,
        displayName: true,
        verificationStatus: true,
        verificationSubmittedAt: true,
        updatedAt: true,
        user: { select: { email: true, isActive: true } },
        _count: { select: { verificationDocuments: true, photoAssets: true } },
      },
    }),
    prisma.guideProfile.count({ where }),
  ]);
  return {
    items: profiles.map((profile) => ({
      guideUserId: profile.userId,
      email: profile.user.email,
      isActive: profile.user.isActive,
      displayName: profile.displayName,
      verificationStatus: profile.verificationStatus,
      submittedAt: profile.verificationSubmittedAt?.toISOString() ?? null,
      updatedAt: profile.updatedAt.toISOString(),
      documentCount: profile._count.verificationDocuments,
      photoCount: profile._count.photoAssets,
    })),
    pagination: { page: input.page, pageSize: input.pageSize, totalItems },
  };
}

export async function getGuideReviewDetail(guideUserId: string) {
  const profile = await prisma.guideProfile.findUnique({
    where: { userId: guideUserId },
    select: {
      userId: true,
      displayName: true,
      bio: true,
      phone: true,
      languages: true,
      guidingSpecializations: true,
      serviceAreas: true,
      experienceSummary: true,
      verificationStatus: true,
      verificationSubmittedAt: true,
      verifiedAt: true,
      verifiedByUserId: true,
      publicPhotoAssetId: true,
      user: { select: { email: true, isActive: true, role: true, createdAt: true } },
      verificationDocuments: {
        orderBy: { uploadedAt: "desc" },
        take: REVIEW_DOCUMENT_LIMIT,
      },
      photoAssets: { orderBy: { uploadedAt: "desc" }, take: REVIEW_PHOTO_LIMIT },
      verificationHistory: {
        orderBy: { createdAt: "desc" },
        take: REVIEW_HISTORY_LIMIT,
        select: {
          id: true,
          actorUserId: true,
          eventType: true,
          fromStatus: true,
          toStatus: true,
          privateNote: true,
          applicantFeedback: true,
          createdAt: true,
        },
      },
    },
  });
  if (!profile) notFound();
  return {
    application: {
      guideUserId: profile.userId,
      email: profile.user.email,
      accountActive: profile.user.isActive,
      accountRole: profile.user.role,
      accountCreatedAt: profile.user.createdAt.toISOString(),
      displayName: profile.displayName,
      bio: profile.bio,
      phone: profile.phone,
      languages: profile.languages,
      guidingSpecializations: profile.guidingSpecializations,
      serviceAreas: profile.serviceAreas,
      experienceSummary: profile.experienceSummary,
      verificationStatus: profile.verificationStatus,
      submittedAt: profile.verificationSubmittedAt?.toISOString() ?? null,
      verifiedAt: profile.verifiedAt?.toISOString() ?? null,
      verifiedByUserId: profile.verifiedByUserId,
      publicPhotoAssetId: profile.publicPhotoAssetId,
    },
    documents: profile.verificationDocuments.map((document) =>
      toAdminGuideDocumentMetadata(document),
    ),
    photos: profile.photoAssets.map(serializePhoto),
    history: profile.verificationHistory.map((event) => ({
      ...event,
      createdAt: event.createdAt.toISOString(),
    })),
    limits: {
      historyTruncated: profile.verificationHistory.length === REVIEW_HISTORY_LIMIT,
      documentsTruncated: profile.verificationDocuments.length === REVIEW_DOCUMENT_LIMIT,
      photosTruncated: profile.photoAssets.length === REVIEW_PHOTO_LIMIT,
    },
  };
}

async function assertAdminActor(transaction: Prisma.TransactionClient, actorUserId: string) {
  const actor = await transaction.user.findUnique({
    where: { id: actorUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!actor || actor.role !== "ADMIN" || !actor.isActive) {
    throw new GuideReviewError(
      401,
      "UNAUTHENTICATED",
      "Administrator session is no longer active.",
    );
  }
  return actor;
}

function assertNotSelfReview(actorUserId: string, guideUserId: string) {
  if (actorUserId === guideUserId) {
    throw new GuideReviewError(
      403,
      "SELF_REVIEW_FORBIDDEN",
      "Administrators cannot review their own guide application.",
    );
  }
}

async function scheduleFinalIdentityRetention(
  transaction: Prisma.TransactionClient,
  guideUserId: string,
  now: Date,
) {
  const documents = await transaction.guideVerificationDocument.findMany({
    where: {
      guideUserId,
      documentType: "IDENTITY",
      storageKey: { not: null },
      purgedAt: null,
      OR: [{ retentionHoldReason: null }, { retentionHoldReason: "ACTIVE_APPEAL" }],
    },
    select: { id: true },
  });
  for (const document of documents) {
    const updated = await transaction.guideVerificationDocument.updateMany({
      where: {
        id: document.id,
        guideUserId,
        documentType: "IDENTITY",
        storageKey: { not: null },
        purgedAt: null,
        OR: [{ retentionHoldReason: null }, { retentionHoldReason: "ACTIVE_APPEAL" }],
      },
      data: {
        retentionDeleteAfter: new Date(now.getTime() + FINAL_REVIEW_RETENTION_MS),
        retentionHoldReason: null,
        retentionHoldSetAt: null,
      },
    });
    if (updated.count !== 1) conflict("DOCUMENT_RETENTION_STATE_CHANGED");
  }
}

async function requirePendingGuide(transaction: Prisma.TransactionClient, guideUserId: string) {
  const profile = await transaction.guideProfile.findUnique({
    where: { userId: guideUserId },
    include: { user: { select: { role: true, isActive: true } } },
  });
  if (!profile || profile.user.role !== "GUIDE") notFound();
  if (profile.verificationStatus !== "PENDING") conflict("APPLICATION_NOT_PENDING");
  if (!profile.user.isActive) {
    throw new GuideReviewError(
      409,
      "GUIDE_ACCOUNT_INACTIVE",
      "An inactive guide cannot be approved.",
    );
  }
  return profile;
}

export async function approveGuideApplication(
  guideUserId: string,
  actorUserId: string,
  privateNote: string,
) {
  await serializable(async (transaction) => {
    await assertAdminActor(transaction, actorUserId);
    assertNotSelfReview(actorUserId, guideUserId);
    const profile = await requirePendingGuide(transaction, guideUserId);
    const complete = guideApplicationSubmissionSchema.safeParse({
      displayName: profile.displayName,
      bio: profile.bio,
      languages: profile.languages,
      guidingSpecializations: profile.guidingSpecializations,
      serviceAreas: profile.serviceAreas,
      experienceSummary: profile.experienceSummary,
    });
    if (!complete.success) {
      throw new GuideReviewError(
        409,
        "APPLICATION_INCOMPLETE",
        "The guide profile is not complete enough to approve.",
      );
    }
    const documents = await transaction.guideVerificationDocument.findMany({
      where: { guideUserId },
      select: { documentType: true, reviewStatus: true, storageKey: true, purgedAt: true },
    });
    if (!canVerifyGuideWithDocuments(profile.verificationStatus, documents)) {
      throw new GuideReviewError(
        409,
        "APPROVED_IDENTITY_REQUIRED",
        "An approved, available identity document is required.",
      );
    }
    if (
      guideApplicationRequiresCredentialEvidence(profile) &&
      !documents.some(
        (document) =>
          (document.documentType === "PROFESSIONAL_LICENSE" ||
            document.documentType === "QUALIFICATION") &&
          document.reviewStatus === "APPROVED" &&
          document.storageKey !== null &&
          document.purgedAt === null,
      )
    ) {
      throw new GuideReviewError(
        409,
        "CREDENTIAL_EVIDENCE_REQUIRED",
        "Approve supporting license or qualification evidence before accepting this credential claim.",
      );
    }
    const now = new Date();
    const updated = await transaction.guideProfile.updateMany({
      where: { userId: guideUserId, verificationStatus: "PENDING" },
      data: { verificationStatus: "VERIFIED", verifiedAt: now, verifiedByUserId: actorUserId },
    });
    if (updated.count !== 1) conflict();
    await transaction.guideVerificationHistory.create({
      data: {
        guideUserId,
        actorUserId,
        eventType: "APPLICATION_APPROVED",
        fromStatus: "PENDING",
        toStatus: "VERIFIED",
        privateNote,
      },
    });
    await scheduleFinalIdentityRetention(transaction, guideUserId, now);
  });
  return getGuideReviewDetail(guideUserId);
}

export async function rejectGuideApplication(
  guideUserId: string,
  actorUserId: string,
  privateNote: string,
  applicantFeedback: string,
) {
  await serializable(async (transaction) => {
    await assertAdminActor(transaction, actorUserId);
    assertNotSelfReview(actorUserId, guideUserId);
    const profile = await requirePendingGuide(transaction, guideUserId);
    const now = new Date();
    const updated = await transaction.guideProfile.updateMany({
      where: { userId: guideUserId, verificationStatus: "PENDING" },
      data: {
        verificationStatus: "REJECTED",
        verificationSubmittedAt: null,
        verifiedAt: null,
        verifiedByUserId: null,
      },
    });
    if (updated.count !== 1) conflict();
    await transaction.guideVerificationHistory.create({
      data: {
        guideUserId,
        actorUserId,
        eventType: "APPLICATION_REJECTED",
        fromStatus: profile.verificationStatus,
        toStatus: "REJECTED",
        privateNote,
        applicantFeedback,
      },
    });
    await scheduleFinalIdentityRetention(transaction, guideUserId, now);
  });
  return getGuideReviewDetail(guideUserId);
}

export async function suspendGuide(
  guideUserId: string,
  actorUserId: string,
  privateNote: string,
  applicantFeedback: string,
) {
  await serializable(async (transaction) => {
    await assertAdminActor(transaction, actorUserId);
    assertNotSelfReview(actorUserId, guideUserId);
    const profile = await transaction.guideProfile.findUnique({
      where: { userId: guideUserId },
      include: { user: { select: { role: true } } },
    });
    if (!profile || profile.user.role !== "GUIDE") notFound();
    if (profile.verificationStatus !== "VERIFIED") conflict("GUIDE_NOT_VERIFIED");
    const now = new Date();
    const updated = await transaction.guideProfile.updateMany({
      where: { userId: guideUserId, verificationStatus: "VERIFIED" },
      data: { verificationStatus: "SUSPENDED", verifiedAt: null, verifiedByUserId: null },
    });
    if (updated.count !== 1) conflict();
    await cancelOpenRequestsForGuide(transaction, guideUserId);
    await transaction.guideVerificationHistory.create({
      data: {
        guideUserId,
        actorUserId,
        eventType: "APPLICATION_SUSPENDED",
        fromStatus: "VERIFIED",
        toStatus: "SUSPENDED",
        privateNote,
        applicantFeedback,
      },
    });
    await scheduleFinalIdentityRetention(transaction, guideUserId, now);
  });
  return getGuideReviewDetail(guideUserId);
}

export async function reopenSuspendedGuideReview(
  guideUserId: string,
  actorUserId: string,
  privateNote: string,
  applicantFeedback: string,
) {
  await serializable(async (transaction) => {
    await assertAdminActor(transaction, actorUserId);
    assertNotSelfReview(actorUserId, guideUserId);
    const profile = await transaction.guideProfile.findUnique({
      where: { userId: guideUserId },
      include: { user: { select: { role: true, isActive: true } } },
    });
    if (!profile || profile.user.role !== "GUIDE") notFound();
    if (profile.verificationStatus !== "SUSPENDED") conflict("GUIDE_NOT_SUSPENDED");
    if (!profile.user.isActive) {
      throw new GuideReviewError(
        409,
        "GUIDE_ACCOUNT_INACTIVE",
        "An inactive guide cannot be reopened for review.",
      );
    }
    const identity = await transaction.guideVerificationDocument.findFirst({
      where: {
        guideUserId,
        documentType: "IDENTITY",
        reviewStatus: "APPROVED",
        storageKey: { not: null },
        purgedAt: null,
      },
      select: { id: true },
    });
    if (!identity) {
      throw new GuideReviewError(
        409,
        "APPROVED_IDENTITY_REQUIRED",
        "An approved, available identity document is required for re-review.",
      );
    }
    const now = new Date();
    const updated = await transaction.guideProfile.updateMany({
      where: { userId: guideUserId, verificationStatus: "SUSPENDED" },
      data: {
        verificationStatus: "PENDING",
        verificationSubmittedAt: now,
        verifiedAt: null,
        verifiedByUserId: null,
      },
    });
    if (updated.count !== 1) conflict();
    await transaction.guideVerificationDocument.updateMany({
      where: {
        guideUserId,
        documentType: "IDENTITY",
        storageKey: { not: null },
        purgedAt: null,
        retentionHoldReason: null,
      },
      data: {
        retentionHoldReason: "ACTIVE_APPEAL",
        retentionHoldSetAt: now,
        retentionDeleteAfter: null,
      },
    });
    await transaction.guideVerificationHistory.create({
      data: {
        guideUserId,
        actorUserId,
        eventType: "APPLICATION_REACTIVATED",
        fromStatus: "SUSPENDED",
        toStatus: "PENDING",
        privateNote,
        applicantFeedback,
      },
    });
  });
  return getGuideReviewDetail(guideUserId);
}

export async function reviewGuideDocument(
  guideUserId: string,
  documentId: string,
  actorUserId: string,
  decision: "APPROVED" | "REJECTED",
  privateNote: string,
  applicantFeedback: string | null,
) {
  await serializable(async (transaction) => {
    await assertAdminActor(transaction, actorUserId);
    assertNotSelfReview(actorUserId, guideUserId);
    const profile = await transaction.guideProfile.findUnique({
      where: { userId: guideUserId },
      include: { user: { select: { role: true } } },
    });
    if (!profile || profile.user.role !== "GUIDE") notFound();
    const document = await transaction.guideVerificationDocument.findFirst({
      where: {
        id: documentId,
        guideUserId,
        reviewStatus: "PENDING",
        storageKey: { not: null },
        purgedAt: null,
      },
    });
    if (!document) conflict("DOCUMENT_NOT_PENDING");
    const accessAudit = await transaction.adminAuditEvent.findFirst({
      where: {
        actorUserId,
        targetType: "GUIDE_VERIFICATION_DOCUMENT",
        targetId: documentId,
        action: "PRIVATE_GUIDE_DOCUMENT_ACCESSED",
        createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (!accessAudit) conflict("EVIDENCE_ACCESS_REQUIRED");
    const now = new Date();
    const reviewed = await transaction.guideVerificationDocument.updateMany({
      where: {
        id: documentId,
        guideUserId,
        reviewStatus: "PENDING",
        storageKey: { not: null },
        purgedAt: null,
      },
      data: {
        reviewStatus: decision,
        reviewedAt: now,
        reviewedByUserId: actorUserId,
        privateReviewNote: privateNote,
        applicantFeedback,
      },
    });
    if (reviewed.count !== 1) conflict();

    await writeAdminAuditEvent(transaction, {
      actorUserId,
      action: decision === "APPROVED" ? "GUIDE_DOCUMENT_APPROVED" : "GUIDE_DOCUMENT_REJECTED",
      targetType: "GUIDE_VERIFICATION_DOCUMENT",
      targetId: documentId,
    });

    if (
      decision === "REJECTED" &&
      document.documentType === "IDENTITY" &&
      profile.verificationStatus === "PENDING"
    ) {
      const updated = await transaction.guideProfile.updateMany({
        where: { userId: guideUserId, verificationStatus: "PENDING" },
        data: {
          verificationStatus: "REJECTED",
          verificationSubmittedAt: null,
          verifiedAt: null,
          verifiedByUserId: null,
        },
      });
      if (updated.count !== 1) conflict();
      await transaction.guideVerificationHistory.create({
        data: {
          guideUserId,
          actorUserId,
          eventType: "APPLICATION_REJECTED",
          fromStatus: "PENDING",
          toStatus: "REJECTED",
          privateNote,
          applicantFeedback: applicantFeedback ?? undefined,
        },
      });
      await scheduleFinalIdentityRetention(transaction, guideUserId, now);
    }
  });
  return getGuideReviewDetail(guideUserId);
}

export async function reviewGuidePhoto(
  guideUserId: string,
  photoId: string,
  actorUserId: string,
  decision: "APPROVED" | "REJECTED",
  privateNote: string,
  applicantFeedback: string | null,
) {
  await serializable(async (transaction) => {
    await assertAdminActor(transaction, actorUserId);
    assertNotSelfReview(actorUserId, guideUserId);
    const profile = await transaction.guideProfile.findUnique({
      where: { userId: guideUserId },
      include: { user: { select: { role: true } } },
    });
    if (!profile || profile.user.role !== "GUIDE") notFound();
    const photo = await transaction.guideProfilePhotoAsset.findFirst({
      where: {
        id: photoId,
        guideUserId,
        reviewStatus: "PENDING",
        storageKey: { not: null },
        purgedAt: null,
      },
      select: { id: true },
    });
    if (!photo) conflict("PHOTO_NOT_PENDING");
    const accessAudit = await transaction.adminAuditEvent.findFirst({
      where: {
        actorUserId,
        targetType: "GUIDE_PROFILE_PHOTO",
        targetId: photoId,
        action: "PRIVATE_GUIDE_PHOTO_ACCESSED",
        createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (!accessAudit) conflict("EVIDENCE_ACCESS_REQUIRED");
    const now = new Date();
    const reviewed = await transaction.guideProfilePhotoAsset.updateMany({
      where: {
        id: photoId,
        guideUserId,
        reviewStatus: "PENDING",
        storageKey: { not: null },
        purgedAt: null,
      },
      data: {
        reviewStatus: decision,
        reviewedAt: now,
        reviewedByUserId: actorUserId,
        privateReviewNote: privateNote,
        applicantFeedback,
      },
    });
    if (reviewed.count !== 1) conflict();
    await writeAdminAuditEvent(transaction, {
      actorUserId,
      action: decision === "APPROVED" ? "GUIDE_PHOTO_APPROVED" : "GUIDE_PHOTO_REJECTED",
      targetType: "GUIDE_PROFILE_PHOTO",
      targetId: photoId,
    });
    if (decision === "APPROVED") {
      const updated = await transaction.guideProfile.updateMany({
        where: { userId: guideUserId },
        data: { publicPhotoAssetId: photoId },
      });
      if (updated.count !== 1) conflict();
    }
  });
  return getGuideReviewDetail(guideUserId);
}
