import type { Booking, BookingEvent } from "../api/bookings.ts";
import { bookingStatusLabel, formatKesAmount, formatNairobiDateTime } from "./bookings-ux.ts";

export function BookingStatusPill({ status }: { status: Booking["status"] }) {
  const style =
    status === "CONFIRMED"
      ? "bg-teal-100 text-teal-950"
      : status === "PENDING_GUIDE" || status === "AWAITING_TOURIST_CONFIRMATION"
        ? "bg-amber-100 text-amber-950"
        : status === "AWAITING_PAYMENT"
          ? "bg-orange-100 text-orange-950"
          : status === "BLOCKED"
            ? "bg-rose-100 text-rose-950"
            : "bg-stone-100 text-stone-800";
  return (
    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${style}`}>
      {bookingStatusLabel(status)}
    </span>
  );
}

export function BookingHistory({ events }: { events: BookingEvent[] }) {
  return (
    <section
      className="mt-7 border-t border-stone-200 pt-6"
      aria-labelledby="booking-history-title"
    >
      <h2 id="booking-history-title" className="text-lg font-bold text-stone-900">
        Booking history
      </h2>
      {events.length === 0 ? (
        <p className="mt-3 text-sm text-stone-600">No booking events are available.</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {events.map((event, index) => (
            <li
              className="rounded-xl border border-stone-200 bg-stone-50 p-4"
              key={`${event.createdAt}-${index}`}
            >
              <p className="font-semibold text-stone-900">{eventLabel(event)}</p>
              <p className="mt-1 text-sm text-stone-700">
                {event.fromStatus
                  ? `${bookingStatusLabel(event.fromStatus)} → ${bookingStatusLabel(event.toStatus)}`
                  : bookingStatusLabel(event.toStatus)}
                {event.termsVersion > 0 ? ` · Terms version ${event.termsVersion}` : ""}
              </p>
              <time className="mt-2 block text-xs text-stone-500" dateTime={event.createdAt}>
                {formatNairobiDateTime(event.createdAt)} EAT
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function eventLabel(event: BookingEvent) {
  const labels: Record<BookingEvent["type"], string> = {
    CREATED: "Booking request sent",
    GUIDE_PROPOSED: "Guide proposed terms",
    GUIDE_DECLINED: "Guide declined",
    TOURIST_ACCEPTED_FREE: "Tourist accepted free terms",
    TOURIST_ACCEPTED_PAID: "Tourist accepted paid terms",
    TOURIST_CANCELLED: "Tourist cancelled",
    ELIGIBILITY_LOST: "Booking paused after eligibility changed",
    EXPIRED: "Booking expired",
  };
  return `${labels[event.type]} · ${event.actor.toLowerCase()}`;
}

export function BookingSummary({
  booking,
  viewer,
}: {
  booking: Booking;
  viewer: "TOURIST" | "GUIDE";
}) {
  const date = booking.proposedTerms?.startAt ?? booking.requestedStartAt;
  const participants = booking.proposedTerms?.participantCount ?? booking.requestedParticipantCount;
  return (
    <dl className="mt-4 grid gap-3 rounded-xl bg-stone-50 p-4 sm:grid-cols-2">
      <div>
        <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">
          {viewer === "TOURIST" ? "Guide" : "Tourist"}
        </dt>
        <dd className="mt-1 font-semibold text-stone-900">
          {viewer === "TOURIST" ? booking.guide?.displayName : booking.tourist?.displayName}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">
          {booking.proposedTerms ? "Guide-proposed time" : "Requested time"}
        </dt>
        <dd className="mt-1 font-semibold text-stone-900">
          {formatNairobiDateTime(date)}{" "}
          <span className="text-xs font-normal">EAT (Africa/Nairobi)</span>
        </dd>
      </div>
      <div>
        <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">Participants</dt>
        <dd className="mt-1 font-semibold text-stone-900">{participants}</dd>
      </div>
      {booking.proposedTerms ? (
        <div>
          <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">
            Guide's proposed total
          </dt>
          <dd className="mt-1 font-semibold text-stone-900">
            {formatKesAmount(booking.proposedTerms.totalAmount)} for the whole booking
          </dd>
        </div>
      ) : (
        <div>
          <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">
            Listed service price
          </dt>
          <dd className="mt-1 font-semibold text-stone-900">
            {formatKesAmount(booking.service.listedPrice)}{" "}
            <span className="text-xs font-normal">(reference only)</span>
          </dd>
        </div>
      )}
      {booking.proposedTerms && (
        <>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">Duration</dt>
            <dd className="mt-1 font-semibold text-stone-900">
              {booking.proposedTerms.durationMinutes} minutes
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">
              Terms version
            </dt>
            <dd className="mt-1 font-semibold text-stone-900">
              {booking.proposedTerms.termsVersion}
            </dd>
          </div>
        </>
      )}
    </dl>
  );
}
