import { describe, expect, it } from "vitest";
import { withEffectiveActivityLocation } from "./activity-location.ts";

const publishedVenue = {
  id: "venue-id",
  slug: "karura-forest",
  name: "Karura Forest",
  locationName: "Northern Nairobi",
  address: "Limuru Road and Kiambu Road",
  visitorAccessInformation: "Several public entrances are available.",
  status: "PUBLISHED",
  category: { isActive: true },
};

describe("effective activity location", () => {
  it("inherits location and visitor access from a published linked attraction", () => {
    const activity = withEffectiveActivityLocation({
      id: "activity-id",
      locationName: null,
      meetingPoint: null,
      attraction: publishedVenue,
    });

    expect(activity).toMatchObject({
      locationName: "Northern Nairobi",
      address: "Limuru Road and Kiambu Road",
      visitorAccessInformation: "Several public entrances are available.",
      venue: { id: "venue-id", slug: "karura-forest", name: "Karura Forest" },
    });
    expect(activity).not.toHaveProperty("attraction");
  });

  it("does not expose unpublished or inactive-category venue details", () => {
    const unpublished = withEffectiveActivityLocation({
      id: "activity-id",
      locationName: null,
      meetingPoint: null,
      attraction: { ...publishedVenue, status: "DRAFT" },
    });
    const inactiveCategory = withEffectiveActivityLocation({
      id: "activity-id",
      locationName: null,
      meetingPoint: null,
      attraction: { ...publishedVenue, category: { isActive: false } },
    });

    for (const activity of [unpublished, inactiveCategory]) {
      expect(activity.locationName).toBeNull();
      expect(activity.address).toBeNull();
      expect(activity.visitorAccessInformation).toBeNull();
      expect(activity.venue).toBeNull();
    }
  });

  it("preserves an independent location override for a standalone activity", () => {
    const activity = withEffectiveActivityLocation({
      id: "activity-id",
      locationName: "Lang'ata, Nairobi",
      meetingPoint: "Nyumbi Road",
      attraction: null,
    });

    expect(activity.locationName).toBe("Lang'ata, Nairobi");
    expect(activity.meetingPoint).toBe("Nyumbi Road");
    expect(activity.venue).toBeNull();
  });
});
