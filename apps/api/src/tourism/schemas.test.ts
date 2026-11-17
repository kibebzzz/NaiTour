import { describe, expect, it } from "vitest";
import {
  adminActivityListSchema,
  adminAttractionListSchema,
  activityCreateSchema,
  attractionCreateSchema,
  publicActivityListSchema,
  publicAttractionListSchema,
} from "./schemas.ts";

const attraction = {
  slug: "karura-forest",
  name: "Karura Forest",
  description: "A nature trail in Nairobi.",
  categoryId: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  status: "DRAFT" as const,
};

const activity = {
  slug: "city-walk",
  name: "City Walk",
  description: "A guided walk around Nairobi.",
  categoryId: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  status: "DRAFT" as const,
};

describe("tourism validation schemas", () => {
  it("accepts prices with up to two decimal places and rejects excess precision", () => {
    expect(attractionCreateSchema.safeParse({ ...attraction, entryFee: 123.45 }).success).toBe(
      true,
    );
    expect(attractionCreateSchema.safeParse({ ...attraction, entryFee: 123.456 }).success).toBe(
      false,
    );
    expect(activityCreateSchema.safeParse({ ...activity, price: 123.45 }).success).toBe(true);
    expect(activityCreateSchema.safeParse({ ...activity, price: 123.456 }).success).toBe(false);
  });

  it("rejects filters unsupported by each endpoint", () => {
    expect(publicAttractionListSchema.safeParse({ minDuration: 30 }).success).toBe(false);
    expect(adminAttractionListSchema.safeParse({ minDuration: 30 }).success).toBe(false);
    expect(publicActivityListSchema.safeParse({ minDuration: 30 }).success).toBe(true);
    expect(adminActivityListSchema.safeParse({ minDuration: 30 }).success).toBe(true);
  });

  it("bounds page numbers and page sizes", () => {
    expect(publicAttractionListSchema.safeParse({ page: 1_001 }).success).toBe(false);
    expect(publicActivityListSchema.safeParse({ pageSize: 51 }).success).toBe(false);
  });

  it("accepts nullable activity venue and meeting-point fields", () => {
    expect(
      activityCreateSchema.safeParse({
        ...activity,
        attractionId: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
        locationName: null,
        meetingPoint: null,
      }).success,
    ).toBe(true);
    expect(
      activityCreateSchema.safeParse({
        ...activity,
        attractionId: "not-a-uuid",
      }).success,
    ).toBe(false);
    expect(
      activityCreateSchema.safeParse({
        ...activity,
        meetingPoint: "x".repeat(301),
      }).success,
    ).toBe(false);
  });
});
