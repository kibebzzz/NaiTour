import { describe, expect, it } from "vitest";
import {
  entranceCreateSchema,
  entranceSourceCreateSchema,
  publicEntranceMapQuerySchema,
} from "./entrance-schemas.ts";

const entrance = {
  identifier: "main-gate",
  name: "Main gate",
  latitude: -1.235123,
  longitude: 36.821945,
};

describe("attraction entrance validation", () => {
  it("accepts valid coordinates and rejects out-of-range or over-precision values", () => {
    expect(entranceCreateSchema.safeParse(entrance).success).toBe(true);
    expect(entranceCreateSchema.safeParse({ ...entrance, latitude: -90 }).success).toBe(true);
    expect(entranceCreateSchema.safeParse({ ...entrance, longitude: 180 }).success).toBe(true);
    expect(entranceCreateSchema.safeParse({ ...entrance, latitude: -90.000001 }).success).toBe(
      false,
    );
    expect(entranceCreateSchema.safeParse({ ...entrance, longitude: 180.000001 }).success).toBe(
      false,
    );
    expect(entranceCreateSchema.safeParse({ ...entrance, latitude: -1.1234567 }).success).toBe(
      false,
    );
  });

  it("requires credential-free HTTPS provenance and unique supported facts", () => {
    const source = {
      sourceUrl: "https://operator.example.test/visitor-information",
      publisher: "Official operator",
      verifiedAt: "2026-11-18",
      supportedFacts: ["ENTRANCE_IDENTITY", "COORDINATES"],
    };
    expect(entranceSourceCreateSchema.safeParse(source).success).toBe(true);
    expect(
      entranceSourceCreateSchema.safeParse({ ...source, sourceUrl: "http://example.test/source" })
        .success,
    ).toBe(false);
    expect(
      entranceSourceCreateSchema.safeParse({
        ...source,
        sourceUrl: "https://person:secret@example.test/source",
      }).success,
    ).toBe(false);
    expect(
      entranceSourceCreateSchema.safeParse({
        ...source,
        supportedFacts: ["COORDINATES", "COORDINATES"],
      }).success,
    ).toBe(false);
    expect(entranceSourceCreateSchema.safeParse({ ...source, supportedFacts: [] }).success).toBe(
      false,
    );
  });

  it("requires complete, ordered map bounds and caps map page size", () => {
    expect(publicEntranceMapQuerySchema.safeParse({}).success).toBe(true);
    expect(
      publicEntranceMapQuerySchema.safeParse({ south: -2, west: 36, north: 0, east: 38 }).success,
    ).toBe(true);
    expect(publicEntranceMapQuerySchema.safeParse({ south: -2, west: 36 }).success).toBe(false);
    expect(
      publicEntranceMapQuerySchema.safeParse({ south: 2, west: 36, north: -1, east: 38 }).success,
    ).toBe(false);
    expect(publicEntranceMapQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(publicEntranceMapQuerySchema.safeParse({ unsupported: "ignored?" }).success).toBe(false);
  });
});
