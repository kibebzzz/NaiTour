import {
  missingGuideApplicationFields,
  type GuideApplicationFields,
  type GuideVerificationDocument,
  type GuideVerificationStatus,
} from "../api/guide.ts";

export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const supportedProfilePhotoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export type LocalProfilePhotoPreview = { file: File; url: string };

export function validateProfilePhotoFile(file: Pick<File, "type" | "size">): string | null {
  if (!supportedProfilePhotoTypes.has(file.type)) {
    return "Choose a JPEG, PNG, or WebP image.";
  }
  if (file.size < 1 || file.size > PROFILE_PHOTO_MAX_BYTES) {
    return "Profile photographs must be no larger than 5 MB.";
  }
  return null;
}

export function createProfilePhotoPreviewManager(
  objectUrls: Pick<typeof URL, "createObjectURL" | "revokeObjectURL"> = URL,
) {
  let current: LocalProfilePhotoPreview | null = null;

  function clear() {
    if (!current) return;
    objectUrls.revokeObjectURL(current.url);
    current = null;
  }

  return {
    select(file: File): LocalProfilePhotoPreview {
      clear();
      current = { file, url: objectUrls.createObjectURL(file) };
      return current;
    },
    clear,
    dispose: clear,
  };
}

export function getGuideSubmissionBlockers(
  fields: GuideApplicationFields,
  documents: GuideVerificationDocument[],
): string[] {
  const blockers = missingGuideApplicationFields(fields);
  const hasUsableIdentityDocument = documents.some(
    (document) =>
      document.documentType === "IDENTITY" &&
      (document.reviewStatus === "PENDING" || document.reviewStatus === "APPROVED"),
  );
  if (!hasUsableIdentityDocument) {
    blockers.push("One pending or approved identity document");
  }
  return blockers;
}

export function canSubmitGuideApplication(
  status: GuideVerificationStatus,
  blockers: string[],
  mediaReady: boolean,
  busy: boolean,
): boolean {
  return (
    (status === "DRAFT" || status === "REJECTED") && blockers.length === 0 && mediaReady && !busy
  );
}
