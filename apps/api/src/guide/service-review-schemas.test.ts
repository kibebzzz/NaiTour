import { describe, expect, it } from "vitest";
import {
  guideServiceApproveSchema,
  guideServiceRejectSchema,
  guideServiceReviewQueueQuerySchema,
  guideServiceReopenSchema,
  guideServiceSuspendSchema,
} from "./service-review-schemas.ts";

describe("guide service review schemas", () => {
  it("defaults to a bounded pending queue and rejects unsupported query fields", () => {
    expect(guideServiceReviewQueueQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      status: "PENDING",
    });
    expect(guideServiceReviewQueueQuerySchema.safeParse({ pageSize: 51 }).success).toBe(false);
    expect(guideServiceReviewQueueQuerySchema.safeParse({ status: "DRAFT" }).success).toBe(false);
    expect(guideServiceReviewQueueQuerySchema.safeParse({ guideUserId: "other" }).success).toBe(
      false,
    );
    expect(guideServiceReviewQueueQuerySchema.safeParse({ q: "  " }).success).toBe(false);
    expect(guideServiceReviewQueueQuerySchema.safeParse({ q: "x".repeat(121) }).success).toBe(
      false,
    );
  });

  it("requires separate private notes and applicant-facing rejection feedback", () => {
    expect(
      guideServiceApproveSchema.safeParse({ privateNote: "Reviewed carefully." }).success,
    ).toBe(true);
    expect(guideServiceApproveSchema.safeParse({ privateNote: "ok" }).success).toBe(false);
    expect(guideServiceRejectSchema.safeParse({ privateNote: "Internal reason." }).success).toBe(
      false,
    );
    expect(
      guideServiceRejectSchema.safeParse({
        privateNote: "Internal reason.",
        applicantFeedback: "Please clarify the service area.",
        status: "PUBLISHED",
      }).success,
    ).toBe(false);
    expect(
      guideServiceRejectSchema.safeParse({
        privateNote: "Internal reason.",
        applicantFeedback: "Please clarify the service area.",
      }).success,
    ).toBe(true);
  });

  it("validates optional feedback for suspension and reopening", () => {
    expect(guideServiceSuspendSchema.safeParse({ privateNote: "Policy review." }).success).toBe(
      true,
    );
    expect(
      guideServiceReopenSchema.safeParse({
        privateNote: "Ready for a fresh review.",
        applicantFeedback: "Please confirm the meeting details.",
      }).success,
    ).toBe(true);
    expect(guideServiceSuspendSchema.safeParse({ privateNote: "x" }).success).toBe(false);
  });
});
