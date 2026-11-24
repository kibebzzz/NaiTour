import type {
  GuideVerificationEventType,
  GuideVerificationStatus,
} from "../generated/prisma/client.ts";

export type GuideApplicationRecord = {
  userId: string;
  displayName: string;
  bio: string | null;
  phone: string | null;
  languages: string[];
  guidingSpecializations: string[];
  serviceAreas: string[];
  experienceSummary: string | null;
  verificationStatus: GuideVerificationStatus;
  verificationSubmittedAt: Date | null;
  verifiedAt: Date | null;
  verificationHistory: Array<{
    eventType: GuideVerificationEventType;
    fromStatus: GuideVerificationStatus;
    toStatus: GuideVerificationStatus;
    applicantFeedback: string | null;
    createdAt: Date;
  }>;
};

export function toPrivateGuideApplicationView(profile: GuideApplicationRecord) {
  return {
    displayName: profile.displayName,
    bio: profile.bio,
    phone: profile.phone,
    languages: profile.languages,
    guidingSpecializations: profile.guidingSpecializations,
    serviceAreas: profile.serviceAreas,
    experienceSummary: profile.experienceSummary,
    verificationStatus: profile.verificationStatus,
    submittedAt: profile.verificationSubmittedAt?.toISOString() ?? null,
    verifiedAt: profile.verifiedAt?.toISOString() ?? null,
    history: profile.verificationHistory.map((event) => ({
      eventType: event.eventType,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      feedback: event.applicantFeedback,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}

export type PublicGuideProfileRecord = Pick<
  GuideApplicationRecord,
  | "userId"
  | "displayName"
  | "bio"
  | "languages"
  | "guidingSpecializations"
  | "serviceAreas"
  | "experienceSummary"
  | "verificationStatus"
>;

export function toPublicGuideProfileView(
  profile: PublicGuideProfileRecord,
  profilePhotoUrl: string | null = null,
  businessContact?: {
    businessPhone: string | null;
    whatsappPhone: string | null;
    whatsappUrl: string | null;
  } | null,
) {
  if (profile.verificationStatus !== "VERIFIED") return null;

  return {
    id: profile.userId,
    displayName: profile.displayName,
    bio: profile.bio,
    languages: profile.languages,
    guidingSpecializations: profile.guidingSpecializations,
    serviceAreas: profile.serviceAreas,
    experienceSummary: profile.experienceSummary,
    isVerified: true,
    profilePhotoUrl,
    ...(businessContact !== undefined ? { businessContact } : {}),
  };
}
