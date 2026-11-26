import { useCallback, useEffect, useState } from "react";
import {
  AdminOverviewApiError,
  bookingStatusKeys,
  fetchAdminOverview,
  paymentStatusKeys,
  type AdminOverview,
} from "../api/admin.ts";
import AdminWorkspaceNav from "../components/AdminWorkspaceNav.tsx";

type Props = { onNavigate: (path: string) => void };

const metricCards: Array<{
  key: keyof AdminOverview["metrics"];
  label: string;
  description: string;
}> = [
  {
    key: "pendingGuideApplications",
    label: "Pending guide applications",
    description: "Applications awaiting a review decision.",
  },
  {
    key: "pendingGuideServices",
    label: "Pending guide services",
    description: "Service revisions awaiting moderation.",
  },
  {
    key: "verifiedGuides",
    label: "Active verified guides",
    description: "Verified guide accounts that are currently active.",
  },
  {
    key: "publishedAttractions",
    label: "Published attractions",
    description: "Attractions in active categories.",
  },
  {
    key: "publishedActivities",
    label: "Published activities",
    description: "Activities in active categories.",
  },
  {
    key: "activeUsers",
    label: "Active accounts",
    description: "Active accounts across all roles.",
  },
];

type OverviewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; overview: AdminOverview };

function displayStatus(status: string) {
  return status
    .toLocaleLowerCase("en")
    .split("_")
    .map((word) => word.charAt(0).toLocaleUpperCase("en") + word.slice(1))
    .join(" ");
}

function StatusBreakdown({
  title,
  values,
  statuses,
  emptyMessage,
  footnote,
}: {
  title: string;
  values: Record<string, number>;
  statuses: readonly string[];
  emptyMessage: string;
  footnote?: string;
}) {
  const total = statuses.reduce((sum, status) => sum + values[status], 0);
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-stone-900">{title}</h2>
        {total > 0 && <span className="text-sm text-stone-600">{total} total</span>}
      </div>
      {footnote && <p className="mt-2 text-xs leading-5 text-stone-600">{footnote}</p>}
      {total === 0 ? (
        <p className="mt-5 rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-600">
          {emptyMessage}
        </p>
      ) : (
        <dl className="mt-4 divide-y divide-stone-100">
          {statuses.map((status) => (
            <div className="flex items-center justify-between gap-4 py-2.5" key={status}>
              <dt className="text-sm text-stone-700">{displayStatus(status)}</dt>
              <dd className="min-w-8 rounded-full bg-teal-50 px-2.5 py-1 text-center text-sm font-bold text-teal-900">
                {values[status]}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export default function AdminDashboardPage({ onNavigate }: Props) {
  const [state, setState] = useState<OverviewState>({ kind: "loading" });
  const loadOverview = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", overview: await fetchAdminOverview() });
    } catch (error) {
      const status = error instanceof AdminOverviewApiError ? error.status : 0;
      setState({
        kind: "error",
        message:
          status === 401
            ? "Your administrator session could not be confirmed. Sign in again to continue."
            : status === 403
              ? "This account is not authorized to view the administrator overview."
              : error instanceof Error
                ? error.message
                : "The overview could not be loaded. Please retry.",
      });
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-800">
            Administrator workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold text-stone-900 sm:text-4xl">Platform overview</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">
            Current platform counts from NaiTour records. This overview contains no personal
            applicant details or payment amounts.
          </p>
        </div>
        <button
          className="w-fit rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50"
          onClick={() => onNavigate("/")}
          type="button"
        >
          Explore NaiTour
        </button>
      </div>

      <AdminWorkspaceNav activePath="/admin" onNavigate={onNavigate} />

      <div className="mt-8">
        {state.kind === "loading" ? (
          <section aria-busy="true" aria-label="Loading administrator overview" role="status">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {metricCards.map(({ key, label }) => (
                <div className="rounded-2xl border border-stone-200 bg-white p-5" key={key}>
                  <div className="naitour-skeleton h-4 w-2/3 rounded bg-stone-200" />
                  <p className="sr-only">Loading {label}</p>
                  <div className="naitour-skeleton mt-5 h-9 w-16 rounded bg-stone-100" />
                </div>
              ))}
            </div>
            <span className="sr-only">Loading live platform counts</span>
          </section>
        ) : state.kind === "error" ? (
          <section className="rounded-2xl border border-red-200 bg-red-50 p-6 sm:p-8" role="alert">
            <h2 className="text-lg font-bold text-red-900">Overview unavailable</h2>
            <p className="mt-2 text-sm leading-6 text-red-800">{state.message}</p>
            <button
              className="mt-5 rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white hover:bg-teal-900"
              onClick={() => void loadOverview()}
              type="button"
            >
              Retry overview
            </button>
          </section>
        ) : (
          <>
            <section
              aria-label="Platform metrics"
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              {metricCards.map(({ key, label, description }) => (
                <article
                  className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6"
                  key={key}
                >
                  <h2 className="text-sm font-semibold text-stone-700">{label}</h2>
                  <p className="mt-3 text-4xl font-bold tabular-nums text-teal-900">
                    {state.overview.metrics[key].toLocaleString()}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-stone-600">{description}</p>
                </article>
              ))}
            </section>

            <section
              className="mt-6 grid gap-5 lg:grid-cols-2"
              aria-label="Booking and payment counts"
            >
              <StatusBreakdown
                title="Bookings by status"
                values={state.overview.bookingsByStatus}
                statuses={bookingStatusKeys}
                emptyMessage="No booking records yet."
              />
              <StatusBreakdown
                title="Payments by status"
                values={state.overview.paymentsByStatus}
                statuses={paymentStatusKeys}
                emptyMessage="No payment records yet."
                footnote="Status counts only; no payment amounts or payment details are displayed."
              />
            </section>

            <p className="mt-5 text-right text-xs text-stone-500">
              Updated{" "}
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(state.overview.generatedAt))}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
