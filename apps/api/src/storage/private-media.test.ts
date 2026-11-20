import { describe, expect, it } from "vitest";
import {
  MAX_FILES_PER_UPLOAD_REQUEST,
  MAX_VERIFICATION_DOCUMENTS_PER_GUIDE,
  PROFILE_PHOTO_MAX_BYTES,
  VERIFICATION_DOCUMENT_MAX_BYTES,
  canVerifyGuideWithDocuments,
  guideApplicationRequiresCredentialEvidence,
  isGuideProfilePhotoPubliclyEligible,
  profilePhotoMetadataSchema,
  toAdminGuideDocumentMetadata,
  toGuideDocumentOwnerView,
  verificationDocumentMetadataSchema,
} from "./private-media.ts";

const photoMetadata = {
  mimeType: "image/webp",
  byteSize: 48_000,
  width: 640,
  height: 640,
};

const documentMetadata = {
  documentType: "IDENTITY",
  mimeType: "application/pdf",
  byteSize: 240_000,
};

const documentRecord = {
  id: "doc-id",
  guideUserId: "guide-id",
  documentType: "IDENTITY",
  storageKey: "a".repeat(64),
  mimeType: "application/pdf",
  byteSize: 240_000,
  sha256: "b".repeat(64),
  reviewStatus: "PENDING",
  uploadedAt: new Date("2026-11-19T08:00:00.000Z"),
  reviewedAt: null,
  reviewedByUserId: null,
  applicantFeedback: "Please provide a clearer scan.",
  privateReviewNote: "private reviewer note marker",
  retentionDeleteAfter: null,
  retentionHoldReason: null,
  purgedAt: null,
};

describe("private guide media metadata policy", () => {
  it("validates server-inspected photo and document metadata within configured limits", () => {
    expect(profilePhotoMetadataSchema.safeParse(photoMetadata).success).toBe(true);
    expect(verificationDocumentMetadataSchema.safeParse(documentMetadata).success).toBe(true);
    expect(
      profilePhotoMetadataSchema.safeParse({
        ...photoMetadata,
        byteSize: PROFILE_PHOTO_MAX_BYTES + 1,
      }).success,
    ).toBe(false);
    expect(
      verificationDocumentMetadataSchema.safeParse({
        ...documentMetadata,
        byteSize: VERIFICATION_DOCUMENT_MAX_BYTES + 1,
      }).success,
    ).toBe(false);
  });

  it("rejects untrusted file names and unsupported media types in metadata", () => {
    expect(
      verificationDocumentMetadataSchema.safeParse({
        ...documentMetadata,
        originalFileName: "../../public/id.pdf",
      }).success,
    ).toBe(false);
    expect(
      profilePhotoMetadataSchema.safeParse({ ...photoMetadata, mimeType: "image/svg+xml" }).success,
    ).toBe(false);
    expect(
      verificationDocumentMetadataSchema.safeParse({
        ...documentMetadata,
        mimeType: "text/html",
      }).success,
    ).toBe(false);
    expect(MAX_FILES_PER_UPLOAD_REQUEST).toBe(1);
    expect(MAX_VERIFICATION_DOCUMENTS_PER_GUIDE).toBe(5);
  });

  it("requires a currently approved, unpurged identity document to verify a pending guide", () => {
    const approvedIdentity = {
      documentType: "IDENTITY",
      reviewStatus: "APPROVED",
      storageKey: "c".repeat(64),
      purgedAt: null,
    };
    expect(canVerifyGuideWithDocuments("PENDING", [approvedIdentity])).toBe(true);
    expect(canVerifyGuideWithDocuments("DRAFT", [approvedIdentity])).toBe(false);
    expect(
      canVerifyGuideWithDocuments("PENDING", [{ ...approvedIdentity, reviewStatus: "PENDING" }]),
    ).toBe(false);
    expect(
      canVerifyGuideWithDocuments("PENDING", [{ ...approvedIdentity, purgedAt: new Date() }]),
    ).toBe(false);
    expect(
      canVerifyGuideWithDocuments("PENDING", [
        { ...approvedIdentity, documentType: "QUALIFICATION" },
      ]),
    ).toBe(false);
  });

  it("requires substantiating evidence for professional credential claims", () => {
    expect(
      guideApplicationRequiresCredentialEvidence({
        bio: "A certified local guide.",
        guidingSpecializations: [],
        experienceSummary: null,
      }),
    ).toBe(true);
    expect(
      guideApplicationRequiresCredentialEvidence({
        bio: "I enjoy sharing Nairobi's history.",
        guidingSpecializations: ["Culture"],
        experienceSummary: "Several years of experience.",
      }),
    ).toBe(false);
  });

  it("makes a photo public only when both the guide and photo are approved and bytes remain", () => {
    expect(isGuideProfilePhotoPubliclyEligible("VERIFIED", "APPROVED", "d".repeat(64), null)).toBe(
      true,
    );
    expect(isGuideProfilePhotoPubliclyEligible("PENDING", "APPROVED", "d".repeat(64), null)).toBe(
      false,
    );
    expect(isGuideProfilePhotoPubliclyEligible("VERIFIED", "PENDING", "d".repeat(64), null)).toBe(
      false,
    );
    expect(isGuideProfilePhotoPubliclyEligible("VERIFIED", "APPROVED", null, new Date())).toBe(
      false,
    );
  });

  it("keeps owner document metadata separate from reviewer-only metadata and storage identifiers", () => {
    const ownerView = toGuideDocumentOwnerView(documentRecord);
    expect(ownerView).toMatchObject({ documentType: "IDENTITY", reviewStatus: "PENDING" });
    expect(ownerView).not.toHaveProperty("storageKey");
    expect(ownerView).not.toHaveProperty("sha256");
    expect(ownerView).not.toHaveProperty("privateReviewNote");
    expect(ownerView).not.toHaveProperty("reviewedByUserId");
    expect(ownerView.applicantFeedback).toBe("Please provide a clearer scan.");

    const adminView = toAdminGuideDocumentMetadata(documentRecord);
    expect(adminView.privateReviewNote).toBe("private reviewer note marker");
    expect(adminView.contentAvailable).toBe(true);
    expect(adminView.contentUrl).toBe("/api/v1/admin/guide-verification-documents/doc-id/content");
    expect(adminView).not.toHaveProperty("storageKey");
    expect(adminView).not.toHaveProperty("sha256");
  });
});
