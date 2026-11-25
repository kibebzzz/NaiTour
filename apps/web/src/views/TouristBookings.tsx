import { useEffect, useState } from "react";
import {
  acceptTouristBookingProposal,
  BookingApiError,
  bookingStatuses,
  cancelTouristBooking,
  fetchTouristBooking,
  fetchTouristBookings,
  type Booking,
  type BookingStatus,
} from "../api/bookings.ts";
import {
  fetchTouristBookingPayment,
  initiateTouristPayment,
  PaymentApiError,
  type TouristPayment,
} from "../api/payments.ts";
import { BookingHistory, BookingStatusPill, BookingSummary } from "./BookingShared.tsx";
import {
  bookingStatusLabel,
  canTouristAcceptProposal,
  canTouristCancelBooking,
  formatNairobiDateTime,
} from "./bookings-ux.ts";
import {
  canInitiateSimulatedPayment,
  clearPaymentIdempotencyKey,
  getPaymentIdempotencyKey,
  shouldLoadSimulatedPayment,
  nextPaymentAttemptNumber,
  shouldShowSimulatedPayment,
  simulatedPaymentStatusLabel,
} from "./payment-ux.ts";

type Props = { onNavigate: (path: string) => void; bookingId?: string };
type FilterStatus = "ALL" | BookingStatus;

function StatusSelect({
  value,
  onChange,
}: {
  value: FilterStatus;
  onChange: (value: FilterStatus) => void;
}) {
  return (
    <label className="block text-sm font-semibold text-stone-800">
      Filter by status
      <select
        className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 sm:w-72"
        value={value}
        onChange={(event) => onChange(event.target.value as FilterStatus)}
      >
        <option value="ALL">All bookings</option>
        {bookingStatuses.map((status) => (
          <option key={status} value={status}>
            {bookingStatusLabel(status)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TouristBookingList({ onNavigate }: Props) {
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
    fetchTouristBookings({ page, pageSize: 10, ...(status === "ALL" ? {} : { status }) })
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
            Tourist workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold text-stone-900">My Bookings</h1>
          <p className="mt-2 max-w-2xl leading-6 text-stone-600">
            Formal booking requests and guide proposals. An inquiry accepted by a guide remains
            separate from a booking.
          </p>
        </div>
        <button
          className="rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          type="button"
          onClick={() => onNavigate("/services")}
        >
          Explore guide services
        </button>
      </header>

      <div className="mt-6 max-w-sm">
        <StatusSelect
          value={status}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />
      </div>

      <section className="mt-7" aria-live="polite" aria-busy={loading}>
        {loading ? (
          <p className="rounded-2xl bg-white p-6 text-stone-600" role="status">
            Loading your bookings…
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
              Your booking history will appear here. You can browse published guide services at any
              time.
            </p>
            <button
              className="mt-5 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white"
              type="button"
              onClick={() => onNavigate("/services")}
            >
              Browse services
            </button>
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
                        Guide: {booking.guide?.displayName ?? "Guide"}
                      </p>
                    </div>
                    <BookingStatusPill status={booking.status} />
                  </div>
                  <p className="mt-4 text-sm text-stone-700">
                    {booking.proposedTerms ? "Proposed" : "Requested"} time:{" "}
                    {formatNairobiDateTime(
                      booking.proposedTerms?.startAt ?? booking.requestedStartAt,
                    )}{" "}
                    EAT ·{" "}
                    {booking.proposedTerms?.participantCount ?? booking.requestedParticipantCount}{" "}
                    {booking.proposedTerms?.participantCount === 1 ||
                    (!booking.proposedTerms && booking.requestedParticipantCount === 1)
                      ? "participant"
                      : "participants"}
                  </p>
                  {booking.proposedTerms ? (
                    <p className="mt-1 text-sm font-semibold text-stone-800">
                      Guide's proposed total: KES {booking.proposedTerms.totalAmount}
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-stone-600">
                      Listed price (reference only):{" "}
                      {booking.service.listedPrice === null
                        ? "Not listed"
                        : `KES ${booking.service.listedPrice}`}
                    </p>
                  )}
                  <button
                    className="mt-4 rounded-lg border border-teal-800 px-4 py-2 font-semibold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    type="button"
                    onClick={() =>
                      onNavigate(`/tourist/bookings/${encodeURIComponent(booking.id)}`)
                    }
                  >
                    View booking
                  </button>
                </article>
              ))}
            </div>
            {totalPages > 1 && (
              <nav
                className="mt-8 flex items-center justify-center gap-4"
                aria-label="My booking pages"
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

function TouristBookingDetail({ bookingId, onNavigate }: Props & { bookingId: string }) {
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const [payment, setPayment] = useState<TouristPayment | null>(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [paymentRetry, setPaymentRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setPayment(null);
    setPaymentError("");
    fetchTouristBooking(bookingId)
      .then((result) => {
        if (active) setBooking(result);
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

  useEffect(() => {
    if (!booking || !shouldLoadSimulatedPayment(booking)) {
      setPayment(null);
      setPaymentError("");
      setPaymentLoading(false);
      return;
    }
    let active = true;
    setPaymentLoading(true);
    setPaymentError("");
    fetchTouristBookingPayment(booking.id)
      .then(async (result) => {
        if (!active) return;
        setPayment(result);
        if (result.status === "SUCCEEDED") {
          try {
            const currentBooking = await fetchTouristBooking(booking.id);
            if (active) setBooking(currentBooking);
          } catch {
            if (active)
              setPaymentError(
                "The simulated result is verified, but booking status could not be refreshed. Please retry.",
              );
          }
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof PaymentApiError && cause.status === 404) {
          setPayment(null);
          return;
        }
        setPaymentError(
          cause instanceof Error ? cause.message : "Payment status is temporarily unavailable.",
        );
      })
      .finally(() => {
        if (active) setPaymentLoading(false);
      });
    return () => {
      active = false;
    };
  }, [booking?.id, booking?.status, booking?.proposedTerms?.termsVersion, paymentRetry]);

  async function acceptProposal() {
    if (!booking || !canTouristAcceptProposal(booking) || !booking.proposedTerms || busy) return;
    const isFree = booking.proposedTerms.totalAmount === "0.00";
    const message = isFree
      ? `Accept terms version ${booking.proposedTerms.termsVersion}? If the current eligibility and schedule checks pass, this free booking may become confirmed.`
      : `Accept terms version ${booking.proposedTerms.termsVersion}? This records your acceptance, but the booking will remain AWAITING_PAYMENT, not confirmed. You can then start the simulated payment from this booking page.`;
    if (!window.confirm(message)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setBooking(
        await acceptTouristBookingProposal(booking.id, booking.proposedTerms.termsVersion),
      );
    } catch (cause) {
      setError(
        cause instanceof BookingApiError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : "We could not accept these terms.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (
      !booking ||
      !canTouristCancelBooking(booking.status) ||
      busy ||
      paymentBusy ||
      paymentLoading
    )
      return;
    if (!window.confirm("Cancel this booking request? Its history will be retained.")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setBooking(await cancelTouristBooking(booking.id));
      setNotice("Booking cancelled. Its history has been retained.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not cancel this booking.");
    } finally {
      setBusy(false);
    }
  }

  async function initiatePayment() {
    if (
      !booking ||
      paymentLoading ||
      paymentBusy ||
      paymentError ||
      !canInitiateSimulatedPayment(booking, payment)
    )
      return;
    const attemptNumber = nextPaymentAttemptNumber(payment);
    let idempotencyKey: string;
    try {
      idempotencyKey = getPaymentIdempotencyKey(booking.id, attemptNumber);
    } catch (cause) {
      setPaymentError(
        cause instanceof Error ? cause.message : "Secure retry protection is unavailable.",
      );
      return;
    }
    setPaymentBusy(true);
    setPaymentError("");
    setNotice("");
    try {
      const result = await initiateTouristPayment(booking.id, idempotencyKey);
      clearPaymentIdempotencyKey(booking.id, attemptNumber);
      setPayment(result.payment);
      setNotice(
        result.payment.status === "PENDING"
          ? "A simulated payment attempt was started. This is not payment success; refresh its status after the demo outcome is queued."
          : "NaiTour returned the current simulated payment status.",
      );
    } catch (cause) {
      if (cause instanceof PaymentApiError && cause.status >= 400 && cause.status < 500)
        clearPaymentIdempotencyKey(booking.id, attemptNumber);
      setPaymentError(
        cause instanceof Error ? cause.message : "We could not start the simulated payment.",
      );
    } finally {
      setPaymentBusy(false);
    }
  }

  async function refreshPaymentStatus() {
    if (paymentLoading || paymentBusy) return;
    setPaymentLoading(true);
    setPaymentRetry((value) => value + 1);
    setNotice("");
  }

  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <button
        className="mb-5 text-sm font-semibold text-teal-900 underline underline-offset-4"
        type="button"
        onClick={() => onNavigate("/tourist/bookings")}
      >
        Back to My Bookings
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
                My booking
              </p>
              <h1 className="mt-2 text-3xl font-bold text-stone-900">{booking.service.title}</h1>
              <button
                className="mt-2 text-sm font-semibold text-teal-900 underline"
                type="button"
                onClick={() => onNavigate(`/services/${encodeURIComponent(booking.service.id)}`)}
              >
                View published service
              </button>
            </div>
            <BookingStatusPill status={booking.status} />
          </div>
          <BookingSummary booking={booking} viewer="TOURIST" />
          {booking.proposedTerms && (
            <section
              className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"
              aria-labelledby="terms-review-title"
            >
              <h2 id="terms-review-title" className="font-bold text-amber-950">
                Guide proposal · version {booking.proposedTerms.termsVersion}
              </h2>
              <p className="mt-2 text-sm leading-6 text-amber-950">
                Review the exact date, duration, participants and total above. A revised proposal
                has a new version and must be accepted separately.
              </p>
              {booking.proposedTerms.expiresAt && (
                <p className="mt-2 text-sm text-amber-950">
                  Respond by {formatNairobiDateTime(booking.proposedTerms.expiresAt)} EAT.
                </p>
              )}
            </section>
          )}
          {booking.status === "AWAITING_TOURIST_CONFIRMATION" &&
            booking.proposedTerms &&
            !booking.proposedTerms.accepted && (
              <section className="mt-5 rounded-xl border border-teal-200 bg-teal-50 p-4">
                <h2 className="font-bold text-teal-950">Accept these terms explicitly</h2>
                <p className="mt-1 text-sm leading-6 text-teal-950">
                  {booking.proposedTerms.totalAmount === "0.00"
                    ? "The total is KES 0.00. If checks pass, acceptance can confirm this free booking."
                    : `The total is KES ${booking.proposedTerms.totalAmount}. Acceptance moves it to AWAITING_PAYMENT, not confirmed. You can then start a clearly labelled simulated payment from this booking page.`}
                </p>
                <button
                  className="mt-3 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
                  type="button"
                  disabled={busy}
                  onClick={() => void acceptProposal()}
                >
                  {busy
                    ? "Submitting…"
                    : `Accept terms version ${booking.proposedTerms.termsVersion}`}
                </button>
              </section>
            )}
          {shouldShowSimulatedPayment(booking, payment) && booking.proposedTerms && (
            <section
              className="mt-5 rounded-2xl border border-[var(--nt-border)] bg-[var(--nt-surface)] p-5 shadow-sm sm:p-6"
              aria-labelledby="simulated-payment-title"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--nt-accent-text)]">
                    SIMULATED PAYMENT · academic demonstration
                  </p>
                  <h2
                    id="simulated-payment-title"
                    className="mt-2 text-xl font-bold text-[var(--nt-text)]"
                  >
                    Payment summary
                  </h2>
                </div>
                {payment && (
                  <span className="rounded-full border border-[var(--nt-accent-border)] bg-[var(--nt-accent-soft)] px-3 py-1 text-sm font-semibold text-[var(--nt-accent-text)]">
                    {simulatedPaymentStatusLabel[payment.status]}
                  </span>
                )}
              </div>
              <p className="mt-4 text-2xl font-bold text-[var(--nt-text)]">
                KES {booking.proposedTerms.totalAmount}
              </p>
              <p className="mt-1 text-sm leading-6 text-[var(--nt-text-secondary)]">
                This local mock is simulated only. It does not contact M-Pesa, request payment
                details, or move the booking to confirmed by itself.
              </p>
              {paymentLoading && (
                <p
                  className="mt-4 rounded-xl bg-[var(--nt-surface-muted)] p-3 text-sm text-[var(--nt-text-secondary)]"
                  role="status"
                >
                  Checking the backend payment status…
                </p>
              )}
              {paymentError && (
                <div
                  className="mt-4 rounded-xl border border-[var(--nt-danger-border)] bg-[var(--nt-danger-surface)] p-3 text-sm text-[var(--nt-danger-text)]"
                  role="alert"
                >
                  <p>{paymentError}</p>
                  <button
                    className="mt-2 font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
                    type="button"
                    disabled={paymentLoading || paymentBusy}
                    onClick={() => void refreshPaymentStatus()}
                  >
                    Retry payment status
                  </button>
                </div>
              )}
              {payment?.status === "PENDING" && (
                <p
                  className="mt-4 rounded-xl border border-[var(--nt-warning-border)] bg-[var(--nt-warning-surface)] p-3 text-sm leading-6 text-[var(--nt-warning-text)]"
                  role="status"
                >
                  Attempt {payment.currentAttemptNumber} of 3 is pending. Starting an attempt is not
                  evidence of payment success.
                </p>
              )}
              {payment?.status === "SUCCEEDED" && (
                <p
                  className="mt-4 rounded-xl border border-[var(--nt-accent-border)] bg-[var(--nt-accent-soft)] p-3 text-sm leading-6 text-[var(--nt-accent-text)]"
                  role="status"
                >
                  The trusted local demo outcome is verified. The booking status shown above is
                  refreshed from NaiTour; this is not a genuine M-Pesa transaction.
                </p>
              )}
              {payment?.status === "FAILED" && (
                <p
                  className="mt-4 rounded-xl border border-[var(--nt-warning-border)] bg-[var(--nt-warning-surface)] p-3 text-sm leading-6 text-[var(--nt-warning-text)]"
                  role="status"
                >
                  The simulated attempt failed. The booking remains unconfirmed.
                  {payment.currentAttemptNumber < 3
                    ? " You may start another attempt."
                    : " The three-attempt limit has been reached."}
                </p>
              )}
              {payment?.status === "TIMED_OUT" && (
                <p
                  className="mt-4 rounded-xl border border-[var(--nt-warning-border)] bg-[var(--nt-warning-surface)] p-3 text-sm leading-6 text-[var(--nt-warning-text)]"
                  role="status"
                >
                  The simulated attempt timed out. The booking remains unconfirmed.
                  {payment.currentAttemptNumber < 3
                    ? " You may start another attempt."
                    : " The three-attempt limit has been reached."}
                </p>
              )}
              {payment?.status === "REQUIRES_REVIEW" && (
                <p
                  className="mt-4 rounded-xl border border-[var(--nt-warning-border)] bg-[var(--nt-warning-surface)] p-3 text-sm leading-6 text-[var(--nt-warning-text)]"
                  role="status"
                >
                  NaiTour has retained this simulated outcome for review. Do not start another
                  attempt; the booking is not confirmed.
                </p>
              )}
              <p className="mt-3 text-xs text-[var(--nt-text-muted)]">
                {payment ? `Attempt ${payment.currentAttemptNumber} of 3 · ` : ""}KES amount is the
                accepted booking total.
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                {canInitiateSimulatedPayment(booking, payment) && !paymentError && (
                  <button
                    className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                    type="button"
                    disabled={busy || paymentBusy || paymentLoading}
                    onClick={() => void initiatePayment()}
                  >
                    {paymentBusy
                      ? "Starting simulated payment…"
                      : payment
                        ? "Retry Simulated Payment"
                        : "Initiate Simulated Payment"}
                  </button>
                )}
                <button
                  className="rounded-xl border border-[var(--nt-border)] px-5 py-3 font-semibold text-[var(--nt-text)] hover:bg-[var(--nt-surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                  type="button"
                  disabled={busy || paymentBusy || paymentLoading}
                  onClick={() => void refreshPaymentStatus()}
                >
                  Refresh Payment Status
                </button>
              </div>
            </section>
          )}
          {booking.status === "BLOCKED" && booking.notice && (
            <p
              className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-950"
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
          {canTouristCancelBooking(booking.status) && (
            <button
              className="mt-5 rounded-xl border border-rose-300 px-4 py-2.5 font-semibold text-rose-900 hover:bg-rose-50 disabled:opacity-60"
              type="button"
              disabled={busy || paymentBusy || paymentLoading}
              onClick={() => void cancel()}
            >
              {busy ? "Updating…" : "Cancel booking request"}
            </button>
          )}
          <BookingHistory events={booking.events} />
        </article>
      ) : null}
    </main>
  );
}

export default function TouristBookingsPage(props: Props) {
  return props.bookingId ? (
    <TouristBookingDetail {...props} bookingId={props.bookingId} />
  ) : (
    <TouristBookingList {...props} />
  );
}
