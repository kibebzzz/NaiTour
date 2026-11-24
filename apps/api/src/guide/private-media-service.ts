import { Readable } from "node:stream";
import { Prisma } from "../generated/prisma/client.ts";
import type { GuideVerificationDocumentReviewStatus } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { cancelOpenRequestsForGuide } from "./request-service.ts";
import {
  MAX_VERIFICATION_DOCUMENTS_PER_GUIDE,
  isGuideProfilePhotoPubliclyEligible,
  toGuideDocumentOwnerView,
} from "../storage/private-media.ts";
import {
  PrivateMediaValidationError,
  processProfilePhoto,
  processVerificationDocument,
} from "../storage/private-media-processing.ts";
import type { PrivateStorage } from "../storage/private-storage.ts";
import type { VerificationDocumentMetadata } from "../storage/private-media.ts";

const activeDocumentStatuses: GuideVerificationDocumentReviewStatus[] = [
  "PENDING",
  "APPROVED",
  "REJECTED",
];
const MAX_PHOTO_HISTORY = 30;
const MAX_DOCUMENT_PAGE_SIZE = 50;

export class GuidePrivateMediaError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "GuidePrivateMediaError";
    this.status = status;
    this.code = code;
  }
}

function ensureGuideProfile(status: string | null | undefined): asserts status is string {
  if (status === null || status === undefined) {
    throw new GuidePrivateMediaError(404, "GUIDE_PROFILE_NOT_FOUND", "Guide profile not found.");
  }
}

function assertEvidenceChangesAllowed(status: string) {
  if (status === "PENDING") {
    throw new GuidePrivateMediaError(
      409,
      "APPLICATION_UNDER_REVIEW",
      "Verification documents cannot be changed while the application is under review.",
    );
  }
  if (status === "SUSPENDED") {
    throw new GuidePrivateMediaError(
      409,
      "APPLICATION_SUSPENDED",
      "Verification documents cannot be changed while verification is suspended.",
    );
  }
}

async function revokeVerifiedGuide(
  transaction: Prisma.TransactionClient,
  userId: string,
  status: string,
) {
  if (status !== "VERIFIED") return;
  const updated = await transaction.guideProfile.updateMany({
    where: { userId, verificationStatus: "VERIFIED" },
    data: {
      verificationStatus: "DRAFT",
      verificationSubmittedAt: null,
      verifiedAt: null,
      verifiedByUserId: null,
    },
  });
  if (updated.count !== 1) {
    throw new GuidePrivateMediaError(
      409,
      "APPLICATION_CHANGED",
      "The guide application changed during this request. Reload it and try again.",
    );
  }
  await cancelOpenRequestsForGuide(transaction, userId);
  await transaction.guideVerificationHistory.create({
    data: {
      guideUserId: userId,
      actorUserId: userId,
      eventType: "VERIFIED_PROFILE_EDITED",
      fromStatus: "VERIFIED",
      toStatus: "DRAFT",
      applicantFeedback: "Verification evidence changed and requires administrator review.",
    },
  });
}

async function saveStoredBytes(storage: PrivateStorage, buffer: Buffer, maxBytes: number) {
  return storage.writeObject(Readable.from([buffer]), maxBytes);
}

async function purgeStorageObject(
  storage: PrivateStorage,
  storageKey: string,
  onPurged: () => Promise<void>,
) {
  await storage.deleteObject(storageKey);
  await onPurged();
}

export async function listGuideProfilePhotos(userId: string) {
  const profile = await prisma.guideProfile.findUnique({
    where: { userId },
    select: {
      userId: true,
      verificationStatus: true,
      publicPhotoAssetId: true,
      publicPhotoAsset: {
        select: {
          id: true,
          storageKey: true,
          reviewStatus: true,
          purgedAt: true,
        },
      },
      photoAssets: {
        orderBy: { uploadedAt: "desc" },
        take: MAX_PHOTO_HISTORY,
        select: {
          id: true,
          guideUserId: true,
          storageKey: true,
          mimeType: true,
          byteSize: true,
          sha256: true,
          width: true,
          height: true,
          reviewStatus: true,
          uploadedAt: true,
          reviewedAt: true,
          reviewedByUserId: true,
          applicantFeedback: true,
          privateReviewNote: true,
          purgedAt: true,
        },
      },
    },
  });
  ensureGuideProfile(profile?.verificationStatus);
  return {
    photos: profile.photoAssets.map((photo) => ({
      id: photo.id,
      reviewStatus: photo.reviewStatus,
      mimeType: photo.mimeType,
      byteSize: photo.byteSize,
      width: photo.width,
      height: photo.height,
      uploadedAt: photo.uploadedAt.toISOString(),
      reviewedAt: photo.reviewedAt?.toISOString() ?? null,
      applicantFeedback: photo.applicantFeedback,
      isCurrentPublicPhoto:
        profile.publicPhotoAssetId === photo.id &&
        isGuideProfilePhotoPubliclyEligible(
          profile.verificationStatus,
          photo.reviewStatus,
          photo.storageKey,
          photo.purgedAt,
        ),
    })),
    publicPhotoUrl:
      profile.publicPhotoAsset &&
      isGuideProfilePhotoPubliclyEligible(
        profile.verificationStatus,
        profile.publicPhotoAsset.reviewStatus,
        profile.publicPhotoAsset.storageKey,
        profile.publicPhotoAsset.purgedAt,
      )
        ? `/api/v1/guides/${profile.userId}/profile-photo`
        : null,
  };
}

export async function uploadGuideProfilePhoto(
  userId: string,
  input: Buffer,
  declaredMimeType: string,
  storage: PrivateStorage,
) {
  const processed = await processProfilePhoto(input, declaredMimeType);
  const stored = await saveStoredBytes(storage, processed.buffer, processed.byteSize);
  let photoId: string;
  let oldPending: Array<{ id: string; storageKey: string | null }>;
  try {
    ({ photoId, oldPending } = await prisma.$transaction(
      async (transaction) => {
        const profile = await transaction.guideProfile.findUnique({
          where: { userId },
          select: { verificationStatus: true },
        });
        ensureGuideProfile(profile?.verificationStatus);
        const pending = await transaction.guideProfilePhotoAsset.findMany({
          where: { guideUserId: userId, reviewStatus: "PENDING" },
          select: { id: true, storageKey: true },
        });
        for (const previous of pending) {
          await transaction.guideProfilePhotoAsset.updateMany({
            where: { id: previous.id, guideUserId: userId, reviewStatus: "PENDING" },
            data: { reviewStatus: "PURGE_PENDING" },
          });
        }
        const photo = await transaction.guideProfilePhotoAsset.create({
          data: {
            guideUserId: userId,
            storageKey: stored.storageKey,
            mimeType: processed.mimeType,
            byteSize: processed.byteSize,
            sha256: processed.sha256,
            width: processed.width,
            height: processed.height,
            reviewStatus: "PENDING",
          },
          select: { id: true },
        });
        return { photoId: photo.id, oldPending: pending };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ));
  } catch (error) {
    await storage.deleteObject(stored.storageKey).catch(() => undefined);
    throw error;
  }

  for (const previous of oldPending) {
    if (!previous.storageKey) continue;
    try {
      await purgeStorageObject(storage, previous.storageKey, async () => {
        await prisma.guideProfilePhotoAsset.updateMany({
          where: { id: previous.id, reviewStatus: "PURGE_PENDING" },
          data: { reviewStatus: "PURGED", storageKey: null, purgedAt: new Date() },
        });
      });
    } catch {
      // The previous pending asset remains non-public and marked PURGE_PENDING for safe cleanup.
    }
  }
  return { photoId, photos: await listGuideProfilePhotos(userId) };
}

export async function listGuideVerificationDocuments(
  userId: string,
  page: number,
  pageSize: number,
) {
  const [documents, total] = await Promise.all([
    prisma.guideVerificationDocument.findMany({
      where: { guideUserId: userId },
      orderBy: { uploadedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: Math.min(pageSize, MAX_DOCUMENT_PAGE_SIZE),
    }),
    prisma.guideVerificationDocument.count({ where: { guideUserId: userId } }),
  ]);
  return {
    documents: documents.map(toGuideDocumentOwnerView),
    page,
    pageSize: Math.min(pageSize, MAX_DOCUMENT_PAGE_SIZE),
    total,
  };
}

async function createDocumentRecord(
  userId: string,
  documentType: VerificationDocumentMetadata["documentType"],
  processed: Awaited<ReturnType<typeof processVerificationDocument>>,
  storage: PrivateStorage,
) {
  const stored = await saveStoredBytes(storage, processed.buffer, processed.byteSize);
  try {
    const document = await prisma.$transaction(
      async (transaction) => {
        const profile = await transaction.guideProfile.findUnique({
          where: { userId },
          select: { verificationStatus: true },
        });
        ensureGuideProfile(profile?.verificationStatus);
        assertEvidenceChangesAllowed(profile.verificationStatus);

        const count = await transaction.guideVerificationDocument.count({
          where: { guideUserId: userId, reviewStatus: { in: activeDocumentStatuses } },
        });
        if (count >= MAX_VERIFICATION_DOCUMENTS_PER_GUIDE) {
          throw new GuidePrivateMediaError(
            409,
            "DOCUMENT_LIMIT_REACHED",
            "The maximum number of active verification documents has been reached.",
          );
        }
        if (
          documentType === "IDENTITY" &&
          (await transaction.guideVerificationDocument.count({
            where: {
              guideUserId: userId,
              documentType,
              reviewStatus: { in: activeDocumentStatuses },
            },
          })) > 0
        ) {
          throw new GuidePrivateMediaError(
            409,
            "IDENTITY_DOCUMENT_EXISTS",
            "Use the replace action for an existing identity document.",
          );
        }

        await revokeVerifiedGuide(transaction, userId, profile.verificationStatus);
        return transaction.guideVerificationDocument.create({
          data: {
            guideUserId: userId,
            documentType,
            storageKey: stored.storageKey,
            mimeType: processed.mimeType,
            byteSize: processed.byteSize,
            sha256: processed.sha256,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return document;
  } catch (error) {
    await storage.deleteObject(stored.storageKey).catch(() => undefined);
    throw error;
  }
}

export async function uploadGuideVerificationDocument(
  userId: string,
  documentType: VerificationDocumentMetadata["documentType"],
  input: Buffer,
  declaredMimeType: string,
  storage: PrivateStorage,
) {
  const processed = await processVerificationDocument(input, documentType, declaredMimeType);
  const document = await createDocumentRecord(userId, documentType, processed, storage);
  return toGuideDocumentOwnerView(document);
}

async function getOwnedActiveDocument(userId: string, documentId: string) {
  const document = await prisma.guideVerificationDocument.findFirst({
    where: {
      id: documentId,
      guideUserId: userId,
      reviewStatus: { in: activeDocumentStatuses },
      storageKey: { not: null },
      purgedAt: null,
    },
  });
  if (!document || !document.storageKey) {
    throw new GuidePrivateMediaError(404, "DOCUMENT_NOT_FOUND", "Verification document not found.");
  }
  return document;
}

export async function openOwnedVerificationDocument(
  userId: string,
  documentId: string,
  storage: PrivateStorage,
) {
  const document = await getOwnedActiveDocument(userId, documentId);
  return { document, stream: await storage.openReadStream(document.storageKey!) };
}

export async function replaceGuideVerificationDocument(
  userId: string,
  documentId: string,
  input: Buffer,
  declaredMimeType: string,
  storage: PrivateStorage,
) {
  const original = await getOwnedActiveDocument(userId, documentId);
  if (original.retentionHoldReason) {
    throw new GuidePrivateMediaError(
      409,
      "DOCUMENT_RETENTION_HOLD",
      "This document cannot be replaced while a retention hold is active.",
    );
  }
  const documentType = original.documentType as VerificationDocumentMetadata["documentType"];
  const processed = await processVerificationDocument(input, documentType, declaredMimeType);
  const stored = await saveStoredBytes(storage, processed.buffer, processed.byteSize);
  let replacement;
  try {
    replacement = await prisma.$transaction(
      async (transaction) => {
        const profile = await transaction.guideProfile.findUnique({
          where: { userId },
          select: { verificationStatus: true },
        });
        ensureGuideProfile(profile?.verificationStatus);
        assertEvidenceChangesAllowed(profile.verificationStatus);
        const current = await transaction.guideVerificationDocument.findFirst({
          where: {
            id: documentId,
            guideUserId: userId,
            reviewStatus: { in: activeDocumentStatuses },
            storageKey: { not: null },
            retentionHoldReason: null,
          },
        });
        if (!current) {
          throw new GuidePrivateMediaError(
            409,
            "DOCUMENT_CHANGED",
            "The document changed during this request. Reload your documents and try again.",
          );
        }
        await revokeVerifiedGuide(transaction, userId, profile.verificationStatus);
        const retired = await transaction.guideVerificationDocument.updateMany({
          where: { id: current.id, guideUserId: userId, reviewStatus: current.reviewStatus },
          data: { reviewStatus: "PURGE_PENDING" },
        });
        if (retired.count !== 1) {
          throw new GuidePrivateMediaError(
            409,
            "DOCUMENT_CHANGED",
            "The document changed during this request. Reload your documents and try again.",
          );
        }
        return {
          document: await transaction.guideVerificationDocument.create({
            data: {
              guideUserId: userId,
              documentType,
              storageKey: stored.storageKey,
              mimeType: processed.mimeType,
              byteSize: processed.byteSize,
              sha256: processed.sha256,
            },
          }),
          oldStorageKey: current.storageKey!,
          oldId: current.id,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    await storage.deleteObject(stored.storageKey).catch(() => undefined);
    throw error;
  }

  try {
    await purgeStorageObject(storage, replacement.oldStorageKey, async () => {
      await prisma.guideVerificationDocument.updateMany({
        where: { id: replacement.oldId, reviewStatus: "PURGE_PENDING" },
        data: { reviewStatus: "PURGED", storageKey: null, purgedAt: new Date() },
      });
    });
  } catch {
    // The old file remains inaccessible and marked PURGE_PENDING for safe later cleanup.
  }
  return toGuideDocumentOwnerView(replacement.document);
}

export async function deleteGuideVerificationDocument(
  userId: string,
  documentId: string,
  storage: PrivateStorage,
) {
  const marked = await prisma.$transaction(
    async (transaction) => {
      const profile = await transaction.guideProfile.findUnique({
        where: { userId },
        select: { verificationStatus: true },
      });
      ensureGuideProfile(profile?.verificationStatus);
      assertEvidenceChangesAllowed(profile.verificationStatus);
      const document = await transaction.guideVerificationDocument.findFirst({
        where: { id: documentId, guideUserId: userId },
      });
      if (!document) {
        throw new GuidePrivateMediaError(
          404,
          "DOCUMENT_NOT_FOUND",
          "Verification document not found.",
        );
      }
      if (document.reviewStatus === "PURGED") return { id: document.id, storageKey: null };
      if (document.retentionHoldReason) {
        throw new GuidePrivateMediaError(
          409,
          "DOCUMENT_RETENTION_HOLD",
          "This document cannot be deleted while a retention hold is active.",
        );
      }
      if (!activeDocumentStatuses.includes(document.reviewStatus)) {
        throw new GuidePrivateMediaError(
          409,
          "DOCUMENT_NOT_REPLACEABLE",
          "This document is already being removed or is no longer active.",
        );
      }
      await revokeVerifiedGuide(transaction, userId, profile.verificationStatus);
      const update = await transaction.guideVerificationDocument.updateMany({
        where: {
          id: document.id,
          guideUserId: userId,
          reviewStatus: document.reviewStatus,
          retentionHoldReason: null,
        },
        data: { reviewStatus: "PURGE_PENDING" },
      });
      if (update.count !== 1) {
        throw new GuidePrivateMediaError(
          409,
          "DOCUMENT_CHANGED",
          "The document changed during this request. Reload your documents and try again.",
        );
      }
      return { id: document.id, storageKey: document.storageKey };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  if (marked.storageKey) {
    await purgeStorageObject(storage, marked.storageKey, async () => {
      await prisma.guideVerificationDocument.updateMany({
        where: { id: marked.id, reviewStatus: "PURGE_PENDING" },
        data: { reviewStatus: "PURGED", storageKey: null, purgedAt: new Date() },
      });
    });
  }
  return { id: marked.id, reviewStatus: "PURGED" as const };
}

export async function openAdminVerificationDocument(documentId: string, storage: PrivateStorage) {
  const document = await prisma.guideVerificationDocument.findFirst({
    where: {
      id: documentId,
      reviewStatus: { in: activeDocumentStatuses },
      storageKey: { not: null },
      purgedAt: null,
    },
  });
  if (!document || !document.storageKey) {
    throw new GuidePrivateMediaError(404, "DOCUMENT_NOT_FOUND", "Verification document not found.");
  }
  return { document, stream: await storage.openReadStream(document.storageKey) };
}

export async function openAdminGuideProfilePhoto(photoId: string, storage: PrivateStorage) {
  const photo = await prisma.guideProfilePhotoAsset.findFirst({
    where: {
      id: photoId,
      reviewStatus: { in: ["PENDING", "APPROVED", "REJECTED"] },
      storageKey: { not: null },
      purgedAt: null,
    },
  });
  if (!photo || !photo.storageKey) {
    throw new GuidePrivateMediaError(404, "PHOTO_NOT_FOUND", "Profile photograph not found.");
  }
  return { photo, stream: await storage.openReadStream(photo.storageKey) };
}

export async function openPublicGuideProfilePhoto(userId: string, storage: PrivateStorage) {
  const profile = await prisma.guideProfile.findUnique({
    where: { userId },
    select: {
      verificationStatus: true,
      user: { select: { isActive: true, role: true } },
      publicPhotoAsset: {
        select: {
          id: true,
          guideUserId: true,
          storageKey: true,
          mimeType: true,
          byteSize: true,
          sha256: true,
          reviewStatus: true,
          uploadedAt: true,
          reviewedAt: true,
          reviewedByUserId: true,
          privateReviewNote: true,
          purgedAt: true,
        },
      },
    },
  });
  const photo = profile?.publicPhotoAsset;
  if (
    !profile ||
    !profile.user.isActive ||
    profile.user.role !== "GUIDE" ||
    !photo ||
    !isGuideProfilePhotoPubliclyEligible(
      profile.verificationStatus,
      photo.reviewStatus,
      photo.storageKey,
      photo.purgedAt,
    )
  ) {
    throw new GuidePrivateMediaError(404, "PHOTO_NOT_FOUND", "Profile photograph not found.");
  }
  return { photo, stream: await storage.openReadStream(photo.storageKey!) };
}

export function isPrivateMediaValidationError(
  error: unknown,
): error is PrivateMediaValidationError {
  return error instanceof PrivateMediaValidationError;
}
