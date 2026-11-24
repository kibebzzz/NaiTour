import { describe, expect, it } from "vitest";
import {
  guideBusinessContactPatchSchema,
  guideRequestDecisionSchema,
  touristGuideRequestCreateSchema,
  touristGuideRequestListSchema,
} from "./request-schemas.ts";

describe("tourist-guide request schemas", () => {
  it("validates request identity, bounded text and an optional calendar date", () => {
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const preferredDate = tomorrow.toISOString().slice(0, 10);
    const valid = touristGuideRequestCreateSchema.safeParse({
      serviceId: "f77ba8b0-75a2-4b34-bd9f-3180a9d401d9",
      message: "Could you share more information about this walking experience?",
      preferredDate,
    });
    expect(valid.success).toBe(true);
    expect(
      touristGuideRequestCreateSchema.safeParse({
        serviceId: "not-an-id",
        message: "   ",
        touristUserId: "attacker-controlled",
      }).success,
    ).toBe(false);
    expect(
      touristGuideRequestCreateSchema.safeParse({
        serviceId: "f77ba8b0-75a2-4b34-bd9f-3180a9d401d9",
        message: "Question",
        preferredDate: "2026-02-31",
      }).success,
    ).toBe(false);
  });

  it("bounds pagination and response length", () => {
    expect(touristGuideRequestListSchema.safeParse({ page: "1", pageSize: "50" }).success).toBe(
      true,
    );
    expect(touristGuideRequestListSchema.safeParse({ pageSize: "51" }).success).toBe(false);
    expect(
      guideRequestDecisionSchema.safeParse({ response: "Thanks, I can discuss this request." })
        .success,
    ).toBe(true);
    expect(guideRequestDecisionSchema.safeParse({ response: " " }).success).toBe(false);
    expect(guideRequestDecisionSchema.safeParse({ response: "x".repeat(1501) }).success).toBe(
      false,
    );
  });

  it("normalizes explicit international contact numbers without inferring a country", () => {
    const parsed = guideBusinessContactPatchSchema.parse({
      businessPhone: "+254 (712) 345-678",
      whatsappPhone: "+44 20 7946 0958",
      visibility: "AFTER_ACCEPTANCE",
      sharingEnabled: true,
    });
    expect(parsed.businessPhone).toBe("+254712345678");
    expect(parsed.whatsappPhone).toBe("+442079460958");
    expect(guideBusinessContactPatchSchema.safeParse({ businessPhone: "0712345678" }).success).toBe(
      false,
    );
    expect(guideBusinessContactPatchSchema.safeParse({ unexpected: true }).success).toBe(false);
    expect(guideBusinessContactPatchSchema.safeParse({}).success).toBe(false);
  });
});
