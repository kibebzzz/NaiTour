import { describe, expect, it } from "vitest";
import { publicGuideIdParamSchema, publicGuideListQuerySchema } from "./public-profile-schemas.ts";

describe("public guide discovery schemas", () => {
  it("applies bounded pagination defaults and accepts public filters", () => {
    expect(publicGuideListQuerySchema.parse({})).toMatchObject({ page: 1, pageSize: 12 });
    expect(
      publicGuideListQuerySchema.parse({
        page: "2",
        pageSize: "20",
        q: "culture",
        language: "English",
        specialization: "heritage",
        serviceArea: "Karen",
      }),
    ).toMatchObject({ page: 2, pageSize: 20, q: "culture" });
  });

  it("rejects out-of-range pagination, blank filters, and unsupported query fields", () => {
    expect(publicGuideListQuerySchema.safeParse({ pageSize: "51" }).success).toBe(false);
    expect(publicGuideListQuerySchema.safeParse({ q: "  " }).success).toBe(false);
    expect(publicGuideListQuerySchema.safeParse({ email: "private@example.test" }).success).toBe(
      false,
    );
  });

  it("accepts only a UUID for public profile identifiers", () => {
    expect(publicGuideIdParamSchema.safeParse({ guideUserId: "not-an-id" }).success).toBe(false);
  });
});
