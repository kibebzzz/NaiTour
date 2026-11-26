import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  AdminModerationApiError,
  fetchGuideApplication,
  fetchGuideApplications,
  fetchGuideService,
  fetchGuideServices,
  guideApplicationStatuses,
  guideServiceStatuses,
  submitGuideApplicationDecision,
  submitGuideEvidenceDecision,
  fetchGuideEvidencePreview,
  submitGuideServiceDecision,
  type GuideApplicationDetail,
  type GuideApplicationQueue,
  type GuideApplicationStatus,
  type GuideServiceDetail,
  type GuideServiceQueue,
  type GuideServiceStatus,
} from "../api/admin-moderation.ts";
import AdminWorkspaceNav from "../components/AdminWorkspaceNav.tsx";

type Props = { onNavigate: (path: string) => void; route: string };
type LoadState<T> =
  { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: T };

function messageFor(error: unknown) {
  if (error instanceof AdminModerationApiError && error.status === 401) {
    return "Your administrator session has expired. Sign in again to continue.";
  }
  if (error instanceof AdminModerationApiError && error.status === 403) {
    return "This account is not authorized to review records.";
  }
  return error instanceof Error ? error.message : "The review information could not be loaded.";
}

function formatDate(value: string | null) {
  if (!value) return "Not submitted";
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function humanize(value: string) {
  return value
    .toLocaleLowerCase("en")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toLocaleUpperCase("en"));
}

function AdminFrame({
  activePath,
  title,
  description,
  onNavigate,
  children,
}: {
  activePath: string;
  title: string;
  description: string;
  onNavigate: (path: string) => void;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-800">
        Administrator workspace
      </p>
      <div className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold text-stone-900 sm:text-4xl">{title}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600">{description}</p>
        </div>
        <button
          className="w-fit rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
          onClick={() => onNavigate("/")}
          type="button"
        >
          Explore NaiTour
        </button>
      </div>
      <AdminWorkspaceNav activePath={activePath} onNavigate={onNavigate} />
      <div className="mt-7">{children}</div>
    </main>
  );
}

function LoadMessage<T>({
  state,
  retry,
  children,
}: {
  state: LoadState<T>;
  retry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (state.kind === "loading")
    return (
      <section
        aria-busy="true"
        className="rounded-2xl border border-stone-200 bg-white p-8 text-sm text-stone-600"
        role="status"
      >
        Loading review records…
      </section>
    );
  if (state.kind === "error")
    return (
      <section className="rounded-2xl border border-red-200 bg-red-50 p-6" role="alert">
        <h2 className="font-bold text-red-900">Review data unavailable</h2>
        <p className="mt-2 text-sm text-red-800">{state.message}</p>
        <button
          className="mt-4 rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white"
          onClick={retry}
          type="button"
        >
          Retry
        </button>
      </section>
    );
  return children(state.data);
}

function Pagination({
  page,
  pageSize,
  totalItems,
  onPage,
}: {
  page: number;
  pageSize: number;
  totalItems: number;
  onPage: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.min(1000, Math.ceil(totalItems / pageSize)));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-4 text-sm text-stone-600">
      <span>
        Page {page} of {totalPages} · {totalItems} records
      </span>
      <div className="flex gap-2">
        <button
          className="rounded-lg border border-stone-300 px-3 py-2 font-semibold disabled:opacity-50"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          type="button"
        >
          Previous
        </button>
        <button
          className="rounded-lg border border-stone-300 px-3 py-2 font-semibold disabled:opacity-50"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
          type="button"
        >
          Next
        </button>
      </div>
    </div>
  );
}

function GuideApplicationQueueView({ onNavigate }: Props) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<GuideApplicationStatus | "ALL">("PENDING");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [state, setState] = useState<LoadState<GuideApplicationQueue>>({ kind: "loading" });
  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const data = await fetchGuideApplications({
        page,
        pageSize: 20,
        ...(status === "ALL" ? {} : { status }),
        ...(appliedQuery ? { q: appliedQuery } : {}),
      });
      setState({ kind: "ready", data });
    } catch (error) {
      setState({ kind: "error", message: messageFor(error) });
    }
  }, [page, status, appliedQuery]);
  useEffect(() => {
    void load();
  }, [load]);
  function applySearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }
  return (
    <AdminFrame
      activePath="/admin/guides"
      title="Guide applications"
      description="Review guide applications and evidence metadata. Raster evidence previews and decisions are access-audited; unsupported PDF previews remain unavailable."
      onNavigate={onNavigate}
    >
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <form className="grid gap-3 sm:grid-cols-[1fr_auto_auto]" onSubmit={applySearch}>
          <label className="text-sm font-semibold text-stone-800">
            Search applications
            <input
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal"
              maxLength={100}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Guide name, biography or email"
              value={query}
            />
          </label>
          <label className="text-sm font-semibold text-stone-800">
            Status
            <select
              className="mt-1.5 block min-w-44 rounded-xl border border-stone-300 bg-white px-3 py-2.5"
              onChange={(event) => {
                setStatus(event.target.value as GuideApplicationStatus | "ALL");
                setPage(1);
              }}
              value={status}
            >
              <option value="ALL">All statuses</option>
              {guideApplicationStatuses.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </select>
          </label>
          <button
            className="self-end rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white hover:bg-teal-900"
            type="submit"
          >
            Search
          </button>
        </form>
      </section>
      <div className="mt-4">
        <LoadMessage state={state} retry={() => void load()}>
          {(data) =>
            data.items.length === 0 ? (
              <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
                <h2 className="text-xl font-bold text-stone-900">No applications found</h2>
                <p className="mt-2 text-sm text-stone-600">Try another status or search term.</p>
              </section>
            ) : (
              <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
                <ul className="divide-y divide-stone-100">
                  {data.items.map((item) => (
                    <li
                      className="flex flex-col justify-between gap-3 py-4 first:pt-1 sm:flex-row sm:items-center"
                      key={item.guideUserId}
                    >
                      <div>
                        <h2 className="font-bold text-stone-900">
                          {item.displayName || "Name not provided"}
                        </h2>
                        <p className="mt-1 text-sm text-stone-600">
                          {item.email} · {item.isActive ? "Active account" : "Inactive account"}
                        </p>
                        <p className="mt-1 text-xs text-stone-500">
                          {humanize(item.verificationStatus)} · Submitted{" "}
                          {formatDate(item.submittedAt)} · {item.documentCount} documents ·{" "}
                          {item.photoCount} photos
                        </p>
                      </div>
                      <button
                        className="w-fit rounded-xl border border-teal-800 px-4 py-2.5 text-sm font-semibold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                        onClick={() =>
                          onNavigate(`/admin/guides/${encodeURIComponent(item.guideUserId)}`)
                        }
                        type="button"
                      >
                        Review application
                      </button>
                    </li>
                  ))}
                </ul>
                <Pagination
                  page={data.pagination.page}
                  pageSize={data.pagination.pageSize}
                  totalItems={data.pagination.totalItems}
                  onPage={setPage}
                />
              </section>
            )
          }
        </LoadMessage>
      </div>
    </AdminFrame>
  );
}

function DecisionForm({
  kind,
  actions,
  disabledActions = [],
  busy,
  onSubmit,
}: {
  kind: "guide" | "service";
  actions: string[];
  disabledActions?: string[];
  busy: boolean;
  onSubmit: (action: string, privateNote: string, feedback: string) => Promise<void>;
}) {
  const [privateNote, setPrivateNote] = useState("");
  const [feedback, setFeedback] = useState("");
  const [action, setAction] = useState("");
  const feedbackRequired =
    kind === "guide" ? ["reject", "suspend", "re-review"].includes(action) : action === "reject";
  const minFeedback = kind === "guide" ? 10 : 3;
  return (
    <form
      className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!action) return;
        void onSubmit(action, privateNote, feedback);
      }}
    >
      <h2 className="text-lg font-bold text-stone-900">Review decision</h2>
      <label className="block text-sm font-semibold">
        Private reviewer note
        <textarea
          className="mt-1.5 min-h-20 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal"
          maxLength={1000}
          minLength={3}
          onChange={(event) => setPrivateNote(event.target.value)}
          required
          value={privateNote}
        />
      </label>
      {action !== "approve" && action && (
        <label className="block text-sm font-semibold">
          Applicant-facing feedback{feedbackRequired ? " (required)" : " (optional)"}
          <textarea
            className="mt-1.5 min-h-20 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal"
            maxLength={1000}
            minLength={feedbackRequired ? minFeedback : undefined}
            onChange={(event) => setFeedback(event.target.value)}
            required={feedbackRequired}
            value={feedback}
          />
        </label>
      )}
      <label className="block text-sm font-semibold">
        Decision
        <select
          className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5"
          onChange={(event) => setAction(event.target.value)}
          required
          value={action}
        >
          <option value="">Choose a decision</option>
          {actions.map((value) => (
            <option disabled={disabledActions.includes(value)} key={value} value={value}>
              {humanize(value)}
              {disabledActions.includes(value) ? " — prerequisite not met" : ""}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs leading-5 text-stone-600">
        The API checks the current status and eligibility again when you submit. Confirmation is
        required before the decision is sent.
      </p>
      <button
        className="rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        disabled={
          busy ||
          !action ||
          disabledActions.includes(action) ||
          privateNote.trim().length < 3 ||
          (feedbackRequired && feedback.trim().length < minFeedback)
        }
        type="submit"
      >
        {busy ? "Submitting…" : "Continue to confirmation"}
      </button>
    </form>
  );
}

function GuideApplicationDetailView({ recordId, onNavigate }: Props & { recordId: string }) {
  const [state, setState] = useState<LoadState<GuideApplicationDetail>>({ kind: "loading" });
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", data: await fetchGuideApplication(recordId) });
    } catch (error) {
      setState({ kind: "error", message: messageFor(error) });
    }
  }, [recordId]);
  useEffect(() => {
    void load();
  }, [load]);
  async function decide(action: string, privateNote: string, applicantFeedback: string) {
    if (
      !window.confirm(
        `${humanize(action)} this guide application? The decision will be recorded in review history.`,
      )
    )
      return;
    setBusy(true);
    setActionError("");
    try {
      await submitGuideApplicationDecision(
        recordId,
        action as "approve" | "reject" | "suspend" | "re-review",
        {
          privateNote: privateNote.trim(),
          ...(applicantFeedback.trim() ? { applicantFeedback: applicantFeedback.trim() } : {}),
        },
      );
      await load();
    } catch (error) {
      setActionError(messageFor(error));
    } finally {
      setBusy(false);
    }
  }
  async function decideEvidence(
    type: "documents" | "photos",
    evidenceId: string,
    action: "approve" | "reject",
    privateNote: string,
    applicantFeedback: string,
  ) {
    if (
      !window.confirm(
        `${humanize(action)} this evidence? Access and the decision will be recorded in the administrator audit trail.`,
      )
    )
      return;
    setBusy(true);
    setActionError("");
    try {
      await submitGuideEvidenceDecision(recordId, type, evidenceId, action, {
        privateNote: privateNote.trim(),
        ...(action === "reject" ? { applicantFeedback: applicantFeedback.trim() } : {}),
      });
      await load();
    } catch (cause) {
      setActionError(messageFor(cause));
    } finally {
      setBusy(false);
    }
  }
  const status = state.kind === "ready" ? state.data.application.verificationStatus : null;
  const actionsAvailable = status === "PENDING" || status === "VERIFIED" || status === "SUSPENDED";
  return (
    <AdminFrame
      activePath="/admin/guides"
      title="Guide application review"
      description="Application profile, evidence metadata and append-only review history."
      onNavigate={onNavigate}
    >
      <button
        className="mb-4 rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold"
        onClick={() => onNavigate("/admin/guides")}
        type="button"
      >
        ← Back to applications
      </button>
      <LoadMessage state={state} retry={() => void load()}>
        {(data) => (
          <div className="space-y-5">
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-800">
                    {humanize(data.application.verificationStatus)}
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-stone-900">
                    {data.application.displayName || "Name not provided"}
                  </h2>
                  <p className="mt-1 text-sm text-stone-600">
                    {data.application.email} ·{" "}
                    {data.application.accountActive ? "Active account" : "Inactive account"}
                  </p>
                </div>
                <p className="text-sm text-stone-600">
                  Submitted {formatDate(data.application.submittedAt)}
                </p>
              </div>
              <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                <DetailField label="Biography" value={data.application.bio} />
                <DetailField label="Phone" value={data.application.phone} />
                <DetailField label="Languages" value={data.application.languages.join(", ")} />
                <DetailField
                  label="Specializations"
                  value={data.application.guidingSpecializations.join(", ")}
                />
                <DetailField
                  label="Service areas"
                  value={data.application.serviceAreas.join(", ")}
                />
                <DetailField label="Experience" value={data.application.experienceSummary} />
              </dl>
            </section>
            <section className="grid gap-5 lg:grid-cols-2">
              <EvidenceList
                title="Identity and professional documents"
                items={data.documents.map((item) => ({
                  id: item.id,
                  type: "documents" as const,
                  kind: item.documentType ?? "Document",
                  status: item.reviewStatus,
                  mimeType: item.mimeType,
                  byteSize: item.byteSize,
                  uploadedAt: item.uploadedAt,
                  reviewedAt: item.reviewedAt,
                  feedback: item.applicantFeedback,
                  purged: Boolean(item.purgedAt),
                  available: item.contentAvailable,
                }))}
                busy={busy}
                onDecision={decideEvidence}
              />
              <EvidenceList
                title="Profile photographs"
                items={data.photos.map((item) => ({
                  id: item.id,
                  type: "photos" as const,
                  kind: "Profile photo",
                  status: item.reviewStatus,
                  mimeType: item.mimeType,
                  byteSize: item.byteSize,
                  uploadedAt: item.uploadedAt,
                  reviewedAt: item.reviewedAt,
                  feedback: item.applicantFeedback,
                  purged: false,
                  available: item.contentAvailable,
                }))}
                busy={busy}
                onDecision={decideEvidence}
              />
            </section>
            <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5" role="note">
              <h2 className="font-bold text-amber-950">Private evidence review is audited</h2>
              <p className="mt-1 text-sm leading-6 text-amber-900">
                Evidence bytes are fetched with no-store behavior and an audit event is committed
                before the server returns them. Supported raster images are displayed only in
                short-lived memory. PDF browser preview is unavailable here because this app does
                not include a sandboxed PDF renderer; its evidence decisions remain disabled.
              </p>
            </section>
            {actionsAvailable && (
              <>
                <DecisionForm
                  kind="guide"
                  actions={
                    status === "PENDING"
                      ? ["approve", "reject"]
                      : status === "VERIFIED"
                        ? ["suspend"]
                        : ["re-review"]
                  }
                  disabledActions={
                    status === "PENDING" &&
                    !data.documents.some(
                      (item) =>
                        item.documentType === "IDENTITY" &&
                        item.reviewStatus === "APPROVED" &&
                        item.contentAvailable &&
                        !item.purgedAt,
                    )
                      ? ["approve"]
                      : []
                  }
                  busy={busy}
                  onSubmit={decide}
                />
                {status === "PENDING" &&
                  !data.documents.some(
                    (item) =>
                      item.documentType === "IDENTITY" &&
                      item.reviewStatus === "APPROVED" &&
                      !item.purgedAt,
                  ) && (
                    <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                      Guide approval will remain blocked until an identity document has been
                      securely reviewed and approved.
                    </p>
                  )}
              </>
            )}
            {actionError && (
              <p className="rounded-xl bg-red-50 p-4 text-sm text-red-800" role="alert">
                {actionError}
              </p>
            )}
            <section className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-lg font-bold text-stone-900">Review history</h2>
              {data.history.length ? (
                <ol className="mt-3 space-y-3">
                  {data.history.map((event) => (
                    <li className="border-l-2 border-teal-700 pl-3 text-sm" key={event.id}>
                      <p className="font-semibold text-stone-800">
                        {humanize(event.eventType)} · {event.fromStatus ?? "—"} →{" "}
                        {event.toStatus ?? "—"}
                      </p>
                      <p className="mt-1 text-xs text-stone-500">
                        {formatDate(event.createdAt)} · reviewer {event.actorUserId}
                      </p>
                      {event.privateNote && (
                        <p className="mt-1 text-stone-700">Private note: {event.privateNote}</p>
                      )}
                      {event.applicantFeedback && (
                        <p className="mt-1 text-stone-600">
                          Applicant feedback: {event.applicantFeedback}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-stone-600">No review events recorded.</p>
              )}
            </section>
            {(data.limits.documentsTruncated ||
              data.limits.photosTruncated ||
              data.limits.historyTruncated) && (
              <p className="text-xs text-stone-500">
                Some older records are not shown because the API applies review limits.
              </p>
            )}
          </div>
        )}
      </LoadMessage>
    </AdminFrame>
  );
}

function DetailField({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap text-sm text-stone-800">{value || "Not provided"}</dd>
    </div>
  );
}

function EvidenceList({
  title,
  items,
  busy,
  onDecision,
}: {
  title: string;
  items: Array<{
    id: string;
    type: "documents" | "photos";
    kind: string;
    status: string;
    mimeType: string;
    byteSize: number;
    uploadedAt: string;
    reviewedAt: string | null;
    feedback: string | null;
    purged: boolean;
    available: boolean;
  }>;
  busy: boolean;
  onDecision: (
    type: "documents" | "photos",
    evidenceId: string,
    action: "approve" | "reject",
    privateNote: string,
    applicantFeedback: string,
  ) => Promise<void>;
}) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="text-lg font-bold text-stone-900">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-stone-600">No evidence records.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((item) => (
            <EvidenceListItem item={item} busy={busy} onDecision={onDecision} key={item.id} />
          ))}
        </ul>
      )}
    </section>
  );
}

function EvidenceListItem({
  item,
  busy,
  onDecision,
}: {
  item: {
    id: string;
    type: "documents" | "photos";
    kind: string;
    status: string;
    mimeType: string;
    byteSize: number;
    uploadedAt: string;
    reviewedAt: string | null;
    feedback: string | null;
    purged: boolean;
    available: boolean;
  };
  busy: boolean;
  onDecision: (
    type: "documents" | "photos",
    evidenceId: string,
    action: "approve" | "reject",
    privateNote: string,
    applicantFeedback: string,
  ) => Promise<void>;
}) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [decision, setDecision] = useState<"approve" | "reject" | "">("");
  const [privateNote, setPrivateNote] = useState("");
  const [feedback, setFeedback] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const isRaster = ["image/png", "image/jpeg", "image/webp"].includes(item.mimeType.toLowerCase());
  const canDecide =
    item.status === "PENDING" && item.available && !item.purged && isRaster && Boolean(previewUrl);
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  async function preview() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPreviewLoading(true);
    setPreviewError("");
    setDecision("");
    try {
      const blob = await fetchGuideEvidencePreview(item.type, item.id, controller.signal);
      if (!isRaster || !blob.type.startsWith("image/"))
        throw new Error("This file type is not available for safe in-browser preview.");
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (cause) {
      if (!controller.signal.aborted)
        setPreviewError(cause instanceof Error ? cause.message : "Preview unavailable.");
    } finally {
      if (!controller.signal.aborted) setPreviewLoading(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !canDecide ||
      !decision ||
      privateNote.trim().length < 3 ||
      (decision === "reject" && feedback.trim().length < 10)
    )
      return;
    await onDecision(item.type, item.id, decision, privateNote.trim(), feedback.trim());
    setDecision("");
  }
  return (
    <li className="rounded-xl border border-stone-200 p-3">
      <div className="flex flex-wrap justify-between gap-2">
        <span className="font-semibold text-stone-800">{item.kind}</span>
        <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-900">
          {humanize(item.status)}
        </span>
      </div>
      <p className="mt-2 text-xs text-stone-600">
        {item.mimeType} · {(item.byteSize / 1024).toFixed(0)} KB · uploaded{" "}
        {formatDate(item.uploadedAt)}
      </p>
      {item.reviewedAt && (
        <p className="mt-1 text-xs text-stone-500">Reviewed {formatDate(item.reviewedAt)}</p>
      )}
      {item.purged && (
        <p className="mt-1 text-xs text-stone-600">File bytes purged under retention policy.</p>
      )}
      {!item.available && !item.purged && (
        <p className="mt-1 text-xs text-stone-600">Evidence file is unavailable.</p>
      )}
      {item.feedback && (
        <p className="mt-2 text-sm text-stone-700">Applicant feedback: {item.feedback}</p>
      )}
      {item.available && isRaster && (
        <button
          className="mt-3 rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900"
          disabled={previewLoading || busy}
          onClick={() => void preview()}
          type="button"
        >
          {previewLoading
            ? "Loading protected preview…"
            : previewUrl
              ? "Reload private preview"
              : "Preview privately"}
        </button>
      )}
      {item.available && !isRaster && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          PDF preview is unavailable in this browser because active document content is not rendered
          unsandboxed. Evidence decisions require a supported image preview.
        </p>
      )}
      {previewError && (
        <p className="mt-2 text-sm text-red-800" role="alert">
          {previewError}
        </p>
      )}
      {previewUrl && (
        <div className="mt-3 rounded-xl border border-stone-300 bg-stone-50 p-3">
          <p className="mb-2 text-xs font-semibold text-stone-700">
            Private preview · this browser session only
          </p>
          <img
            className="max-h-96 max-w-full rounded-lg object-contain"
            alt={`Private ${item.kind} preview`}
            src={previewUrl}
          />
        </div>
      )}
      {canDecide && (
        <form className="mt-3 space-y-2 rounded-xl bg-stone-50 p-3" onSubmit={submit}>
          <label className="block text-xs font-semibold">
            Private reviewer note
            <textarea
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
              minLength={3}
              maxLength={1000}
              value={privateNote}
              onChange={(event) => setPrivateNote(event.target.value)}
              required
            />
          </label>
          <label className="block text-xs font-semibold">
            Decision
            <select
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
              value={decision}
              onChange={(event) => setDecision(event.target.value as "approve" | "reject" | "")}
              required
            >
              <option value="">Choose a decision</option>
              <option value="approve">Approve evidence</option>
              <option value="reject">Reject evidence</option>
            </select>
          </label>
          {decision === "reject" && (
            <label className="block text-xs font-semibold">
              Applicant-facing feedback
              <textarea
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                minLength={10}
                maxLength={1000}
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                required
              />
            </label>
          )}
          <button
            className="rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={
              busy ||
              !decision ||
              privateNote.trim().length < 3 ||
              (decision === "reject" && feedback.trim().length < 10)
            }
            type="submit"
          >
            {busy ? "Saving review…" : "Record evidence decision"}
          </button>
        </form>
      )}
    </li>
  );
}

function GuideServiceQueueView({ onNavigate }: Props) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<GuideServiceStatus>("PENDING");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [state, setState] = useState<LoadState<GuideServiceQueue>>({ kind: "loading" });
  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      setState({
        kind: "ready",
        data: await fetchGuideServices({
          page,
          pageSize: 20,
          status,
          ...(appliedQuery ? { q: appliedQuery } : {}),
        }),
      });
    } catch (error) {
      setState({ kind: "error", message: messageFor(error) });
    }
  }, [page, status, appliedQuery]);
  useEffect(() => {
    void load();
  }, [load]);
  function applySearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }
  return (
    <AdminFrame
      activePath="/admin/services"
      title="Guide service moderation"
      description="Search and review guide service revisions. Public availability depends on current guide and attraction eligibility."
      onNavigate={onNavigate}
    >
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <form className="grid gap-3 sm:grid-cols-[1fr_auto_auto]" onSubmit={applySearch}>
          <label className="text-sm font-semibold">
            Search services
            <input
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal"
              maxLength={120}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Service, guide, area or attraction"
              value={query}
            />
          </label>
          <label className="text-sm font-semibold">
            Status
            <select
              className="mt-1.5 block min-w-44 rounded-xl border border-stone-300 bg-white px-3 py-2.5"
              onChange={(event) => {
                setStatus(event.target.value as GuideServiceStatus);
                setPage(1);
              }}
              value={status}
            >
              {guideServiceStatuses.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </select>
          </label>
          <button
            className="self-end rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white"
            type="submit"
          >
            Search
          </button>
        </form>
      </section>
      <div className="mt-4">
        <LoadMessage state={state} retry={() => void load()}>
          {(data) =>
            data.services.length === 0 ? (
              <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
                <h2 className="text-xl font-bold">No services found</h2>
                <p className="mt-2 text-sm text-stone-600">Try another status or search term.</p>
              </section>
            ) : (
              <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
                <ul className="divide-y divide-stone-100">
                  {data.services.map((service) => (
                    <li
                      className="flex flex-col justify-between gap-3 py-4 first:pt-1 sm:flex-row sm:items-center"
                      key={service.id}
                    >
                      <div>
                        <h2 className="font-bold text-stone-900">{service.title}</h2>
                        <p className="mt-1 text-sm text-stone-600">
                          {service.guide.displayName || "Guide name unavailable"} ·{" "}
                          {service.serviceArea}
                          {service.attraction ? ` · ${service.attraction.name}` : ""}
                        </p>
                        <p className="mt-1 text-xs text-stone-500">
                          {humanize(service.status)} ·{" "}
                          {service.price === null ? "Price not listed" : `KES ${service.price}`} ·{" "}
                          {service.durationMinutes} minutes · submitted{" "}
                          {formatDate(service.submittedAt)}
                        </p>
                      </div>
                      <button
                        className="w-fit rounded-xl border border-teal-800 px-4 py-2.5 text-sm font-semibold text-teal-900 hover:bg-teal-50"
                        onClick={() =>
                          onNavigate(`/admin/services/${encodeURIComponent(service.id)}`)
                        }
                        type="button"
                      >
                        Review service
                      </button>
                    </li>
                  ))}
                </ul>
                <Pagination
                  page={data.pagination.page}
                  pageSize={data.pagination.pageSize}
                  totalItems={data.pagination.totalItems}
                  onPage={setPage}
                />
              </section>
            )
          }
        </LoadMessage>
      </div>
    </AdminFrame>
  );
}

function GuideServiceDetailView({ recordId, onNavigate }: Props & { recordId: string }) {
  const [state, setState] = useState<LoadState<GuideServiceDetail>>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", data: await fetchGuideService(recordId) });
    } catch (error) {
      setState({ kind: "error", message: messageFor(error) });
    }
  }, [recordId]);
  useEffect(() => {
    void load();
  }, [load]);
  async function decide(action: string, privateNote: string, applicantFeedback: string) {
    if (
      !window.confirm(
        `${humanize(action)} this guide service? The decision will be recorded in moderation history.`,
      )
    )
      return;
    setBusy(true);
    setActionError("");
    try {
      await submitGuideServiceDecision(
        recordId,
        action as "approve" | "reject" | "suspend" | "reopen",
        {
          privateNote: privateNote.trim(),
          ...(applicantFeedback.trim() ? { applicantFeedback: applicantFeedback.trim() } : {}),
        },
      );
      await load();
    } catch (error) {
      setActionError(messageFor(error));
    } finally {
      setBusy(false);
    }
  }
  const status = state.kind === "ready" ? state.data.status : null;
  return (
    <AdminFrame
      activePath="/admin/services"
      title="Guide service review"
      description="Review the submitted service revision and its moderation history."
      onNavigate={onNavigate}
    >
      <button
        className="mb-4 rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold"
        onClick={() => onNavigate("/admin/services")}
        type="button"
      >
        ← Back to services
      </button>
      <LoadMessage state={state} retry={() => void load()}>
        {(service) => (
          <div className="space-y-5">
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-800">
                    {humanize(service.status)} · revision {service.revision}
                    {service.submittedRevision
                      ? ` · submitted revision ${service.submittedRevision}`
                      : ""}
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-stone-900">{service.title}</h2>
                  <p className="mt-1 text-sm text-stone-600">
                    Guide: {service.guide.displayName || "Name unavailable"} ·{" "}
                    {service.guide.accountActive
                      ? service.guide.verificationStatus
                      : "Account inactive"}
                  </p>
                </div>
                <p className="text-sm text-stone-600">
                  Submitted {formatDate(service.submittedAt)}
                </p>
              </div>
              <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                <DetailField label="Description" value={service.description} />
                <DetailField label="Service area" value={service.serviceArea} />
                <DetailField label="Duration" value={`${service.durationMinutes} minutes`} />
                <DetailField
                  label="Price"
                  value={
                    service.price === null
                      ? "Price not listed"
                      : `${service.currency} ${service.price}`
                  }
                />
                <DetailField label="Languages" value={service.languages.join(", ")} />
                <DetailField
                  label="Availability description"
                  value={service.availabilityDescription}
                />
                <DetailField
                  label="Associated attraction"
                  value={
                    service.attraction
                      ? `${service.attraction.name} (${service.attraction.status}${service.attraction.categoryActive ? ", active category" : ", inactive category"})`
                      : "None"
                  }
                />
                <DetailField
                  label="Current guide verification"
                  value={`${service.guide.verificationStatus}${service.guide.verifiedAt ? ` · ${formatDate(service.guide.verifiedAt)}` : ""}`}
                />
              </dl>
            </section>
            {service.applicantFeedback && (
              <section className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
                <h2 className="font-bold text-blue-950">Applicant-facing feedback</h2>
                <p className="mt-1 text-sm text-blue-900">{service.applicantFeedback}</p>
              </section>
            )}
            <section className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-lg font-bold text-stone-900">Moderation history</h2>
              {service.history.length ? (
                <ol className="mt-3 space-y-3">
                  {service.history.map((event, index) => (
                    <li
                      className="border-l-2 border-teal-700 pl-3 text-sm"
                      key={`${event.createdAt}:${index}`}
                    >
                      <p className="font-semibold">
                        {humanize(event.eventType)} · {event.fromStatus ?? "—"} →{" "}
                        {event.toStatus ?? "—"} · revision {event.serviceRevision}
                      </p>
                      <p className="mt-1 text-xs text-stone-500">
                        {formatDate(event.createdAt)} · reviewer {event.actorUserId}
                      </p>
                      {event.privateNote && (
                        <p className="mt-1">Private note: {event.privateNote}</p>
                      )}
                      {event.applicantFeedback && (
                        <p className="mt-1 text-stone-600">
                          Applicant feedback: {event.applicantFeedback}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-stone-600">No moderation events recorded.</p>
              )}
            </section>
            {status === "PENDING" && (
              <DecisionForm
                kind="service"
                actions={["approve", "reject"]}
                busy={busy}
                onSubmit={decide}
              />
            )}
            {status === "PUBLISHED" && (
              <DecisionForm kind="service" actions={["suspend"]} busy={busy} onSubmit={decide} />
            )}
            {status === "SUSPENDED" && (
              <DecisionForm kind="service" actions={["reopen"]} busy={busy} onSubmit={decide} />
            )}
            {actionError && (
              <p className="rounded-xl bg-red-50 p-4 text-sm text-red-800" role="alert">
                {actionError}
              </p>
            )}
          </div>
        )}
      </LoadMessage>
    </AdminFrame>
  );
}

export default function AdminModerationPage({ route, onNavigate }: Props) {
  const guideDetail = route.match(/^\/admin\/guides\/([^/]+)$/);
  const serviceDetail = route.match(/^\/admin\/services\/([^/]+)$/);
  if (guideDetail)
    return (
      <GuideApplicationDetailView recordId={guideDetail[1]} route={route} onNavigate={onNavigate} />
    );
  if (serviceDetail)
    return (
      <GuideServiceDetailView recordId={serviceDetail[1]} route={route} onNavigate={onNavigate} />
    );
  if (route === "/admin/guides")
    return <GuideApplicationQueueView route={route} onNavigate={onNavigate} />;
  return <GuideServiceQueueView route={route} onNavigate={onNavigate} />;
}
