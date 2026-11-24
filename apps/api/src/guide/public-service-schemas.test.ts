import { describe, expect, it } from "vitest";
import {
  publicGuideServiceListQuerySchema,
  publicGuideServiceIdParamSchema,
} from "./public-service-schemas.ts";

describe("public guide service query validation", () => {
  it("applies bounded defaults and accepts supported filters", () => {
    expect(publicGuideServiceListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 12,
      sort: "title",
    });
    expect(
      publicGuideServiceListQuerySchema.parse({
        page: "2",
        pageSize: "20",
        q: "  Nairobi walk ",
        language: "English",
        serviceArea: "Karen",
        attraction: "Forest",
        attractionId: "e12c999a-f1da-4d28-9e5b-0903d01fb855",
        categoryId: "a12c999a-f1da-4d28-9e5b-0903d01fb855",
        guideId: "f12c999a-f1da-4d28-9e5b-0903d01fb855",
        sort: "price-asc",
      }),
    ).toMatchObject({
      page: 2,
      pageSize: 20,
      q: "Nairobi walk",
      categoryId: "a12c999a-f1da-4d28-9e5b-0903d01fb855",
      sort: "price-asc",
    });
  });

  it("rejects oversized pages, unbounded filters, unsupported sort and unknown query fields", () => {
    expect(publicGuideServiceListQuerySchema.safeParse({ pageSize: 51 }).success).toBe(false);
    expect(publicGuideServiceListQuerySchema.safeParse({ page: 10_001 }).success).toBe(false);
    expect(publicGuideServiceListQuerySchema.safeParse({ q: "x".repeat(101) }).success).toBe(false);
    expect(publicGuideServiceListQuerySchema.safeParse({ sort: "newest" }).success).toBe(false);
    expect(publicGuideServiceListQuerySchema.safeParse({ status: "DRAFT" }).success).toBe(false);
    expect(publicGuideServiceListQuerySchema.safeParse({ guideId: "not-a-uuid" }).success).toBe(
      false,
    );
    expect(publicGuideServiceListQuerySchema.safeParse({ categoryId: "not-a-uuid" }).success).toBe(
      false,
    );
  });

  it("validates public detail identifiers", () => {
    expect(publicGuideServiceIdParamSchema.safeParse({ serviceId: "not-a-uuid" }).success).toBe(
      false,
    );
  });
});
