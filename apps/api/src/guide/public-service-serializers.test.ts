import { describe, expect, it } from "vitest";
import {
  toPublicGuideServiceView,
  type PublicGuideServiceRow,
} from "./public-service-serializers.ts";

const serviceRow: PublicGuideServiceRow = {
  id: "e12c999a-f1da-4d28-9e5b-0903d01fb855",
  title: "Nairobi heritage walk",
  description: "A guided walk through Nairobi's history and architecture.",
  serviceArea: "Nairobi CBD",
  durationMinutes: 180,
  price: "2500.00",
  currency: "KES",
  languages: ["English", "Kiswahili"],
  availabilityDescription: "Ask the guide about suitable dates.",
  attractionId: "f12c999a-f1da-4d28-9e5b-0903d01fb855",
  attractionSlug: "nairobi-national-museum",
  attractionName: "Nairobi National Museum",
  guideUserId: "a12c999a-f1da-4d28-9e5b-0903d01fb855",
  guideDisplayName: "Nairobi Guide",
  guideBio: "A public guide biography.",
  guideLanguages: ["English", "Kiswahili"],
  guidingSpecializations: ["Heritage"],
  serviceAreas: ["Nairobi CBD"],
  experienceSummary: "Local guiding experience.",
  profilePhotoUrl: "/api/v1/guides/a12c999a-f1da-4d28-9e5b-0903d01fb855/profile-photo",
};

describe("public guide service serialization", () => {
  it("returns an explicit public allowlist and a safe guide profile", () => {
    const result = toPublicGuideServiceView(serviceRow)!;
    expect(result).toMatchObject({
      id: serviceRow.id,
      title: serviceRow.title,
      price: "2500.00",
      currency: "KES",
      attraction: { slug: "nairobi-national-museum" },
      guide: { id: serviceRow.guideUserId, isVerified: true },
    });
    expect(Object.keys(result).sort()).toEqual(
      [
        "id",
        "title",
        "description",
        "serviceArea",
        "durationMinutes",
        "price",
        "currency",
        "languages",
        "availabilityDescription",
        "attraction",
        "guide",
      ].sort(),
    );
    expect(Object.keys(result.guide).sort()).toEqual(
      [
        "id",
        "displayName",
        "bio",
        "languages",
        "guidingSpecializations",
        "serviceAreas",
        "experienceSummary",
        "isVerified",
        "profilePhotoUrl",
      ].sort(),
    );
    expect(JSON.stringify(result)).not.toMatch(
      /"(?:privateReviewNote|applicantFeedback|storageKey|phone|email|history)"\s*:/i,
    );
  });

  it("keeps an absent venue null and preserves an explicitly zero KES price", () => {
    const result = toPublicGuideServiceView({
      ...serviceRow,
      attractionId: null,
      attractionSlug: null,
      attractionName: null,
      price: "0.00",
    });
    expect(result?.attraction).toBeNull();
    expect(result?.price).toBe("0.00");
  });
});
