-- Add private guide-media metadata only. This migration stores no file bytes and does not
-- change existing guide application, authentication, tourism, or publication records.

CREATE TYPE "GuideProfilePhotoReviewStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'SUPERSEDED',
    'PURGE_PENDING',
    'PURGED'
);

CREATE TYPE "GuideVerificationDocumentType" AS ENUM (
    'IDENTITY',
    'PROFESSIONAL_LICENSE',
    'QUALIFICATION'
);

CREATE TYPE "GuideVerificationDocumentReviewStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'SUPERSEDED',
    'PURGE_PENDING',
    'PURGED'
);

CREATE TYPE "GuideDocumentRetentionHoldReason" AS ENUM (
    'ACTIVE_APPEAL',
    'LEGAL_REQUIREMENT',
    'OTHER'
);

ALTER TABLE "guide_profiles"
    ADD COLUMN "public_photo_asset_id" UUID;

CREATE UNIQUE INDEX "guide_profiles_user_id_public_photo_asset_id_key"
    ON "guide_profiles"("user_id", "public_photo_asset_id");

CREATE TABLE "guide_profile_photo_assets" (
    "id" UUID NOT NULL,
    "guide_user_id" UUID NOT NULL,
    "storage_key" CHAR(64),
    "mime_type" VARCHAR(32) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "sha256" CHAR(64),
    "width" INTEGER,
    "height" INTEGER,
    "review_status" "GuideProfilePhotoReviewStatus" NOT NULL DEFAULT 'PENDING',
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_user_id" UUID,
    "private_review_note" VARCHAR(1000),
    "purged_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "guide_profile_photo_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "guide_profile_photo_assets_size_check"
        CHECK ("byte_size" BETWEEN 1 AND 5242880),
    CONSTRAINT "guide_profile_photo_assets_mime_type_check"
        CHECK ("mime_type" IN ('image/jpeg', 'image/png', 'image/webp')),
    CONSTRAINT "guide_profile_photo_assets_storage_key_check"
        CHECK ("storage_key" IS NULL OR "storage_key" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "guide_profile_photo_assets_sha256_check"
        CHECK ("sha256" IS NULL OR "sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "guide_profile_photo_assets_dimensions_check"
        CHECK (("width" IS NULL AND "height" IS NULL) OR
               ("width" BETWEEN 1 AND 8192 AND "height" BETWEEN 1 AND 8192)),
    CONSTRAINT "guide_profile_photo_assets_purged_check"
        CHECK (("review_status" = 'PURGED' AND "storage_key" IS NULL AND "purged_at" IS NOT NULL) OR
               ("review_status" <> 'PURGED' AND "storage_key" IS NOT NULL AND "purged_at" IS NULL))
);

CREATE UNIQUE INDEX "guide_profile_photo_assets_storage_key_key"
    ON "guide_profile_photo_assets"("storage_key");
CREATE UNIQUE INDEX "guide_profile_photo_assets_guide_user_id_id_key"
    ON "guide_profile_photo_assets"("guide_user_id", "id");
CREATE INDEX "guide_profile_photo_assets_review_status_uploaded_at_idx"
    ON "guide_profile_photo_assets"("review_status", "uploaded_at");
CREATE INDEX "guide_profile_photo_assets_guide_user_id_review_status_uploaded_at_idx"
    ON "guide_profile_photo_assets"("guide_user_id", "review_status", "uploaded_at");
CREATE INDEX "guide_profile_photo_assets_reviewed_by_user_id_reviewed_at_idx"
    ON "guide_profile_photo_assets"("reviewed_by_user_id", "reviewed_at");

ALTER TABLE "guide_profile_photo_assets"
    ADD CONSTRAINT "guide_profile_photo_assets_guide_user_id_fkey"
        FOREIGN KEY ("guide_user_id") REFERENCES "guide_profiles"("user_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "guide_profile_photo_assets_reviewed_by_user_id_fkey"
        FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "guide_profiles"
    ADD CONSTRAINT "guide_profiles_public_photo_owner_fkey"
    FOREIGN KEY ("user_id", "public_photo_asset_id")
    REFERENCES "guide_profile_photo_assets"("guide_user_id", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "guide_verification_documents" (
    "id" UUID NOT NULL,
    "guide_user_id" UUID NOT NULL,
    "document_type" "GuideVerificationDocumentType" NOT NULL,
    "storage_key" CHAR(64),
    "mime_type" VARCHAR(32) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "sha256" CHAR(64),
    "review_status" "GuideVerificationDocumentReviewStatus" NOT NULL DEFAULT 'PENDING',
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_user_id" UUID,
    "private_review_note" VARCHAR(1000),
    "retention_delete_after" TIMESTAMPTZ(6),
    "retention_hold_reason" "GuideDocumentRetentionHoldReason",
    "retention_hold_set_at" TIMESTAMPTZ(6),
    "purged_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "guide_verification_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "guide_verification_documents_size_check"
        CHECK ("byte_size" BETWEEN 1 AND 10485760),
    CONSTRAINT "guide_verification_documents_mime_type_check"
        CHECK ("mime_type" IN ('application/pdf', 'image/jpeg', 'image/png')),
    CONSTRAINT "guide_verification_documents_storage_key_check"
        CHECK ("storage_key" IS NULL OR "storage_key" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "guide_verification_documents_sha256_check"
        CHECK ("sha256" IS NULL OR "sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "guide_verification_documents_purged_check"
        CHECK (("review_status" = 'PURGED' AND "storage_key" IS NULL AND "purged_at" IS NOT NULL) OR
               ("review_status" <> 'PURGED' AND "storage_key" IS NOT NULL AND "purged_at" IS NULL)),
    CONSTRAINT "guide_verification_documents_retention_hold_check"
        CHECK (("retention_hold_reason" IS NULL) = ("retention_hold_set_at" IS NULL)),
    CONSTRAINT "guide_verification_documents_retention_date_check"
        CHECK ("retention_delete_after" IS NULL OR
               ("reviewed_at" IS NOT NULL AND "retention_hold_reason" IS NULL))
);

CREATE UNIQUE INDEX "guide_verification_documents_storage_key_key"
    ON "guide_verification_documents"("storage_key");
CREATE INDEX "guide_verification_documents_guide_user_id_document_type_review_status_uploaded_at_idx"
    ON "guide_verification_documents"("guide_user_id", "document_type", "review_status", "uploaded_at");
CREATE INDEX "guide_verification_documents_review_status_uploaded_at_idx"
    ON "guide_verification_documents"("review_status", "uploaded_at");
CREATE INDEX "guide_verification_documents_reviewed_by_user_id_reviewed_at_idx"
    ON "guide_verification_documents"("reviewed_by_user_id", "reviewed_at");
CREATE INDEX "guide_verification_documents_retention_delete_after_retention_hold_reason_idx"
    ON "guide_verification_documents"("retention_delete_after", "retention_hold_reason");

ALTER TABLE "guide_verification_documents"
    ADD CONSTRAINT "guide_verification_documents_guide_user_id_fkey"
        FOREIGN KEY ("guide_user_id") REFERENCES "guide_profiles"("user_id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "guide_verification_documents_reviewed_by_user_id_fkey"
        FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE;
