import { describe, expect, it } from "vitest";
import { parseTourismContentManifest, tourismContentManifest } from "./tourism-content.ts";

describe("tourism content manifest", () => {
  it("has a valid category for every sourced attraction and activity", () => {
    const parsed = parseTourismContentManifest(tourismContentManifest);
    const categories = new Set(parsed.categories.map((category) => category.slug));

    expect(parsed.categories).toHaveLength(7);
    expect(parsed.attractions).toHaveLength(10);
    expect(parsed.activities).toHaveLength(9);
    expect(parsed.attractions.every((record) => categories.has(record.categorySlug))).toBe(true);
    expect(parsed.activities.every((record) => categories.has(record.categorySlug))).toBe(true);
    expect(parsed.categories.map((category) => category.slug)).toContain("outdoor-activities");
  });

  it("rejects duplicate slugs and unknown categories before any database work", () => {
    const invalid = structuredClone(tourismContentManifest);
    invalid.activities[1]!.slug = invalid.activities[0]!.slug;
    invalid.attractions[0]!.categorySlug = "missing-category";

    expect(() => parseTourismContentManifest(invalid)).toThrow();
  });

  it("requires HTTPS provenance, publishers, verification dates and supported facts", () => {
    const invalid = structuredClone(tourismContentManifest);
    invalid.attractions[0]!.sources[0]!.url = "http://example.test/source";
    invalid.activities[0]!.sources[0]!.verifiedAt = "2026-02-30";
    invalid.activities[1]!.sources[0]!.supportedFacts = [];

    expect(() => parseTourismContentManifest(invalid)).toThrow();
  });

  it("uses the specific official Kenya Wildlife Service visitor page for Safari Walk", () => {
    const safariWalk = tourismContentManifest.attractions.find(
      (record) => record.slug === "nairobi-safari-walk",
    );
    expect(safariWalk?.sources[0]?.url).toBe("https://kws.go.ke/park/nairobi-safari-walk/");
  });

  it("rejects unverified fields that the curated manifest does not supply", () => {
    const invalid = structuredClone(tourismContentManifest) as unknown as Record<string, unknown>;
    const attractions = invalid.attractions as Record<string, unknown>[];
    attractions[0]!.entryFee = 250;
    attractions[0]!.imageReferences = ["https://example.test/image.jpg"];

    expect(() => parseTourismContentManifest(invalid)).toThrow();
  });
});
