import type { BookingStatus } from "../api/bookings.ts";

const nairobiOffsetMinutes = 180;
const minimumLeadMs = 60 * 60 * 1000;
const bookingHorizonMs = 365 * 24 * 60 * 60 * 1000;

function dateTimeParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

export function nairobiDateTimeInputValue(date: Date) {
  const parts = dateTimeParts(date);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function parseNairobiDateTimeInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const localWallTime = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
  );
  const instant = new Date(localWallTime - nairobiOffsetMinutes * 60_000);
  if (nairobiDateTimeInputValue(instant) !== value) return null;
  return instant;
}

export function nairobiBookingTimeBounds(now = new Date()) {
  return {
    min: nairobiDateTimeInputValue(new Date(now.getTime() + minimumLeadMs)),
    max: nairobiDateTimeInputValue(new Date(now.getTime() + bookingHorizonMs)),
  };
}

export function validateNairobiBookingTime(value: string, now = new Date()) {
  const instant = parseNairobiDateTimeInput(value);
  if (!instant) return { valid: false as const, message: "Enter a valid Nairobi date and time." };
  if (instant.getTime() < now.getTime() + minimumLeadMs)
    return { valid: false as const, message: "Choose a time at least one hour from now." };
  if (instant.getTime() > now.getTime() + bookingHorizonMs)
    return { valid: false as const, message: "Choose a time within the next year." };
  return { valid: true as const, iso: instant.toISOString() };
}

export function formatNairobiDateTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat("en-KE", {
    timeZone: "Africa/Nairobi",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatKesAmount(value: string | null) {
  return value === null ? "Not listed" : `KES ${value}`;
}

export function bookingStatusLabel(status: BookingStatus) {
  const labels: Record<BookingStatus, string> = {
    PENDING_GUIDE: "Awaiting guide response",
    AWAITING_TOURIST_CONFIRMATION: "Guide proposed terms",
    AWAITING_PAYMENT: "Awaiting payment — not confirmed",
    CONFIRMED: "Confirmed",
    DECLINED: "Declined",
    CANCELLED: "Cancelled",
    EXPIRED: "Expired",
    BLOCKED: "Paused — eligibility changed",
  };
  return labels[status];
}

export function canTouristCancelBooking(status: BookingStatus) {
  return [
    "PENDING_GUIDE",
    "AWAITING_TOURIST_CONFIRMATION",
    "AWAITING_PAYMENT",
    "CONFIRMED",
    "BLOCKED",
  ].includes(status);
}

export function canTouristAcceptProposal(booking: {
  status: BookingStatus;
  proposedTerms: { accepted: boolean } | null;
}) {
  return booking.status === "AWAITING_TOURIST_CONFIRMATION" && !!booking.proposedTerms;
}

export function canGuideProposeBooking(status: BookingStatus) {
  return status === "PENDING_GUIDE" || status === "AWAITING_TOURIST_CONFIRMATION";
}

export function canGuideDeclineBooking(status: BookingStatus) {
  return status === "PENDING_GUIDE";
}

export function bookingQuoteDisplay(booking: {
  service: { listedPrice: string | null };
  proposedTerms: { totalAmount: string } | null;
}) {
  if (booking.proposedTerms)
    return {
      label: "Guide's proposed total",
      value: formatKesAmount(booking.proposedTerms.totalAmount),
    };
  return {
    label: "Listed service price (reference only)",
    value: formatKesAmount(booking.service.listedPrice),
  };
}
