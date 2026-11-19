import { describe, expect, it, vi } from "vitest";
import {
  generalAttractionLocationCreateSchema,
  generalAttractionLocationUpdateSchema,
  generalLocationImportManifestSchema,
} from "./general-location-schemas.ts";

const location = {
  latitude: -1.24732,
  longitude: 36.81725,
  accuracyMeters: 250,
  sourceUrl: "https://example.org/attraction-location",
  publisher: "Reliable geographic source",
  sourceCheckedAt: "2026-11-18",
  supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
};

describe("general attraction location validation", () => {
  it("accepts bounded coordinates with explicit source provenance", () => {
    expect(generalAttractionLocationCreateSchema.safeParse(location).success).toBe(true);
    expect(
      generalAttractionLocationCreateSchema.safeParse({ ...location, latitude: -90 }).success,
    ).toBe(true);
    expect(
      generalAttractionLocationCreateSchema.safeParse({ ...location, longitude: 180 }).success,
    ).toBe(true);
  });

  it("rejects invalid bounds, precision, HTTP URLs, missing evidence and unbounded accuracy", () => {
    for (const invalid of [
      { ...location, latitude: 90.000001 },
      { ...location, longitude: -180.000001 },
      { ...location, latitude: -1.1234567 },
      { ...location, sourceUrl: "http://example.org/point" },
      { ...location, sourceUrl: "https://user:pass@example.org/point" },
      { ...location, supportedFacts: ["ATTRACTION_IDENTITY"] },
      { ...location, accuracyMeters: 100_001 },
    ]) {
      expect(generalAttractionLocationCreateSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("requires fresh provenance when coordinates are corrected", () => {
    expect(
      generalAttractionLocationUpdateSchema.safeParse({ latitude: -1.25, longitude: 36.8 }).success,
    ).toBe(false);
    expect(
      generalAttractionLocationUpdateSchema.safeParse({ publisher: "Updated publisher" }).success,
    ).toBe(true);
    expect(
      generalAttractionLocationUpdateSchema.safeParse({
        latitude: -1.25,
        longitude: 36.8,
        sourceUrl: location.sourceUrl,
        publisher: location.publisher,
        sourceCheckedAt: location.sourceCheckedAt,
        supportedFacts: location.supportedFacts,
      }).success,
    ).toBe(true);
  });

  it("rejects duplicate attraction slugs in import batches and validates each record", () => {
    const record = { attractionSlug: "karura-forest", ...location };
    expect(generalLocationImportManifestSchema.safeParse([record]).success).toBe(true);
    expect(generalLocationImportManifestSchema.safeParse([record, record]).success).toBe(false);
  });

  it("uses the Africa/Nairobi calendar date for source-check future validation", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-18T22:57:12.000Z"));

    const record = { attractionSlug: "karura-forest", ...location };
    try {
      expect(
        generalLocationImportManifestSchema.safeParse([
          { ...record, sourceCheckedAt: "2026-11-19" },
        ]).success,
      ).toBe(true);
      expect(
        generalLocationImportManifestSchema.safeParse([
          { ...record, sourceCheckedAt: "2026-11-20" },
        ]).success,
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
