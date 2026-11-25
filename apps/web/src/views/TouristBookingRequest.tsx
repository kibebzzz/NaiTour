import { useEffect, useState, type FormEvent } from "react";
import { createTouristBooking, BookingApiError } from "../api/bookings.ts";
import { getAuthSession, type AuthSession } from "../api/session.ts";
import { fetchTouristRequests, type TouristGuideRequest } from "../api/tourist-guide-requests.ts";
import {
  formatKesAmount,
  formatNairobiDateTime,
  nairobiBookingTimeBounds,
  validateNairobiBookingTime,
} from "./bookings-ux.ts";

type Props = {
  serviceId: string;
  listedPrice: string | null;
  session: AuthSession | null | undefined;
  authReady: boolean;
  authUnavailable: boolean;
  onRetryAuth: () => void;
  onNavigate: (path: string) => void;
};

export default function TouristBookingRequest({
  serviceId,
  listedPrice,
  session,
  authReady,
  authUnavailable,
  onRetryAuth,
  onNavigate,
}: Props) {
  const [open, setOpen] = useState(false);
  const [requestedStartAt, setRequestedStartAt] = useState("");
  const [participantCount, setParticipantCount] = useState("1");
  const [sourceRequestId, setSourceRequestId] = useState("");
  const [acceptedInquiries, setAcceptedInquiries] = useState<TouristGuideRequest[]>([]);
  const [inquiriesLoading, setInquiriesLoading] = useState(false);
  const [inquiriesError, setInquiriesError] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const bounds = nairobiBookingTimeBounds();

  useEffect(() => {
    if (!open || !authReady || authUnavailable || session?.user.role !== "TOURIST") return;
    let active = true;
    setInquiriesLoading(true);
    setInquiriesError("");
    setAcceptedInquiries([]);
    setSourceRequestId("");
    setIdempotencyKey(null);
    fetchTouristRequests({ page: 1, pageSize: 50, status: "ACCEPTED" })
      .then((result) => {
        if (!active || getAuthSession()?.user.id !== session.user.id) return;
        setAcceptedInquiries(result.requests.filter((request) => request.service.id === serviceId));
      })
      .catch((cause: unknown) => {
        if (active) {
          setInquiriesError(
            cause instanceof Error
              ? cause.message
              : "Accepted inquiries could not be loaded. You can still request a booking.",
          );
        }
      })
      .finally(() => {
        if (active) setInquiriesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, authReady, authUnavailable, session?.user.id, session?.user.role, serviceId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || session.user.role !== "TOURIST" || !authReady || busy) return;
    if (getAuthSession()?.user.id !== session.user.id) {
      setError(
        "Your account changed. Review the service and start again from your current session.",
      );
      return;
    }
    const time = validateNairobiBookingTime(requestedStartAt);
    const participants = Number(participantCount);
    if (!time.valid) {
      setError(time.message);
      return;
    }
    if (!Number.isInteger(participants) || participants < 1 || participants > 10) {
      setError("Choose between 1 and 10 participants.");
      return;
    }

    const key = idempotencyKey ?? crypto.randomUUID();
    setIdempotencyKey(key);
    setError("");
    setErrorCode("");
    setBusy(true);
    try {
      const result = await createTouristBooking({
        serviceId,
        ...(sourceRequestId ? { sourceRequestId } : {}),
        idempotencyKey: key,
        requestedStartAt: time.iso,
        participantCount: participants,
      });
      if (getAuthSession()?.user.id !== session.user.id) return;
      onNavigate(`/tourist/bookings/${encodeURIComponent(result.booking.id)}`);
    } catch (cause) {
      setErrorCode(cause instanceof BookingApiError ? cause.code : "");
      setError(
        cause instanceof BookingApiError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : "We could not send the booking request. Retry when your connection is available.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mt-8 rounded-2xl border border-teal-200 bg-teal-50/70 p-5 sm:p-6"
      aria-labelledby="booking-request-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="booking-request-title" className="text-xl font-bold text-stone-900">
            Request a booking
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-700">
            This asks the guide to discuss a time. It does not reserve a guide or charge money. The
            guide must propose exact terms, and you must review them before anything can be
            confirmed.
          </p>
          <p className="mt-2 text-sm text-stone-700">
            Listed service price for reference: <strong>{formatKesAmount(listedPrice)}</strong>.
            This is not an agreed booking total.
          </p>
        </div>
        {!authUnavailable && authReady && session?.user.role === "TOURIST" && (
          <button
            className="shrink-0 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            type="button"
            aria-expanded={open}
            aria-controls="tourist-booking-form"
            onClick={() => {
              setOpen((value) => !value);
              setError("");
              setErrorCode("");
            }}
          >
            {open ? "Close booking request" : "Request booking"}
          </button>
        )}
      </div>

      {authUnavailable ? (
        <div
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
          role="alert"
        >
          <p>We could not confirm your sign-in, so booking actions are paused.</p>
          <button className="mt-2 font-semibold underline" type="button" onClick={onRetryAuth}>
            Retry session check
          </button>
        </div>
      ) : !authReady ? (
        <p className="mt-4 text-sm text-stone-700" role="status">
          Checking your sign-in before enabling booking actions…
        </p>
      ) : !session ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900"
            type="button"
            onClick={() => onNavigate("/login")}
          >
            Sign in to request a booking
          </button>
          <button
            className="rounded-xl border border-stone-300 bg-white px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50"
            type="button"
            onClick={() => onNavigate("/register")}
          >
            Create a tourist account
          </button>
        </div>
      ) : session.user.role !== "TOURIST" ? (
        <p className="mt-4 text-sm leading-6 text-stone-700">
          Formal booking requests are available from a TOURIST account. Sign out and sign in as a
          tourist to continue.
        </p>
      ) : null}

      {open && session?.user.role === "TOURIST" && authReady && !authUnavailable && (
        <form
          id="tourist-booking-form"
          className="mt-5 grid gap-4 border-t border-teal-200 pt-5 sm:grid-cols-2"
          onSubmit={(event) => void submit(event)}
        >
          <label className="text-sm font-semibold text-stone-800">
            Requested date and time (Africa/Nairobi)
            <input
              className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              type="datetime-local"
              min={bounds.min}
              max={bounds.max}
              required
              value={requestedStartAt}
              onChange={(event) => {
                setRequestedStartAt(event.target.value);
                setIdempotencyKey(null);
                setError("");
                setErrorCode("");
              }}
            />
            <span className="mt-1 block text-xs font-normal text-stone-600">
              Nairobi time (EAT, UTC+3). Choose at least one hour from now and within the next year.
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
              onChange={(event) => {
                setParticipantCount(event.target.value);
                setIdempotencyKey(null);
                setError("");
                setErrorCode("");
              }}
            />
          </label>
          <label className="text-sm font-semibold text-stone-800 sm:col-span-2">
            Link an accepted inquiry (optional)
            <select
              className="mt-2 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              value={sourceRequestId}
              disabled={inquiriesLoading}
              onChange={(event) => {
                setSourceRequestId(event.target.value);
                setIdempotencyKey(null);
                setError("");
                setErrorCode("");
              }}
            >
              <option value="">No linked inquiry</option>
              {acceptedInquiries.map((request) => (
                <option key={request.id} value={request.id}>
                  Accepted inquiry · {formatNairobiDateTime(request.createdAt)}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-stone-600">
              {inquiriesLoading
                ? "Checking accepted inquiries…"
                : inquiriesError
                  ? "Accepted inquiries are unavailable; you can continue without linking one."
                  : acceptedInquiries.length === 0
                    ? "No accepted inquiry for this service was found."
                    : "You can connect this booking request to one of your accepted inquiries for this service."}
            </span>
          </label>
          <p className="sm:col-span-2 text-sm leading-6 text-stone-700">
            The guide will reply with an exact date, duration, participant count and total in KES.
            Your request is not a confirmed booking. If the agreed total is positive, this release
            cannot take payment and the booking will remain unconfirmed.
          </p>
          {error && (
            <div
              className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
              role="alert"
            >
              <p>{error}</p>
              {errorCode === "DUPLICATE_BOOKING" && (
                <button
                  className="mt-2 font-semibold underline"
                  type="button"
                  onClick={() => onNavigate("/tourist/bookings")}
                >
                  Check My Bookings
                </button>
              )}
            </div>
          )}
          <div className="sm:col-span-2 flex flex-wrap gap-3">
            <button
              className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60"
              type="submit"
              disabled={busy || !requestedStartAt}
            >
              {busy ? "Sending booking request…" : "Send booking request"}
            </button>
            <button
              className="rounded-xl border border-stone-300 bg-white px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50"
              type="button"
              onClick={() => onNavigate("/tourist/requests")}
            >
              Send a separate inquiry
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
