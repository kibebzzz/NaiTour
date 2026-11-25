import { describe, expect, it } from "vitest";
import { acceptedTermsOutcome } from "./booking-lifecycle.ts";

describe("booking terms lifecycle", () => {
  it("confirms only an explicitly zero KES total and leaves any positive total awaiting payment", () => {
    expect(acceptedTermsOutcome("0.00")).toEqual({
      status: "CONFIRMED",
      eventType: "TOURIST_ACCEPTED_FREE",
    });
    expect(acceptedTermsOutcome("0.01")).toEqual({
      status: "AWAITING_PAYMENT",
      eventType: "TOURIST_ACCEPTED_PAID",
    });
    expect(acceptedTermsOutcome("9999999999.99").status).toBe("AWAITING_PAYMENT");
    expect(() => acceptedTermsOutcome("-0.01")).toThrow("Booking total cannot be negative.");
  });
});
