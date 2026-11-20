import { describe, expect, it } from "vitest";
import {
  guideApplicationSubmissionSchema,
  guideApplicationUpdateSchema,
} from "./application-schemas.ts";
import {
  toPrivateGuideApplicationView,
  toPublicGuideProfileView,
  type GuideApplicationRecord,
} from "./application-serializers.ts";

const completeApplication = {
  displayName: "Nairobi Local Guide",
  bio: "I lead thoughtful walking experiences through Nairobi's history, culture, and nature.",
  languages: ["English", "Kiswahili"],
  guidingSpecializations: ["Culture", "Urban nature"],
  serviceAreas: ["Nairobi CBD", "Karen"],
  experienceSummary: "I have several years of experience guiding community walking tours.",
};

describe("guide application validation", () => {
  it("accepts complete application data and partial application edits", () => {
    expect(guideApplicationSubmissionSchema.safeParse(completeApplication).success).toBe(true);
    expect(guideApplicationUpdateSchema.safeParse({ languages: ["English"] }).success).toBe(true);
  });

  it("requires all review fields before submission", () => {
    const result = guideApplicationSubmissionSchema.safeParse({
      ...completeApplication,
      serviceAreas: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects duplicate list entries and all caller-supplied status changes", () => {
    expect(
      guideApplicationUpdateSchema.safeParse({ languages: ["English", " english "] }).success,
    ).toBe(false);
    expect(guideApplicationUpdateSchema.safeParse({ verificationStatus: "VERIFIED" }).success).toBe(
      false,
    );
  });

  it("bounds list sizes and rejects unknown fields", () => {
    expect(
      guideApplicationUpdateSchema.safeParse({ languages: Array(13).fill("Language") }).success,
    ).toBe(false);
    expect(guideApplicationUpdateSchema.safeParse({ email: "private@example.test" }).success).toBe(
      false,
    );
  });
});

describe("guide profile serializers", () => {
  const profile: GuideApplicationRecord = {
    userId: "guide-user-id",
    displayName: "Nairobi Local Guide",
    bio: "A profile biography.",
    phone: "+254700000000",
    languages: ["English"],
    guidingSpecializations: ["Culture"],
    serviceAreas: ["Nairobi"],
    experienceSummary: "Several years of local guiding experience.",
    verificationStatus: "VERIFIED",
    verificationSubmittedAt: new Date("2026-11-19T08:00:00.000Z"),
    verifiedAt: new Date("2026-11-19T09:00:00.000Z"),
    verificationHistory: [
      {
        eventType: "APPLICATION_APPROVED",
        fromStatus: "PENDING",
        toStatus: "VERIFIED",
        applicantFeedback: null,
        createdAt: new Date("2026-11-19T09:00:00.000Z"),
      },
    ],
  };

  it("keeps public profile output separate from account contact and review data", () => {
    const view = toPublicGuideProfileView(profile);
    expect(view).toMatchObject({
      id: profile.userId,
      displayName: profile.displayName,
      isVerified: true,
      profilePhotoUrl: null,
    });
    expect(view).not.toHaveProperty("phone");
    expect(view).not.toHaveProperty("userId");
    expect(view).not.toHaveProperty("verificationStatus");
    expect(view).not.toHaveProperty("verificationHistory");
    expect(view).not.toHaveProperty("privateReviewNote");
    expect(view).not.toHaveProperty("storageKey");
    expect(view).not.toHaveProperty("email");
  });

  it("allows only an explicitly supplied approved-photo URL into the public profile view", () => {
    expect(
      toPublicGuideProfileView(profile, "/api/v1/guides/guide-id/profile-photo"),
    ).toMatchObject({
      profilePhotoUrl: "/api/v1/guides/guide-id/profile-photo",
    });
  });

  it("does not serialize an unverified guide as a public profile", () => {
    expect(toPublicGuideProfileView({ ...profile, verificationStatus: "DRAFT" })).toBeNull();
    expect(toPublicGuideProfileView({ ...profile, verificationStatus: "SUSPENDED" })).toBeNull();
  });

  it("limits the private application view to the guide's own profile data and applicant feedback", () => {
    const view = toPrivateGuideApplicationView(profile);
    expect(view.phone).toBe(profile.phone);
    expect(view).not.toHaveProperty("userId");
    expect(view.history[0]).not.toHaveProperty("actorUserId");
    expect(view.history[0]).not.toHaveProperty("privateNote");
  });
});
