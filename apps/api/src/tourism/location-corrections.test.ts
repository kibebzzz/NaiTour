import { describe, expect, it } from "vitest";
import {
  assertTestDatabaseName,
  nairobiActivityVenueLinks,
  nairobiAttractionLocationCorrections,
  normalizeLocationSearchTerm,
} from "./location-corrections.ts";

describe("tourism location correction manifest", () => {
  it("covers every imported attraction and venue-based activity once", () => {
    expect(nairobiAttractionLocationCorrections).toHaveLength(10);
    expect(new Set(nairobiAttractionLocationCorrections.map(({ slug }) => slug)).size).toBe(10);
    expect(nairobiActivityVenueLinks).toHaveLength(9);
    expect(new Set(nairobiActivityVenueLinks.map(({ activitySlug }) => activitySlug)).size).toBe(9);

    const attractionSlugs = new Set(nairobiAttractionLocationCorrections.map(({ slug }) => slug));
    expect(
      nairobiActivityVenueLinks.every(({ attractionSlug }) => attractionSlugs.has(attractionSlug)),
    ).toBe(true);
  });

  it("normalizes straight, curly, modifier and omitted apostrophes consistently", () => {
    const curlyApostrophe = String.fromCharCode(0x2019);
    const leftCurlyApostrophe = String.fromCharCode(0x2018);
    const modifierApostrophe = String.fromCharCode(0x02bc);
    const fullwidthApostrophe = String.fromCharCode(0xff07);
    expect(normalizeLocationSearchTerm("Lang'ata")).toBe("langata");
    expect(normalizeLocationSearchTerm(`Lang${curlyApostrophe}ata`)).toBe("langata");
    expect(normalizeLocationSearchTerm(`Lang${leftCurlyApostrophe}ata`)).toBe("langata");
    expect(normalizeLocationSearchTerm(`Lang${modifierApostrophe}ata`)).toBe("langata");
    expect(normalizeLocationSearchTerm(`Lang${fullwidthApostrophe}ata`)).toBe("langata");
    expect(normalizeLocationSearchTerm("Langata")).toBe("langata");
    expect(normalizeLocationSearchTerm("  LANGATA  ")).toBe("langata");
  });

  it("refuses to run its correction workflow for any database other than naitour_test", () => {
    expect(() => assertTestDatabaseName("naitour_test")).not.toThrow();
    expect(() => assertTestDatabaseName("naitour_dev")).toThrow(
      "Tourism location corrections are restricted to naitour_test.",
    );
  });
});
