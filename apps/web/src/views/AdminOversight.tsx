import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AdminOperationsApiError,
  fetchAdminBooking,
  fetchAdminBookings,
  fetchAdminPayment,
  fetchAdminPayments,
  type AdminBooking,
  type AdminBookingDetail,
  type AdminPage,
  type AdminPayment,
  type AdminPaymentDetail,
} from "../api/admin-operations.ts";
import AdminWorkspaceNav from "../components/AdminWorkspaceNav.tsx";

type Props = { onNavigate: (path: string) => void };
type Mode = "bookings" | "payments";
type LoadState<T> =
  { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: T };
const bookingStatuses = [
  "PENDING_GUIDE",
  "AWAITING_TOURIST_CONFIRMATION",
  "AWAITING_PAYMENT",
  "CONFIRMED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
  "BLOCKED",
];
const paymentStatuses = ["PENDING", "SUCCEEDED", "FAILED", "TIMED_OUT", "REQUIRES_REVIEW"];
function humanize(value: string) {
  return value
    .toLocaleLowerCase("en")
    .split("_")
    .map((word) => word[0]?.toLocaleUpperCase("en") + word.slice(1))
    .join(" ");
}
function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
        parsed,
      );
}
function errorMessage(error: unknown) {
  if (error instanceof AdminOperationsApiError && error.status === 401)
    return "Your administrator session expired. Sign in again to continue.";
  if (error instanceof AdminOperationsApiError && error.status === 403)
    return "This account is not authorized to view oversight records.";
  return error instanceof Error ? error.message : "The records could not be loaded.";
}

export default function AdminOversightPage({ onNavigate }: Props) {
  const [mode, setMode] = useState<Mode>("bookings");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [status, setStatus] = useState("");
  const [bookings, setBookings] = useState<LoadState<AdminPage<AdminBooking>>>({ kind: "loading" });
  const [payments, setPayments] = useState<LoadState<AdminPage<AdminPayment>>>({ kind: "loading" });
  const [detail, setDetail] = useState<LoadState<AdminBookingDetail | AdminPaymentDetail> | null>(
    null,
  );
  const [selectedId, setSelectedId] = useState("");

  const loadList = useCallback(async () => {
    setDetail(null);
    setSelectedId("");
    if (mode === "bookings") {
      setBookings({ kind: "loading" });
      try {
        setBookings({
          kind: "ready",
          data: await fetchAdminBookings({
            page,
            pageSize: 20,
            q: appliedQuery || undefined,
            status: status || undefined,
          }),
        });
      } catch (cause) {
        setBookings({ kind: "error", message: errorMessage(cause) });
      }
    } else {
      setPayments({ kind: "loading" });
      try {
        setPayments({
          kind: "ready",
          data: await fetchAdminPayments({
            page,
            pageSize: 20,
            q: appliedQuery || undefined,
            status: status || undefined,
          }),
        });
      } catch (cause) {
        setPayments({ kind: "error", message: errorMessage(cause) });
      }
    }
  }, [mode, page, appliedQuery, status]);
  useEffect(() => {
    void loadList();
  }, [loadList]);
  function search(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }
  async function openDetail(id: string) {
    setSelectedId(id);
    setDetail({ kind: "loading" });
    try {
      setDetail({
        kind: "ready",
        data: mode === "bookings" ? await fetchAdminBooking(id) : await fetchAdminPayment(id),
      });
    } catch (cause) {
      setDetail({ kind: "error", message: errorMessage(cause) });
    }
  }
  function switchMode(next: Mode) {
    setMode(next);
    setPage(1);
    setStatus("");
    setSelectedId("");
    setDetail(null);
  }

  const pageData = mode === "bookings" ? bookings : payments;
  const statuses = mode === "bookings" ? bookingStatuses : paymentStatuses;
  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-800">
        Administrator workspace
      </p>
      <h1 className="mt-2 text-3xl font-bold text-stone-900 dark:text-stone-100 sm:text-4xl">
        Bookings &amp; payments oversight
      </h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600 dark:text-stone-300">
        Read-only operational records and status histories. Local mock payment states are
        simulations, not real financial transactions.
      </p>
      <AdminWorkspaceNav activePath="/admin/oversight" onNavigate={onNavigate} />
      <section
        className="mt-7 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-700 dark:bg-stone-900 sm:p-6"
        aria-label="Read-only booking and payment records"
      >
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Oversight record type">
          {(["bookings", "payments"] as const).map((tab) => (
            <button
              key={tab}
              role="tab"
              aria-selected={mode === tab}
              className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${mode === tab ? "bg-teal-800 text-white" : "border border-stone-300 text-stone-800 dark:border-stone-600 dark:text-stone-100"}`}
              onClick={() => switchMode(tab)}
              type="button"
            >
              {humanize(tab)}
            </button>
          ))}
        </div>
        <form
          className="mt-5 grid gap-3 sm:grid-cols-[minmax(14rem,1fr)_14rem_auto]"
          onSubmit={search}
        >
          <label className="text-sm font-semibold">
            Search {mode}
            <input
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal dark:border-stone-600 dark:bg-stone-950 dark:text-stone-100"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={100}
              placeholder={
                mode === "bookings" ? "Booking ID or service title" : "Payment or booking ID"
              }
            />
          </label>
          <label className="text-sm font-semibold">
            Status
            <select
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 dark:border-stone-600 dark:bg-stone-950 dark:text-stone-100"
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value);
              }}
            >
              <option value="">All statuses</option>
              {statuses.map((value) => (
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
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          Search and status filters only. No actions here can change booking or payment states.
        </p>
        {pageData.kind === "loading" ? (
          <p className="mt-5" role="status" aria-busy="true">
            Loading records…
          </p>
        ) : pageData.kind === "error" ? (
          <div className="mt-5 rounded-xl bg-red-50 p-4 dark:bg-red-950" role="alert">
            {pageData.message}
            <button className="ml-3 underline" onClick={() => void loadList()} type="button">
              Retry
            </button>
          </div>
        ) : pageData.data.items.length === 0 ? (
          <p className="mt-5 rounded-xl bg-stone-100 p-4 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">
            No {mode} match these filters.
          </p>
        ) : (
          <>
            <ul className="mt-5 divide-y divide-stone-200 dark:divide-stone-700">
              {mode === "bookings" &&
                bookings.kind === "ready" &&
                bookings.data.items.map((booking) => (
                  <li
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                    key={booking.id}
                  >
                    <div>
                      <p className="font-semibold">
                        {booking.service.title} · {humanize(booking.status)}
                      </p>
                      <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                        Requested {date(booking.requestedStartAt)} · {booking.participantCount}{" "}
                        participants ·{" "}
                        {booking.agreedTotal
                          ? `Agreed KES ${booking.agreedTotal}`
                          : "No agreed amount"}
                      </p>
                      <p className="text-xs text-stone-500">Booking {booking.id}</p>
                    </div>
                    <button
                      className="w-fit rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold dark:border-stone-600"
                      onClick={() => void openDetail(booking.id)}
                      type="button"
                    >
                      {selectedId === booking.id ? "Refreshing detail…" : "View details"}
                    </button>
                  </li>
                ))}
              {mode === "payments" &&
                payments.kind === "ready" &&
                payments.data.items.map((payment) => (
                  <li
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                    key={payment.id}
                  >
                    <div>
                      <p className="font-semibold">
                        {payment.booking.serviceTitle} · {humanize(payment.status)}
                      </p>
                      <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                        KES {payment.amount} ·{" "}
                        {payment.provider === "LOCAL_MOCK" ? "Local simulation" : payment.provider}
                      </p>
                      <p className="text-xs text-stone-500">
                        Payment {payment.id} · Booking {payment.booking.id}
                      </p>
                    </div>
                    <button
                      className="w-fit rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold dark:border-stone-600"
                      onClick={() => void openDetail(payment.id)}
                      type="button"
                    >
                      {selectedId === payment.id ? "Refreshing detail…" : "View details"}
                    </button>
                  </li>
                ))}
            </ul>
            <div className="mt-4 flex items-center justify-between text-sm">
              <span>
                {pageData.data.pagination.totalItems} records · page {page} of{" "}
                {Math.max(1, pageData.data.pagination.totalPages)}
              </span>
              <div className="flex gap-2">
                <button
                  className="rounded-lg border px-3 py-2 disabled:opacity-40 dark:border-stone-600"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                  type="button"
                >
                  Previous
                </button>
                <button
                  className="rounded-lg border px-3 py-2 disabled:opacity-40 dark:border-stone-600"
                  disabled={page >= pageData.data.pagination.totalPages}
                  onClick={() => setPage(page + 1)}
                  type="button"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      {detail && (
        <section
          className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-700 dark:bg-stone-900"
          aria-live="polite"
          aria-label={`${mode} detail`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Record detail</h2>
            <button
              className="rounded-lg border px-3 py-2 text-sm dark:border-stone-600"
              type="button"
              onClick={() => {
                setDetail(null);
                setSelectedId("");
              }}
            >
              Close
            </button>
          </div>
          {detail.kind === "loading" ? (
            <p role="status">Loading details…</p>
          ) : detail.kind === "error" ? (
            <p className="mt-3 text-red-800" role="alert">
              {detail.message}
              <button
                className="ml-3 underline"
                onClick={() => void openDetail(selectedId)}
                type="button"
              >
                Retry
              </button>
            </p>
          ) : mode === "bookings" ? (
            <BookingDetail detail={detail.data as AdminBookingDetail} />
          ) : (
            <PaymentDetail detail={detail.data as AdminPaymentDetail} />
          )}
        </section>
      )}
    </main>
  );
}

function BookingDetail({ detail }: { detail: AdminBookingDetail }) {
  return (
    <div className="mt-4 space-y-5">
      <dl className="grid gap-3 sm:grid-cols-2">
        <Field label="Status" value={humanize(detail.status)} />
        <Field label="Service" value={detail.service.title} />
        <Field label="Tourist ID" value={detail.touristUserId} />
        <Field label="Guide ID" value={detail.guideUserId} />
        <Field label="Requested" value={date(detail.request.startAt)} />
        <Field label="Participants" value={String(detail.request.participantCount)} />
        <Field
          label="Price snapshot"
          value={detail.snapshot.price ? `KES ${detail.snapshot.price}` : "No listed price"}
        />
        <Field
          label="Confirmed at"
          value={detail.confirmedAt ? date(detail.confirmedAt) : "Not confirmed"}
        />
      </dl>
      <History
        title="Booking status history"
        items={detail.events.map((event) => ({
          label: `${event.eventType} · ${event.fromStatus ?? "—"} → ${event.toStatus}`,
          actor: event.actorType,
          at: event.createdAt,
        }))}
      />
      {detail.payment && <PaymentDetailBlock payment={detail.payment} />}
    </div>
  );
}
function PaymentDetail({ detail }: { detail: AdminPaymentDetail }) {
  return (
    <div className="mt-4 space-y-5">
      <dl className="grid gap-3 sm:grid-cols-2">
        <Field label="Status" value={humanize(detail.status)} />
        <Field
          label="Provider"
          value={detail.provider === "LOCAL_MOCK" ? "Local simulation" : detail.provider}
        />
        <Field label="Amount" value={`KES ${detail.amount}`} />
        <Field label="Booking" value={detail.booking.id} />
        <Field label="Service" value={detail.booking.serviceTitle} />
        <Field label="Current attempt" value={String(detail.currentAttemptNumber)} />
      </dl>
      <PaymentDetailBlock payment={detail} />
    </div>
  );
}
function PaymentDetailBlock({
  payment,
}: {
  payment: NonNullable<AdminBookingDetail["payment"]> | AdminPaymentDetail;
}) {
  return (
    <>
      <History
        title="Payment status history"
        items={payment.events.map((event) => ({
          label: `${event.eventType}${event.paymentStatusTo ? ` · ${event.paymentStatusFrom ?? "—"} → ${event.paymentStatusTo}` : ""}${event.bookingStatusTo ? ` · booking ${event.bookingStatusFrom ?? "—"} → ${event.bookingStatusTo}` : ""}`,
          actor: event.actorType,
          at: event.createdAt,
        }))}
      />
      <section>
        <h3 className="font-bold">Attempts</h3>
        {payment.attempts.length ? (
          <ul className="mt-2 space-y-2">
            {payment.attempts.map((attempt) => (
              <li
                className="rounded-xl border border-stone-200 p-3 text-sm dark:border-stone-700"
                key={attempt.attemptNumber}
              >
                Attempt {attempt.attemptNumber} · {humanize(attempt.status)} · KES {attempt.amount}{" "}
                · {date(attempt.initiatedAt)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-stone-600">No payment attempts.</p>
        )}
      </section>
    </>
  );
}
function History({
  title,
  items,
}: {
  title: string;
  items: Array<{ label: string; actor: string; at: string }>;
}) {
  return (
    <section>
      <h3 className="font-bold">{title}</h3>
      {items.length ? (
        <ol className="mt-2 space-y-2">
          {items.map((item, index) => (
            <li
              key={`${item.at}-${index}`}
              className="rounded-xl border border-stone-200 p-3 text-sm dark:border-stone-700"
            >
              <p className="font-semibold">{item.label}</p>
              <p className="mt-1 text-xs text-stone-600 dark:text-stone-300">
                {date(item.at)} · {item.actor}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-sm text-stone-600">No recorded events.</p>
      )}
    </section>
  );
}
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800">
      <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">{label}</dt>
      <dd className="mt-1 break-words text-sm">{value}</dd>
    </div>
  );
}
