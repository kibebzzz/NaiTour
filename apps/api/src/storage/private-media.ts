import { z } from "zod";

export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const VERIFICATION_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const MAX_VERIFICATION_DOCUMENTS_PER_GUIDE = 5;
export const MAX_FILES_PER_UPLOAD_REQUEST = 1;
export const MAX_DECODED_IMAGE_DIMENSION = 8192;

export const PROFILE_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const VERIFICATION_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;

export const guideVerificationDocumentTypes = [
  "IDENTITY",
  "PROFESSIONAL_LICENSE",
  "QUALIFICATION",
] as const;

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

// These schemas validate results of server-side byte-signature checks and image decoding.
export const profilePhotoMetadataSchema = z
  .object({
    mimeType: z.enum(PROFILE_PHOTO_MIME_TYPES),
    byteSize: z.number().int().min(1).max(PROFILE_PHOTO_MAX_BYTES),
    sha256: sha256Schema.optional(),
    width: z.number().int().min(1).max(MAX_DECODED_IMAGE_DIMENSION),
    height: z.number().int().min(1).max(MAX_DECODED_IMAGE_DIMENSION),
  })
  .strict();

export const verificationDocumentMetadataSchema = z
  .object({
    documentType: z.enum(guideVerificationDocumentTypes),
    mimeType: z.enum(VERIFICATION_DOCUMENT_MIME_TYPES),
    byteSize: z.number().int().min(1).max(VERIFICATION_DOCUMENT_MAX_BYTES),
    sha256: sha256Schema.optional(),
  })
  .strict();

export type VerificationDocumentMetadata = z.infer<typeof verificationDocumentMetadataSchema>;

export type VerificationDocumentViewRecord = {
  id: string;
  guideUserId: string;
  documentType: string;
  storageKey: string | null;
  mimeType: string;
  byteSize: number;
  sha256: string | null;
  reviewStatus: string;
  uploadedAt: Date;
  reviewedAt: Date | null;
  reviewedByUserId: string | null;
  applicantFeedback: string | null;
  privateReviewNote: string | null;
  retentionDeleteAfter: Date | null;
  retentionHoldReason: string | null;
  purgedAt: Date | null;
};

export function toGuideDocumentOwnerView(document: VerificationDocumentViewRecord) {
  return {
    id: document.id,
    documentType: document.documentType,
    reviewStatus: document.reviewStatus,
    uploadedAt: document.uploadedAt.toISOString(),
    reviewedAt: document.reviewedAt?.toISOString() ?? null,
    retentionDeleteAfter: document.retentionDeleteAfter?.toISOString() ?? null,
    applicantFeedback: document.applicantFeedback,
  };
}

export function toAdminGuideDocumentMetadata(document: VerificationDocumentViewRecord) {
  const contentAvailable =
    ["PENDING", "APPROVED", "REJECTED"].includes(document.reviewStatus) &&
    document.storageKey !== null &&
    document.purgedAt === null;
  return {
    id: document.id,
    guideUserId: document.guideUserId,
    documentType: document.documentType,
    mimeType: document.mimeType,
    byteSize: document.byteSize,
    reviewStatus: document.reviewStatus,
    uploadedAt: document.uploadedAt.toISOString(),
    reviewedAt: document.reviewedAt?.toISOString() ?? null,
    reviewedByUserId: document.reviewedByUserId,
    applicantFeedback: document.applicantFeedback,
    privateReviewNote: document.privateReviewNote,
    retentionDeleteAfter: document.retentionDeleteAfter?.toISOString() ?? null,
    retentionHoldReason: document.retentionHoldReason,
    purgedAt: document.purgedAt?.toISOString() ?? null,
    contentAvailable,
    ...(contentAvailable
      ? { contentUrl: `/api/v1/admin/guide-verification-documents/${document.id}/content` }
      : {}),
  };
}

export function guideApplicationRequiresCredentialEvidence(profile: {
  bio: string | null;
  guidingSpecializations: string[];
  experienceSummary: string | null;
}): boolean {
  const claims = [profile.bio, profile.experienceSummary, ...profile.guidingSpecializations]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return /\b(certified|certification|licensed|licence|license|accredited|accreditation|registered guide|qualified guide)\b/i.test(
    claims,
  );
}

export function isGuideProfilePhotoPubliclyEligible(
  guideVerificationStatus: string,
  photoReviewStatus: string,
  storageKey: string | null,
  purgedAt: Date | null,
): boolean {
  return (
    guideVerificationStatus === "VERIFIED" &&
    photoReviewStatus === "APPROVED" &&
    storageKey !== null &&
    purgedAt === null
  );
}

export function canVerifyGuideWithDocuments(
  applicationStatus: string,
  documents: Array<{
    documentType: string;
    reviewStatus: string;
    storageKey: string | null;
    purgedAt: Date | null;
  }>,
): boolean {
  return (
    applicationStatus === "PENDING" &&
    documents.some(
      (document) =>
        document.documentType === "IDENTITY" &&
        document.reviewStatus === "APPROVED" &&
        document.storageKey !== null &&
        document.purgedAt === null,
    )
  );
}
