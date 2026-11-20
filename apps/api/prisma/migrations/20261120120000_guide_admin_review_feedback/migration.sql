ALTER TABLE "guide_profile_photo_assets"
ADD COLUMN "applicant_feedback" VARCHAR(1000);

ALTER TABLE "guide_verification_documents"
ADD COLUMN "applicant_feedback" VARCHAR(1000);
