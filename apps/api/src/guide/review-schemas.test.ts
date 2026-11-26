import { describe, expect, it } from "vitest";
import {
  guideApplicationApproveSchema,
  guideApplicationRejectSchema,
  guideReviewDocumentParamSchema,
  guideReviewListQuerySchema,
} from "./review-schemas.ts";

describe("guide administrator review schemas", () => {
  it("bounds application queues and rejects unknown filters", () => {
    expect(
      guideReviewListQuerySchema.parse({ page: "2", pageSize: "50", status: "PENDING" }),
    ).toEqual({
      page: 2,
      pageSize: 50,
      status: "PENDING",
    });
    expect(guideReviewListQuerySchema.safeParse({ pageSize: 1000 }).success).toBe(false);
    expect(guideReviewListQuerySchema.safeParse({ status: "UNKNOWN" }).success).toBe(false);
    expect(guideReviewListQuerySchema.safeParse({ unexpected: "ignored?" }).success).toBe(false);
  });

  it("requires exact guide and evidence IDs for scoped review actions", () => {
    expect(
      guideReviewDocumentParamSchema.safeParse({ guideUserId: "bad", documentId: "bad" }).success,
    ).toBe(false);
    expect(
      guideReviewDocumentParamSchema.safeParse({
        guideUserId: "45ff756d-cd53-4459-a0a7-93e75c5aa529",
        documentId: "7d3674b5-89c8-4ea2-82dd-3fe672a7eb61",
      }).success,
    ).toBe(true);
  });

  it("requires private decision notes and applicant feedback on rejection", () => {
    expect(
      guideApplicationApproveSchema.safeParse({ privateNote: "Identity evidence reviewed." })
        .success,
    ).toBe(true);
    expect(
      guideApplicationApproveSchema.safeParse({ privateNote: "ok", actorUserId: "forged" }).success,
    ).toBe(false);
    expect(
      guideApplicationApproveSchema.safeParse({
        privateNote: "Application reviewed.",
        applicantFeedback: "Approval does not accept applicant feedback.",
      }).success,
    ).toBe(false);
    expect(
      guideApplicationRejectSchema.safeParse({ privateNote: "Internal review note." }).success,
    ).toBe(false);
    expect(
      guideApplicationRejectSchema.safeParse({
        privateNote: "Internal review note.",
        applicantFeedback: "Please provide a clearer identity document.",
      }).success,
    ).toBe(true);
  });
});
