import { useEffect, useState } from "react";
import {
  cancelTouristRequest,
  fetchTouristRequest,
  fetchTouristRequests,
  type TouristGuideRequest,
  type TouristGuideRequestStatus,
} from "../api/tourist-guide-requests.ts";
import { canCancelTouristRequest, touristRequestExplorePaths } from "./request-ux.ts";

type Props = { onNavigate: (path: string) => void; requestId?: string };
const statuses: TouristGuideRequestStatus[] = ["PENDING", "ACCEPTED", "DECLINED", "CANCELLED"];

function statusLabel(status: TouristGuideRequestStatus) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

function StatusPill({ status }: { status: TouristGuideRequestStatus }) {
  const color =
    status === "ACCEPTED"
      ? "bg-teal-100 text-teal-900"
      : status === "PENDING"
        ? "bg-amber-100 text-amber-900"
        : "bg-stone-100 text-stone-700";
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${color}`}>
      {statusLabel(status)}
    </span>
  );
}

function RequestTimeline({ request }: { request: TouristGuideRequest }) {
  const responses = request.events.filter((event) => event.response);
  if (!responses.length && !request.cancellationMessage) return null;
  return (
    <section
      className="mt-7 border-t border-stone-200 pt-6"
      aria-labelledby="request-updates-title"
    >
      <h2 id="request-updates-title" className="text-lg font-bold">
        Updates
      </h2>
      <ol className="mt-3 space-y-3">
        {responses.map((event, index) => (
          <li className="rounded-xl bg-stone-50 p-4" key={`${event.createdAt}-${index}`}>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">
              {event.type === "CLARIFICATION_ADDED"
                ? "Guide clarification"
                : event.type === "ACCEPTED"
                  ? "Guide response"
                  : event.type === "DECLINED"
                    ? "Guide response"
                    : "Request update"}
            </p>
            <p className="mt-1 whitespace-pre-line leading-6 text-stone-800">{event.response}</p>
            <time className="mt-2 block text-xs text-stone-500" dateTime={event.createdAt}>
              {new Date(event.createdAt).toLocaleString()}
            </time>
          </li>
        ))}
      </ol>
      {request.cancellationMessage && (
        <p
          className="mt-3 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950"
          role="status"
        >
          {request.cancellationMessage}
        </p>
      )}
    </section>
  );
}

function RequestContact({ contact }: { contact: TouristGuideRequest["businessContact"] }) {
  if (!contact) return null;
  return (
    <section
      className="mt-7 rounded-2xl border border-teal-200 bg-teal-50 p-5"
      aria-labelledby="guide-contact-title"
    >
      <h2 id="guide-contact-title" className="font-bold text-teal-950">
        Guide business contact
      </h2>
      <p className="mt-1 text-sm leading-6 text-teal-900">
        Shared by the guide for this accepted request. Acceptance is a response, not a reservation.
      </p>
      <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold">
        {contact.businessPhone && (
          <a className="text-teal-950 underline" href={`tel:${contact.businessPhone}`}>
            {contact.businessPhone}
          </a>
        )}
        {contact.whatsappUrl && (
          <a
            className="text-teal-950 underline"
            href={contact.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Message on WhatsApp
          </a>
        )}
      </div>
    </section>
  );
}

function TouristRequestDetail({ requestId, onNavigate }: Props & { requestId: string }) {
  const [request, setRequest] = useState<TouristGuideRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchTouristRequest(requestId)
      .then((value) => {
        if (active) setRequest(value);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "We could not load this request.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestId, retry]);

  async function cancel() {
    if (!request || !canCancelTouristRequest(request.status)) return;
    if (!window.confirm("Cancel this guide request? This cannot be undone.")) return;
    setBusy(true);
    setError("");
    try {
      setRequest(await cancelTouristRequest(request.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not cancel this request.");
    } finally {
      setBusy(false);
    }
  }

  const explorePaths = request ? touristRequestExplorePaths(request) : null;

  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <button
        className="mb-5 text-sm font-semibold text-teal-900 underline"
        onClick={() => onNavigate("/tourist/requests")}
        type="button"
      >
        Back to My Requests
      </button>
      {loading ? (
        <p className="rounded-2xl bg-white p-6 text-stone-600" role="status">
          Loading your request…
        </p>
      ) : error && !request ? (
        <section className="rounded-3xl bg-white p-7 shadow-sm" role="alert">
          <h1 className="text-2xl font-bold">Request unavailable</h1>
          <p className="mt-2 text-stone-600">{error}</p>
          <button
            className="mt-5 rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white"
            onClick={() => setRetry((value) => value + 1)}
            type="button"
          >
            Retry
          </button>
        </section>
      ) : (
        request && (
          <article className="rounded-3xl bg-white p-6 shadow-sm sm:p-9">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-teal-800">
                  My guide request
                </p>
                <h1 className="mt-2 text-3xl font-bold">{request.service.title}</h1>
              </div>
              <StatusPill status={request.status} />
            </div>
            <dl className="mt-6 grid gap-4 rounded-2xl bg-stone-50 p-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-bold uppercase text-stone-500">Guide</dt>
                <dd className="mt-1 font-semibold">
                  {request.guide.displayName}
                  {request.guide.isVerified ? " · Verified guide" : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase text-stone-500">Preferred date</dt>
                <dd className="mt-1 font-semibold">{request.preferredDate ?? "Not specified"}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase text-stone-500">Service area</dt>
                <dd className="mt-1 font-semibold">
                  {request.service.serviceArea ?? "Not specified"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase text-stone-500">Request sent</dt>
                <dd className="mt-1 font-semibold">
                  <time dateTime={request.createdAt}>
                    {new Date(request.createdAt).toLocaleDateString()}
                  </time>
                </dd>
              </div>
            </dl>
            <section className="mt-7">
              <h2 className="font-bold">Your message</h2>
              <p className="mt-2 whitespace-pre-line leading-7 text-stone-700">{request.message}</p>
            </section>
            {request.status === "ACCEPTED" && (
              <p className="mt-5 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                The guide has accepted your request. This is not a reservation or confirmed booking;
                agree any details directly before making plans.
              </p>
            )}
            <section
              className="mt-6 rounded-2xl border border-teal-200 bg-teal-50 p-5"
              aria-labelledby="request-explore-title"
            >
              <h2 id="request-explore-title" className="font-bold text-teal-950">
                Continue exploring
              </h2>
              <p className="mt-1 text-sm leading-6 text-teal-900">
                Visit the current public service and guide pages. An earlier inquiry response does
                not guarantee that either listing is still available.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {explorePaths?.servicePath ? (
                  <a
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    href={explorePaths.servicePath}
                    onClick={(event) =>
                      navigateRequestLink(event, explorePaths.servicePath!, onNavigate)
                    }
                  >
                    View Service
                  </a>
                ) : (
                  <p className="rounded-xl border border-teal-200 px-4 py-2.5 text-sm text-teal-900">
                    Service link unavailable
                  </p>
                )}
                {explorePaths?.guidePath ? (
                  <a
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-teal-800 px-4 py-2.5 font-semibold text-teal-950 transition hover:bg-teal-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                    href={explorePaths.guidePath}
                    onClick={(event) =>
                      navigateRequestLink(event, explorePaths.guidePath!, onNavigate)
                    }
                  >
                    View Guide Profile
                  </a>
                ) : (
                  <p className="rounded-xl border border-teal-200 px-4 py-2.5 text-sm text-teal-900">
                    Guide profile link unavailable
                  </p>
                )}
              </div>
            </section>
            {canCancelTouristRequest(request.status) ? (
              <button
                className="mt-6 rounded-xl border border-rose-300 px-4 py-2.5 font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-60"
                type="button"
                disabled={busy}
                onClick={() => void cancel()}
              >
                {busy ? "Cancelling…" : "Cancel request"}
              </button>
            ) : null}
            {error && (
              <p className="mt-4 text-sm text-rose-800" role="alert">
                {error}
              </p>
            )}
            <RequestTimeline request={request} />
            {request.status === "ACCEPTED" && <RequestContact contact={request.businessContact} />}
          </article>
        )
      )}
    </main>
  );
}

function navigateRequestLink(
  event: React.MouseEvent<HTMLAnchorElement>,
  path: string,
  onNavigate: Props["onNavigate"],
) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  onNavigate(path);
}

function TouristRequestList({ onNavigate }: Props) {
  const [requests, setRequests] = useState<TouristGuideRequest[]>([]);
  const [status, setStatus] = useState<"ALL" | TouristGuideRequestStatus>("ALL");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchTouristRequests({ page, pageSize: 10, ...(status === "ALL" ? {} : { status }) })
      .then((result) => {
        if (active) {
          setRequests(result.requests);
          setTotalPages(result.pagination.totalPages);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "We could not load your requests.");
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-800">
            Tourist workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold">My guide requests</h1>
          <p className="mt-2 text-stone-600">
            Track messages you have sent to guides. A request is not a booking.
          </p>
        </div>
        <label className="text-sm font-semibold">
          Status{" "}
          <select
            className="ml-2 rounded-lg border border-stone-300 bg-white px-3 py-2"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as typeof status);
              setPage(1);
            }}
          >
            <option value="ALL">All</option>
            {statuses.map((item) => (
              <option key={item} value={item}>
                {statusLabel(item)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {loading ? (
        <p className="mt-7 rounded-2xl bg-white p-6 text-stone-600" role="status" aria-busy="true">
          Loading your requests…
        </p>
      ) : error ? (
        <section className="mt-7 rounded-2xl bg-white p-7 shadow-sm" role="alert">
          <p>{error}</p>
          <button
            className="mt-4 rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white"
            onClick={() => setRetry((value) => value + 1)}
            type="button"
          >
            Retry
          </button>
        </section>
      ) : requests.length === 0 ? (
        <section className="mt-7 rounded-2xl bg-white p-8 text-center shadow-sm">
          <h2 className="text-xl font-bold">No requests here yet</h2>
          <p className="mt-2 text-stone-600">
            When you contact a guide about a published service, your request will appear here.
          </p>
          <button
            className="mt-5 rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white"
            onClick={() => onNavigate("/services")}
            type="button"
          >
            Explore guide services
          </button>
        </section>
      ) : (
        <div className="mt-7 space-y-3">
          {requests.map((request) => (
            <button
              className="naitour-content-card flex w-full flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 text-left shadow-sm"
              key={request.id}
              onClick={() => onNavigate(`/tourist/requests/${encodeURIComponent(request.id)}`)}
              type="button"
            >
              <span>
                <span className="block text-lg font-bold text-stone-900">
                  {request.service.title}
                </span>
                <span className="mt-1 block text-sm text-stone-600">
                  Guide: {request.guide.displayName} · Sent{" "}
                  {new Date(request.createdAt).toLocaleDateString()}
                </span>
                {request.preferredDate && (
                  <span className="mt-1 block text-sm text-stone-600">
                    Preferred date: {request.preferredDate}
                  </span>
                )}
              </span>
              <StatusPill status={request.status} />
            </button>
          ))}
        </div>
      )}
      {!loading && !error && totalPages > 1 && (
        <nav className="mt-7 flex items-center justify-between" aria-label="My request pages">
          <button
            className="rounded-lg border border-stone-300 px-4 py-2 font-semibold disabled:opacity-50"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
            type="button"
          >
            Previous
          </button>
          <span className="text-sm text-stone-600">
            Page {page} of {totalPages}
          </span>
          <button
            className="rounded-lg border border-stone-300 px-4 py-2 font-semibold disabled:opacity-50"
            disabled={page >= totalPages}
            onClick={() => setPage((value) => value + 1)}
            type="button"
          >
            Next
          </button>
        </nav>
      )}
    </main>
  );
}

export default function TouristRequestsPage(props: Props) {
  return props.requestId ? (
    <TouristRequestDetail {...props} requestId={props.requestId} />
  ) : (
    <TouristRequestList {...props} />
  );
}
