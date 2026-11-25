import { describe, expect, it } from "vitest";
import {
  paymentBookingIdSchema,
  paymentEmptyBodySchema,
  paymentIdempotencySchema,
  paymentIdSchema,
} from "./payment-schemas.ts";

const uuid = "7b40b2e5-97ba-4f54-b037-fdd707982102";

describe("payment request schemas", () => {
  it("requires UUID identifiers and rejects unknown initiation fields", () => {
    expect(paymentBookingIdSchema.safeParse({ bookingId: uuid }).success).toBe(true);
    expect(paymentBookingIdSchema.safeParse({ bookingId: "booking-1" }).success).toBe(false);
    expect(paymentIdSchema.safeParse({ paymentId: uuid }).success).toBe(true);
    expect(paymentIdempotencySchema.safeParse({ idempotencyKey: uuid }).success).toBe(true);
    expect(
      paymentIdempotencySchema.safeParse({ idempotencyKey: uuid, status: "SUCCEEDED" }).success,
    ).toBe(false);
  });

  it("accepts only an empty status-action body", () => {
    expect(paymentEmptyBodySchema.safeParse({}).success).toBe(true);
    expect(paymentEmptyBodySchema.safeParse({ paid: true }).success).toBe(false);
  });
});
