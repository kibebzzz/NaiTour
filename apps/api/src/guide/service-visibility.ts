import type {
  GuideServiceStatus,
  GuideVerificationStatus,
  UserRole,
} from "../generated/prisma/client.ts";

export type GuideServiceVisibilityState = {
  role: UserRole;
  accountActive: boolean;
  verificationStatus: GuideVerificationStatus;
  guideVerifiedAt: Date | null;
  serviceStatus: GuideServiceStatus;
  serviceRevision: number;
  submittedRevision: number | null;
  servicePublishedAt: Date | null;
  approvedGuideVerifiedAt: Date | null;
  linkedAttraction: null | {
    published: boolean;
    categoryActive: boolean;
  };
};

/** Public service discovery must reuse this gate when it is introduced. */
export function isGuideServiceCurrentlyPublic(state: GuideServiceVisibilityState): boolean {
  return (
    state.role === "GUIDE" &&
    state.accountActive &&
    state.verificationStatus === "VERIFIED" &&
    state.guideVerifiedAt !== null &&
    state.serviceStatus === "PUBLISHED" &&
    state.servicePublishedAt !== null &&
    state.submittedRevision === state.serviceRevision &&
    state.approvedGuideVerifiedAt !== null &&
    state.approvedGuideVerifiedAt.getTime() === state.guideVerifiedAt.getTime() &&
    (state.linkedAttraction === null ||
      (state.linkedAttraction.published && state.linkedAttraction.categoryActive))
  );
}
