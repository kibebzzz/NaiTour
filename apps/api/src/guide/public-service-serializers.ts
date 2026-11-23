import { toPublicGuideProfileView } from "./application-serializers.ts";

export type PublicGuideServiceRow = {
  id: string;
  title: string;
  description: string;
  serviceArea: string | null;
  durationMinutes: number | null;
  price: string | null;
  currency: string;
  languages: string[];
  availabilityDescription: string | null;
  attractionId: string | null;
  attractionSlug: string | null;
  attractionName: string | null;
  guideUserId: string;
  guideDisplayName: string;
  guideBio: string | null;
  guideLanguages: string[];
  guidingSpecializations: string[];
  serviceAreas: string[];
  experienceSummary: string | null;
  profilePhotoUrl: string | null;
};

export function toPublicGuideServiceView(row: PublicGuideServiceRow) {
  const guide = toPublicGuideProfileView(
    {
      userId: row.guideUserId,
      displayName: row.guideDisplayName,
      bio: row.guideBio,
      languages: row.guideLanguages,
      guidingSpecializations: row.guidingSpecializations,
      serviceAreas: row.serviceAreas,
      experienceSummary: row.experienceSummary,
      verificationStatus: "VERIFIED",
    },
    row.profilePhotoUrl,
  );
  if (!guide) return null;

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    serviceArea: row.serviceArea,
    durationMinutes: row.durationMinutes,
    price: row.price,
    currency: row.currency,
    languages: row.languages,
    availabilityDescription: row.availabilityDescription,
    attraction:
      row.attractionId && row.attractionSlug && row.attractionName
        ? { id: row.attractionId, slug: row.attractionSlug, name: row.attractionName }
        : null,
    guide,
  };
}
