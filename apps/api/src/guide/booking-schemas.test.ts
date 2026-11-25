import { describe, expect, it } from "vitest";
import {
  bookingListQuerySchema,
  guideBookingProposalSchema,
  touristBookingAcceptSchema,
  touristBookingCreateSchema,
} from "./booking-schemas.ts";

const ids = {
  serviceId: "f77ba8b0-75a2-4b34-bd9f-3180a9d401d9",
  sourceRequestId: "9a40ae0a-25fb-41bb-9869-816c931e0423",
  idempotencyKey: "e5b3e35d-6f68-4fdd-9aa6-7c49f1a1dc94",
};

describe("booking request schemas", () => {
  it("requires explicit-offset dates, bounded participants and an idempotency key", () => {
    const request = {
      ...ids,
      requestedStartAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      participantCount: 2,
    };
    expect(touristBookingCreateSchema.safeParse(request).success).toBe(true);
    expect(touristBookingCreateSchema.safeParse({ ...request, participantCount: 11 }).success).toBe(
      false,
    );
    expect(touristBookingCreateSchema.safeParse({ ...request, unexpected: true }).success).toBe(
      false,
    );
    expect(
      touristBookingCreateSchema.safeParse({ ...request, requestedStartAt: "2026-11-25T12:00:00" })
        .success,
    ).toBe(false);
  });

  it("requires an accepted proposal version and exact KES decimal strings", () => {
    expect(touristBookingAcceptSchema.safeParse({ termsVersion: 2 }).success).toBe(true);
    expect(touristBookingAcceptSchema.safeParse({ termsVersion: 0 }).success).toBe(false);
    const proposal = {
      startAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      durationMinutes: 90,
      totalAmount: "1250.50",
      participantCount: 2,
    };
    expect(guideBookingProposalSchema.safeParse(proposal).success).toBe(true);
    expect(
      guideBookingProposalSchema.safeParse({ ...proposal, totalAmount: "1250.501" }).success,
    ).toBe(false);
    expect(
      guideBookingProposalSchema.safeParse({ ...proposal, totalAmount: "-1.00" }).success,
    ).toBe(false);
  });

  it("bounds pagination and validates booking status filters", () => {
    expect(bookingListQuerySchema.safeParse({ page: "2", pageSize: "50" }).success).toBe(true);
    expect(bookingListQuerySchema.safeParse({ pageSize: "51" }).success).toBe(false);
    expect(bookingListQuerySchema.safeParse({ status: "AWAITING_PAYMENT" }).success).toBe(true);
    expect(bookingListQuerySchema.safeParse({ status: "PAID" }).success).toBe(false);
  });
});
