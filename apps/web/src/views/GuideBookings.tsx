import { useEffect, useState, type FormEvent } from "react";
import {
  BookingApiError,
  bookingStatuses,
  declineGuideBooking,
  fetchGuideBooking,
  fetchGuideBookings,
  proposeGuideBooking,
  type Booking,
  type BookingStatus,
} from "../api/bookings.ts";
import { BookingHistory, BookingStatusPill, BookingSummary } from "./BookingShared.tsx";
import {
  bookingStatusLabel,
  canGuideDeclineBooking,
  canGuideProposeBooking,
  formatKesAmount,
  formatNairobiDateTime,
  nairobiBookingTimeBounds,
  nairobiDateTimeInputValue,
  validateNairobiBookingTime,
} from "./bookings-ux.ts";

type Props = { onNavigate: (path: string) => void; bookingId?: string };
type FilterStatus = "ALL" | BookingStatus;

function GuideBookingList({ onNavigate }: Props) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [status, setStatus] = useState<FilterStatus>("ALL");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchGuideBookings({ page, pageSize: 10, ...(status === "ALL" ? {} : { status }) })
      .then((result) => {
        if (!active) return;
        setBookings(result.bookings);
        setTotalPages(result.pagination.totalPages);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "We could not load your bookings.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, status, retry]);

  return (
    <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-teal-800">
            Guide Dashboard
          </p>
          <h1 className="mt-2 text-3xl font-bold text-stone-900">Incoming Bookings</h1>
          <p className="mt-2 max-w-2xl leading-6 text-stone-600">
            Review booking requests for your published services. A proposal advances only after the
            tourist accepts its exact version.
          </p>
        </div>
      </header>
      <label className="mt-6 block max-w-sm text-sm font-semibold text-stone-800">
        Filter by status
        <select
          className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as FilterStatus);
            setPage(1);
          }}
        >
          <option value="ALL">All bookings</option>
          {bookingStatuses.map((item) => (
            <option key={item} value={item}>
              {bookingStatusLabel(item)}
            </option>
          ))}
        </select>
      </label>
      <section className="mt-7" aria-live="polite" aria-busy={loading}>
        {loading ? (
          <p className="rounded-2xl bg-white p-6 text-stone-600" role="status">
            Loading incoming bookings…
          </p>
        ) : error ? (
          <section className="rounded-2xl border border-rose-200 bg-rose-50 p-6" role="alert">
            <h2 className="font-bold text-rose-950">Bookings unavailable</h2>
            <p className="mt-2 text-sm text-rose-900">{error}</p>
            <button
              className="mt-4 rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white"
              type="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              Retry
            </button>
          </section>
        ) : bookings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white/70 px-6 py-12 text-center">
            <h2 className="text-xl font-bold text-stone-900">No bookings match this view</h2>
            <p className="mt-2 text-sm text-stone-600">
              New formal booking requests for your services will appear here. They are separate from
              incoming inquiries.
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-4">
              {bookings.map((booking) => (
                <article
                  className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6"
                  key={booking.id}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-stone-900">{booking.service.title}</h2>
                      <p className="mt-1 text-sm text-stone-600">
                        Tourist: {booking.tourist?.displayName ?? "Tourist"}
                      </p>
                    </div>
                    <BookingStatusPill status={booking.status} />
                  </div>
                  <p className="mt-4 text-sm text-stone-700">
                    {booking.proposedTerms ? "Current proposal" : "Requested"}:{" "}
                    {formatNairobiDateTime(
                      booking.proposedTerms?.startAt ?? booking.requestedStartAt,
                    )}{" "}
                    EAT ·{" "}
                    {booking.proposedTerms?.participantCount ?? booking.requestedParticipantCount}{" "}
                    participant(s)
                  </p>
                  <p className="mt-1 text-sm text-stone-600">
                    {booking.proposedTerms
                      ? `Your proposed total: KES ${booking.proposedTerms.totalAmount}`
                      : `Listed service price (reference only): ${booking.service.listedPrice === null ? "Not listed" : `KES ${booking.service.listedPrice}`}`}
                  </p>
                  <button
                    className="mt-4 rounded-lg border border-teal-800 px-4 py-2 font-semibold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    type="button"
                    onClick={() => onNavigate(`/guide/bookings/${encodeURIComponent(booking.id)}`)}
                  >
                    Review booking
                  </button>
                </article>
              ))}
            </div>
            {totalPages > 1 && (
              <nav
                className="mt-8 flex items-center justify-center gap-4"
                aria-label="Incoming booking pages"
              >
                <button
                  className="rounded-xl border border-stone-300 px-4 py-2 font-semibold disabled:opacity-50"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <span aria-live="polite" className="text-sm text-stone-600">
                  Page {page} of {totalPages}
                </span>
                <button
                  className="rounded-xl border border-stone-300 px-4 py-2 font-semibold disabled:opacity-50"
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </section>
    </main>
  );
}

function GuideBookingDetail({ bookingId, onNavigate }: Props & { bookingId: string }) {
  const [booking, setBooking] = useState<Booking | null>(null);
  const [startAt, setStartAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [participantCount, setParticipantCount] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const bounds = nairobiBookingTimeBounds();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchGuideBooking(bookingId)
      .then((result) => {
        if (!active) return;
        setBooking(result);
        setStartAt(
          nairobiDateTimeInputValue(
            new Date(result.proposedTerms?.startAt ?? result.requestedStartAt),
          ),
        );
        setDurationMinutes(
          result.proposedTerms ? String(result.proposedTerms.durationMinutes) : "",
        );
        setParticipantCount(
          String(result.proposedTerms?.participantCount ?? result.requestedParticipantCount),
        );
        setTotalAmount(result.proposedTerms?.totalAmount ?? "");
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "We could not load this booking.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookingId, retry]);

  async function submitProposal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!booking || !canGuideProposeBooking(booking.status) || busy) return;
    const time = validateNairobiBookingTime(startAt);
    const duration = Number(durationMinutes);
    const participants = Number(participantCount);
    if (!time.valid) {
      setError(time.message);
      return;
    }
    if (!Number.isInteger(duration) || duration < 15 || duration > 1440) {
      setError("Duration must be a whole number from 15 to 1,440 minutes.");
      return;
    }
    if (!Number.isInteger(participants) || participants < 1 || participants > 10) {
      setError("Choose between 1 and 10 participants.");
      return;
    }
    if (!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(totalAmount)) {
      setError(
        "Enter a non-negative KES total with at most two decimal places. Use 0 or 0.00 only for a free booking.",
      );
      return;
    }
    const [whole, fraction = ""] = totalAmount.split(".");
    const exactAmount = `${whole}.${(fraction + "00").slice(0, 2)}`;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await proposeGuideBooking(booking.id, {
        startAt: time.iso,
        durationMinutes: duration,
        participantCount: participants,
        totalAmount: exactAmount,
      });
      setBooking(updated);
      setNotice(
        `Proposal version ${updated.proposedTerms?.termsVersion ?? ""} sent. The tourist must review and accept those exact terms.`,
      );
      setStartAt(nairobiDateTimeInputValue(new Date(updated.proposedTerms?.startAt ?? time.iso)));
      setDurationMinutes(String(updated.proposedTerms?.durationMinutes ?? duration));
      setParticipantCount(String(updated.proposedTerms?.participantCount ?? participants));
      setTotalAmount(updated.proposedTerms?.totalAmount ?? exactAmount);
    } catch (cause) {
      setError(
        cause instanceof BookingApiError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : "We could not send this proposal.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    if (!booking || !canGuideDeclineBooking(booking.status) || busy) return;
    if (
      !window.confirm("Decline this booking request? The decision will be recorded in its history.")
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setBooking(await declineGuideBooking(booking.id));
      setNotice("Booking request declined.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not decline this booking.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <button
        className="mb-5 text-sm font-semibold text-teal-900 underline underline-offset-4"
        type="button"
        onClick={() => onNavigate("/guide/bookings")}
      >
        Back to Incoming Bookings
      </button>
      {loading ? (
        <p className="rounded-2xl bg-white p-6 text-stone-600" role="status">
          Loading booking…
        </p>
      ) : error && !booking ? (
        <section className="rounded-2xl border border-rose-200 bg-rose-50 p-6" role="alert">
          <h1 className="text-2xl font-bold text-rose-950">Booking unavailable</h1>
          <p className="mt-2 text-rose-900">{error}</p>
          <button
            className="mt-4 rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white"
            type="button"
            onClick={() => setRetry((value) => value + 1)}
          >
            Retry
          </button>
        </section>
      ) : booking ? (
        <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-teal-800">
                Incoming booking
              </p>
              <h1 className="mt-2 text-3xl font-bold text-stone-900">{booking.service.title}</h1>
              <p className="mt-2 text-sm text-stone-600">
                Tourist: {booking.tourist?.displayName ?? "Tourist"}
              </p>
            </div>
            <BookingStatusPill status={booking.status} />
          </div>
          <BookingSummary booking={booking} viewer="GUIDE" />
          <section
            className="mt-5 rounded-xl border border-stone-200 bg-white p-4"
            aria-label="Service price context"
          >
            <p className="text-sm text-stone-700">
              Published service price (reference only):{" "}
              <strong>{formatKesAmount(booking.service.listedPrice)}</strong>
            </p>
            <p className="mt-1 text-sm leading-6 text-stone-600">
              Your booking total must be entered separately for the whole booking. It is never
              calculated from the listed service price. Enter KES 0.00 only when you intend to
              propose a free booking.
            </p>
          </section>
          {booking.status === "AWAITING_PAYMENT" && (
            <p
              className="mt-4 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm leading-6 text-orange-950"
              role="status"
            >
              The tourist accepted the positive total. This booking is not paid or confirmed;
              payment is not available in this release.
            </p>
          )}
          {booking.status === "BLOCKED" && booking.notice && (
            <p
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-950"
              role="status"
            >
              {booking.notice}
            </p>
          )}
          {notice && (
            <p className="mt-4 rounded-xl bg-teal-50 p-4 text-sm text-teal-950" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="mt-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-950" role="alert">
              {error}
            </p>
          )}

          {canGuideProposeBooking(booking.status) && (
            <form
              className="mt-7 border-t border-stone-200 pt-6"
              onSubmit={(event) => void submitProposal(event)}
            >
              <h2 className="text-xl font-bold text-stone-900">
                {booking.status === "PENDING_GUIDE"
                  ? "Propose booking terms"
                  : "Revise your proposal"}
              </h2>
              {booking.proposedTerms && (
                <p className="mt-1 text-sm text-stone-600">
                  Submitting a revision creates a new terms version; the tourist must accept it
                  again.
                </p>
              )}
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-semibold text-stone-800">
                  Proposed date and time (Africa/Nairobi)
                  <input
                    className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    type="datetime-local"
                    min={bounds.min}
                    max={bounds.max}
                    required
                    value={startAt}
                    onChange={(event) => setStartAt(event.target.value)}
                  />
                  <span className="mt-1 block text-xs font-normal text-stone-600">
                    Nairobi time (EAT, UTC+3), at least one hour from now and within a year.
                  </span>
                </label>
                <label className="text-sm font-semibold text-stone-800">
                  Duration (minutes)
                  <input
                    className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    type="number"
                    min={15}
                    max={1440}
                    step={1}
                    required
                    value={durationMinutes}
                    onChange={(event) => setDurationMinutes(event.target.value)}
                  />
                </label>
                <label className="text-sm font-semibold text-stone-800">
                  Total for this booking (KES)
                  <input
                    className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={13}
                    required
                    value={totalAmount}
                    onChange={(event) => setTotalAmount(event.target.value)}
                  />
                  <span className="mt-1 block text-xs font-normal text-stone-600">
                    Enter an exact decimal amount. KES 0.00 explicitly means a free booking; a blank
                    service price does not.
                  </span>
                </label>
                <label className="text-sm font-semibold text-stone-800">
                  Participants
                  <input
                    className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    type="number"
                    min={1}
                    max={10}
                    step={1}
                    required
                    value={participantCount}
                    onChange={(event) => setParticipantCount(event.target.value)}
                  />
                </label>
              </div>
              <p className="mt-4 text-sm leading-6 text-stone-700">
                Your proposal is not final until the tourist accepts this exact version. A positive
                total will move to AWAITING_PAYMENT and remain unconfirmed because payments are not
                available in this release.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
                  type="submit"
                  disabled={busy}
                >
                  {busy
                    ? "Sending…"
                    : booking.proposedTerms
                      ? `Send revised proposal · v${booking.proposedTerms.termsVersion + 1}`
                      : "Send proposal"}
                </button>
                {canGuideDeclineBooking(booking.status) && (
                  <button
                    className="rounded-xl border border-rose-300 px-5 py-3 font-semibold text-rose-900 hover:bg-rose-50 disabled:opacity-60"
                    type="button"
                    disabled={busy}
                    onClick={() => void decline()}
                  >
                    Decline booking request
                  </button>
                )}
              </div>
            </form>
          )}
          <BookingHistory events={booking.events} />
        </article>
      ) : null}
    </main>
  );
}

export default function GuideBookingsPage(props: Props) {
  return props.bookingId ? (
    <GuideBookingDetail {...props} bookingId={props.bookingId} />
  ) : (
    <GuideBookingList {...props} />
  );
}
