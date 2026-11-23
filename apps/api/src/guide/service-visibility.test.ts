import { describe, expect, it } from "vitest";
import {
  isGuideServiceCurrentlyPublic,
  type GuideServiceVisibilityState,
} from "./service-visibility.ts";

const verifiedAt = new Date("2026-11-20T10:00:00.000Z");
const eligible: GuideServiceVisibilityState = {
  role: "GUIDE",
  accountActive: true,
  verificationStatus: "VERIFIED",
  guideVerifiedAt: verifiedAt,
  serviceStatus: "PUBLISHED",
  serviceRevision: 4,
  submittedRevision: 4,
  servicePublishedAt: new Date("2026-11-21T10:00:00.000Z"),
  approvedGuideVerifiedAt: verifiedAt,
  linkedAttraction: null,
};

describe("future guide-service public eligibility gate", () => {
  it("allows only a currently verified guide and the exact reviewed service revision", () => {
    expect(isGuideServiceCurrentlyPublic(eligible)).toBe(true);
    expect(isGuideServiceCurrentlyPublic({ ...eligible, accountActive: false })).toBe(false);
    expect(isGuideServiceCurrentlyPublic({ ...eligible, role: "TOURIST" })).toBe(false);
    expect(isGuideServiceCurrentlyPublic({ ...eligible, verificationStatus: "SUSPENDED" })).toBe(
      false,
    );
    expect(isGuideServiceCurrentlyPublic({ ...eligible, guideVerifiedAt: null })).toBe(false);
    expect(isGuideServiceCurrentlyPublic({ ...eligible, guideVerifiedAt: new Date() })).toBe(false);
    expect(isGuideServiceCurrentlyPublic({ ...eligible, submittedRevision: 3 })).toBe(false);
  });

  it("requires an associated attraction and its category to remain publicly eligible", () => {
    expect(
      isGuideServiceCurrentlyPublic({
        ...eligible,
        linkedAttraction: { published: true, categoryActive: true },
      }),
    ).toBe(true);
    expect(
      isGuideServiceCurrentlyPublic({
        ...eligible,
        linkedAttraction: { published: false, categoryActive: true },
      }),
    ).toBe(false);
    expect(
      isGuideServiceCurrentlyPublic({
        ...eligible,
        linkedAttraction: { published: true, categoryActive: false },
      }),
    ).toBe(false);
  });
});
