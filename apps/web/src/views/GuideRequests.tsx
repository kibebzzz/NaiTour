import { useEffect, useState, type FormEvent } from "react";
import {
  clarifyGuideRequest,
  decideGuideRequest,
  fetchGuideRequest,
  fetchGuideRequests,
  type TouristGuideRequest,
  type TouristGuideRequestStatus,
} from "../api/tourist-guide-requests.ts";
import { canGuideClarifyRequest, canGuideRespondToRequest } from "./request-ux.ts";

type Props = { onNavigate: (path: string) => void; requestId?: string };
const statuses: TouristGuideRequestStatus[] = ["PENDING", "ACCEPTED", "DECLINED", "CANCELLED"];

function label(status: TouristGuideRequestStatus) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

function StatusPill({ status }: { status: TouristGuideRequestStatus }) {
  const style =
    status === "PENDING"
      ? "bg-amber-100 text-amber-900"
      : status === "ACCEPTED"
        ? "bg-teal-100 text-teal-900"
        : "bg-stone-100 text-stone-700";
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${style}`}>{label(status)}</span>
  );
}

function GuideRequestDetail({ requestId, onNavigate }: Props & { requestId: string }) {
  const [request, setRequest] = useState<TouristGuideRequest | null>(null);
  const [response, setResponse] = useState("");
  const [clarification, setClarification] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchGuideRequest(requestId)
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

  async function sendDecision(decision: "accept" | "decline") {
    if (!request || !response.trim() || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setRequest(await decideGuideRequest(request.id, decision, response.trim()));
      setResponse("");
      setNotice(
        decision === "accept"
          ? "Request accepted. The tourist can now see any contact details you have chosen to share."
          : "Request declined. Your response was sent to the tourist.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send your response.");
    } finally {
      setBusy(false);
    }
  }

  async function sendClarification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request || !clarification.trim() || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setRequest(await clarifyGuideRequest(request.id, clarification.trim()));
      setClarification("");
      setNotice("Your clarification was sent to the tourist.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send the clarification.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <button
        className="mb-5 text-sm font-semibold text-teal-900 underline"
        onClick={() => onNavigate("/guide/requests")}
        type="button"
      >
        Back to Incoming Requests
      </button>
      {loading ? (
        <p className="rounded-2xl bg-white p-6 text-stone-600" role="status">
          Loading request…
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
                  Incoming guide request
                </p>
                <h1 className="mt-2 text-3xl font-bold">{request.service.title}</h1>
              </div>
              <StatusPill status={request.status} />
            </div>
            <dl className="mt-6 grid gap-4 rounded-2xl bg-stone-50 p-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-bold uppercase text-stone-500">Tourist</dt>
                <dd className="mt-1 font-semibold">{request.tourist?.displayName ?? "Tourist"}</dd>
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
                <dt className="text-xs font-bold uppercase text-stone-500">Received</dt>
                <dd className="mt-1 font-semibold">
                  <time dateTime={request.createdAt}>
                    {new Date(request.createdAt).toLocaleDateString()}
                  </time>
                </dd>
              </div>
            </dl>
            <section className="mt-7">
              <h2 className="font-bold">Tourist message</h2>
              <p className="mt-2 whitespace-pre-line leading-7 text-stone-700">{request.message}</p>
            </section>
            {notice && (
              <p className="mt-5 rounded-xl bg-teal-50 p-4 text-sm text-teal-950" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="mt-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-900" role="alert">
                {error}
              </p>
            )}
            {canGuideRespondToRequest(request.status) && (
              <form
                className="mt-7 border-t border-stone-200 pt-6"
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendDecision("accept");
                }}
              >
                <h2 className="text-lg font-bold">Respond to this request</h2>
                <p className="mt-1 text-sm leading-6 text-stone-600">
                  A short response is required whether you accept or decline. Acceptance does not
                  create a booking or reservation.
                </p>
                <label className="mt-4 block text-sm font-semibold">
                  Your response
                  <textarea
                    className="mt-2 min-h-28 w-full rounded-xl border border-stone-300 p-3 font-normal focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                    maxLength={1500}
                    minLength={1}
                    required
                    value={response}
                    onChange={(event) => setResponse(event.target.value)}
                  />
                </label>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    className="rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white hover:bg-teal-900 disabled:opacity-50"
                    disabled={busy || !response.trim()}
                    type="submit"
                  >
                    {busy ? "Sending…" : "Accept request"}
                  </button>
                  <button
                    className="rounded-xl border border-stone-300 px-5 py-3 font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
                    disabled={busy || !response.trim()}
                    onClick={() => void sendDecision("decline")}
                    type="button"
                  >
                    Decline request
                  </button>
                </div>
              </form>
            )}
            {canGuideClarifyRequest(
              request.status,
              request.events.some((event) => event.type === "CLARIFICATION_ADDED"),
            ) ? (
              <form
                className="mt-7 border-t border-stone-200 pt-6"
                onSubmit={(event) => void sendClarification(event)}
              >
                <h2 className="text-lg font-bold">Send one clarification</h2>
                <p className="mt-1 text-sm text-stone-600">
                  You can send one additional clarification after accepting.
                </p>
                <label className="mt-4 block text-sm font-semibold">
                  Clarification
                  <textarea
                    className="mt-2 min-h-24 w-full rounded-xl border border-stone-300 p-3 font-normal focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                    maxLength={1500}
                    required
                    value={clarification}
                    onChange={(event) => setClarification(event.target.value)}
                  />
                </label>
                <button
                  className="mt-3 rounded-xl bg-teal-800 px-5 py-3 font-semibold text-white disabled:opacity-50"
                  disabled={busy || !clarification.trim()}
                  type="submit"
                >
                  {busy ? "Sending…" : "Send clarification"}
                </button>
              </form>
            ) : request.status === "ACCEPTED" ? (
              <p className="mt-7 rounded-xl bg-stone-50 p-4 text-sm text-stone-700" role="status">
                You have already sent the one clarification available for this request.
              </p>
            ) : null}
            {request.cancellationMessage && (
              <p className="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-950" role="status">
                {request.cancellationMessage}
              </p>
            )}
            {request.events.filter((event) => event.response).length > 0 && (
              <section className="mt-7 border-t border-stone-200 pt-6">
                <h2 className="text-lg font-bold">Request history</h2>
                <ol className="mt-3 space-y-3">
                  {request.events
                    .filter((event) => event.response)
                    .map((event, index) => (
                      <li
                        className="rounded-xl bg-stone-50 p-4"
                        key={`${event.createdAt}-${index}`}
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                          {event.type.replaceAll("_", " ").toLowerCase()}
                        </p>
                        <p className="mt-1 whitespace-pre-line leading-6 text-stone-800">
                          {event.response}
                        </p>
                        <time
                          className="mt-2 block text-xs text-stone-500"
                          dateTime={event.createdAt}
                        >
                          {new Date(event.createdAt).toLocaleString()}
                        </time>
                      </li>
                    ))}
                </ol>
              </section>
            )}
          </article>
        )
      )}
    </main>
  );
}

function GuideRequestList({ onNavigate }: Props) {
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
    fetchGuideRequests({ page, pageSize: 10, ...(status === "ALL" ? {} : { status }) })
      .then((result) => {
        if (active) {
          setRequests(result.requests);
          setTotalPages(result.pagination.totalPages);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "We could not load incoming requests.");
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
            Guide workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold">Incoming requests</h1>
          <p className="mt-2 text-stone-600">
            Respond to tourists who have contacted you about a published service.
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
                {label(item)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {loading ? (
        <p className="mt-7 rounded-2xl bg-white p-6 text-stone-600" role="status" aria-busy="true">
          Loading incoming requests…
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
          <h2 className="text-xl font-bold">No incoming requests</h2>
          <p className="mt-2 text-stone-600">
            Tourist requests for your published services will appear here.
          </p>
          <button
            className="mt-5 rounded-xl border border-stone-300 px-4 py-2.5 font-semibold"
            onClick={() => onNavigate("/guide/services")}
            type="button"
          >
            Manage my services
          </button>
        </section>
      ) : (
        <div className="mt-7 space-y-3">
          {requests.map((request) => (
            <button
              className="naitour-content-card flex w-full flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 text-left shadow-sm"
              key={request.id}
              onClick={() => onNavigate(`/guide/requests/${encodeURIComponent(request.id)}`)}
              type="button"
            >
              <span>
                <span className="block text-lg font-bold text-stone-900">
                  {request.service.title}
                </span>
                <span className="mt-1 block text-sm text-stone-600">
                  From {request.tourist?.displayName ?? "Tourist"} ·{" "}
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
        <nav className="mt-7 flex items-center justify-between" aria-label="Incoming request pages">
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

export default function GuideRequestsPage(props: Props) {
  return props.requestId ? (
    <GuideRequestDetail {...props} requestId={props.requestId} />
  ) : (
    <GuideRequestList {...props} />
  );
}
