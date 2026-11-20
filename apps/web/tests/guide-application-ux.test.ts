import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import type { GuideApplicationFields, GuideVerificationDocument } from "../src/api/guide.ts";
import {
  canSubmitGuideApplication,
  createProfilePhotoPreviewManager,
  getGuideSubmissionBlockers,
  PROFILE_PHOTO_MAX_BYTES,
  validateProfilePhotoFile,
} from "../src/views/guide-application-ux.ts";

const completeFields: GuideApplicationFields = {
  displayName: "Nairobi Local Guide",
  bio: "I lead thoughtful walking experiences through Nairobi's history, culture, and nature.",
  languages: ["English", "Kiswahili"],
  guidingSpecializations: ["Culture", "Urban nature"],
  serviceAreas: ["Nairobi CBD", "Karen"],
  experienceSummary: "I have several years of experience guiding community walking tours.",
};

function identityDocument(
  reviewStatus: GuideVerificationDocument["reviewStatus"],
): GuideVerificationDocument {
  return {
    id: "synthetic-identity-document",
    documentType: "IDENTITY",
    reviewStatus,
    uploadedAt: "2026-11-20T00:00:00.000Z",
    reviewedAt: null,
    retentionDeleteAfter: null,
  };
}

describe("guide application page experience", () => {
  it("keeps profile, photo, documents, and final submission in the required page order", async () => {
    const source = await readFile(
      new URL("../src/views/GuideApplication.tsx", import.meta.url),
      "utf8",
    );
    const markers = ["profile", "photo", "documents", "final-review"].map((section) =>
      source.indexOf(`data-guide-section="${section}"`),
    );
    assert.ok(markers.every((index) => index >= 0));
    assert.deepEqual(
      markers,
      [...markers].sort((left, right) => left - right),
    );
    assert.match(source, /Save Profile/);
    assert.match(source, /Submit Application for Verification/);
    assert.match(source, /Selected locally; not uploaded or public/);
    assert.match(source, /awaiting administrator review \(private\)/);
  });

  it("previews a selected photo, revokes the old preview on replacement, and supports cancel and unmount cleanup", () => {
    const created: File[] = [];
    const revoked: string[] = [];
    const manager = createProfilePhotoPreviewManager({
      createObjectURL: (file) => {
        created.push(file as File);
        return `blob:preview-${created.length}`;
      },
      revokeObjectURL: (url) => revoked.push(url),
    });
    const first = new File([new Uint8Array([1])], "first.jpg", { type: "image/jpeg" });
    const replacement = new File([new Uint8Array([2])], "replacement.png", {
      type: "image/png",
    });
    const firstPreview = manager.select(first);
    assert.equal(firstPreview.file, first);
    assert.equal(firstPreview.url, "blob:preview-1");

    const replacementPreview = manager.select(replacement);
    assert.equal(replacementPreview.file, replacement);
    assert.deepEqual(revoked, [firstPreview.url]);

    manager.clear();
    assert.deepEqual(revoked, [firstPreview.url, replacementPreview.url]);

    const unmountPreview = manager.select(first);
    manager.dispose();
    assert.deepEqual(revoked, [firstPreview.url, replacementPreview.url, unmountPreview.url]);
  });

  it("validates photo type and size before creating a preview or uploading", () => {
    assert.equal(validateProfilePhotoFile({ type: "image/jpeg", size: 1 }), null);
    assert.equal(
      validateProfilePhotoFile({ type: "image/webp", size: PROFILE_PHOTO_MAX_BYTES }),
      null,
    );
    assert.equal(
      validateProfilePhotoFile({ type: "image/svg+xml", size: 1 }),
      "Choose a JPEG, PNG, or WebP image.",
    );
    assert.equal(
      validateProfilePhotoFile({ type: "image/png", size: PROFILE_PHOTO_MAX_BYTES + 1 }),
      "Profile photographs must be no larger than 5 MB.",
    );
    assert.equal(
      validateProfilePhotoFile({ type: "image/png", size: 0 }),
      "Profile photographs must be no larger than 5 MB.",
    );
  });

  it("requires complete profile fields and usable identity evidence before enabling submission", () => {
    assert.deepEqual(
      getGuideSubmissionBlockers({ ...completeFields, bio: "Too short" }, [
        identityDocument("PENDING"),
      ]),
      ["Biography (at least 30 characters)"],
    );
    assert.deepEqual(getGuideSubmissionBlockers(completeFields, []), [
      "One pending or approved identity document",
    ]);
    assert.deepEqual(getGuideSubmissionBlockers(completeFields, [identityDocument("REJECTED")]), [
      "One pending or approved identity document",
    ]);
    assert.deepEqual(getGuideSubmissionBlockers(completeFields, [identityDocument("PENDING")]), []);
    assert.deepEqual(
      getGuideSubmissionBlockers(completeFields, [identityDocument("APPROVED")]),
      [],
    );

    const blockers = getGuideSubmissionBlockers(completeFields, [identityDocument("PENDING")]);
    assert.equal(canSubmitGuideApplication("DRAFT", blockers, true, false), true);
    assert.equal(canSubmitGuideApplication("REJECTED", blockers, true, false), true);
    assert.equal(canSubmitGuideApplication("DRAFT", blockers, false, false), false);
    assert.equal(canSubmitGuideApplication("DRAFT", blockers, true, true), false);
    assert.equal(canSubmitGuideApplication("PENDING", blockers, true, false), false);
    assert.equal(canSubmitGuideApplication("VERIFIED", blockers, true, false), false);
    assert.equal(canSubmitGuideApplication("SUSPENDED", blockers, true, false), false);
  });
});
