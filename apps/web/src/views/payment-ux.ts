import type { Booking } from "../api/bookings.ts";
import type { TouristPayment } from "../api/payments.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const keysInMemory = new Map<string, string>();

export function isPositiveKesAmount(amount: string | null | undefined): boolean {
  if (!amount || !/^\d{1,10}\.\d{2}$/.test(amount)) return false;
  const [units, cents] = amount.split(".");
  return BigInt(units!) > 0n || cents !== "00";
}

export function hasAcceptedPositiveQuote(booking: Booking): boolean {
  return (
    booking.proposedTerms?.accepted === true &&
    isPositiveKesAmount(booking.proposedTerms.totalAmount)
  );
}

export function shouldLoadSimulatedPayment(booking: Booking): boolean {
  return (
    hasAcceptedPositiveQuote(booking) &&
    (booking.status === "AWAITING_PAYMENT" || booking.status === "CONFIRMED")
  );
}

export function shouldShowSimulatedPayment(
  booking: Booking,
  payment: TouristPayment | null = null,
): boolean {
  return (
    (booking.status === "AWAITING_PAYMENT" && hasAcceptedPositiveQuote(booking)) ||
    (booking.status === "CONFIRMED" &&
      payment?.status === "SUCCEEDED" &&
      hasAcceptedPositiveQuote(booking))
  );
}

export function canInitiateSimulatedPayment(
  booking: Booking,
  payment: TouristPayment | null,
): boolean {
  if (booking.status !== "AWAITING_PAYMENT" || !hasAcceptedPositiveQuote(booking)) return false;
  if (!payment) return true;
  if (payment.status !== "FAILED" && payment.status !== "TIMED_OUT") return false;
  return payment.currentAttemptNumber < 3;
}

export function nextPaymentAttemptNumber(payment: TouristPayment | null): number {
  return payment ? payment.currentAttemptNumber + 1 : 1;
}

type IdempotencyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserStorage(): IdempotencyStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function createIdempotencyKey(): string {
  if (typeof crypto === "undefined" || typeof crypto.randomUUID !== "function")
    throw new Error("Secure payment request keys are not available in this browser.");
  return crypto.randomUUID();
}

function idempotencySlot(bookingId: string, attemptNumber: number) {
  return `naitour.payment.idempotency.${bookingId}.${attemptNumber}`;
}

/**
 * Keep only a non-secret idempotency key in sessionStorage so an uncertain network retry
 * can replay the same attempt after a refresh. Each backend attempt number gets its own key.
 */
export function getPaymentIdempotencyKey(
  bookingId: string,
  attemptNumber: number,
  storage: IdempotencyStorage | null = browserStorage(),
) {
  const slot = idempotencySlot(bookingId, attemptNumber);
  try {
    const existing = storage?.getItem(slot);
    if (existing && uuid.test(existing)) return existing;
  } catch {
    // Fall back to this page's memory when browser storage is unavailable.
  }
  const memoryValue = keysInMemory.get(slot);
  if (memoryValue) return memoryValue;
  const value = createIdempotencyKey();
  keysInMemory.set(slot, value);
  try {
    storage?.setItem(slot, value);
  } catch {
    // The backend still enforces payment state and idempotency; this fallback lasts this page.
  }
  return value;
}

export function clearPaymentIdempotencyKey(
  bookingId: string,
  attemptNumber: number,
  storage: IdempotencyStorage | null = browserStorage(),
) {
  const slot = idempotencySlot(bookingId, attemptNumber);
  keysInMemory.delete(slot);
  try {
    storage?.removeItem(slot);
  } catch {
    // Best-effort cleanup; the key contains no authentication or payment credential.
  }
}

export const simulatedPaymentStatusLabel: Record<TouristPayment["status"], string> = {
  PENDING: "Pending — awaiting simulated result",
  SUCCEEDED: "Simulated payment verified",
  FAILED: "Simulated payment failed",
  TIMED_OUT: "Simulated payment timed out",
  REQUIRES_REVIEW: "Simulated outcome requires review",
};
