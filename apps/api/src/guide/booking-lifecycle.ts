import { Prisma } from "../generated/prisma/client.ts";

export type AcceptedTermsOutcome = {
  status: "CONFIRMED" | "AWAITING_PAYMENT";
  eventType: "TOURIST_ACCEPTED_FREE" | "TOURIST_ACCEPTED_PAID";
};

/** Use decimal arithmetic at the boundary; never coerce KES amounts to JS numbers. */
export function acceptedTermsOutcome(amount: string): AcceptedTermsOutcome {
  const decimal = new Prisma.Decimal(amount);
  if (decimal.isNegative()) throw new Error("Booking total cannot be negative.");
  return decimal.isZero()
    ? { status: "CONFIRMED", eventType: "TOURIST_ACCEPTED_FREE" }
    : { status: "AWAITING_PAYMENT", eventType: "TOURIST_ACCEPTED_PAID" };
}
