import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AdminOperationsApiError,
  fetchAdminAuditEvents,
  fetchAdminUsers,
  setAdminUserActive,
  type AdminAuditEvent,
  type AdminPage,
  type AdminUser,
} from "../api/admin-operations.ts";
import AdminWorkspaceNav from "../components/AdminWorkspaceNav.tsx";

type Props = { onNavigate: (path: string) => void };
type LoadState<T> =
  { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: T };
function errorMessage(error: unknown) {
  if (error instanceof AdminOperationsApiError && error.status === 401)
    return "Your administrator session expired. Sign in again to continue.";
  if (error instanceof AdminOperationsApiError && error.status === 403)
    return "This account cannot manage users.";
  return error instanceof Error ? error.message : "The request failed. Please retry.";
}
function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
        parsed,
      );
}

export default function AdminUsersPage({ onNavigate }: Props) {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [role, setRole] = useState("");
  const [active, setActive] = useState("");
  const [users, setUsers] = useState<LoadState<AdminPage<AdminUser>>>({ kind: "loading" });
  const [audit, setAudit] = useState<LoadState<AdminPage<AdminAuditEvent>>>({ kind: "loading" });
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadUsers = useCallback(async () => {
    setUsers({ kind: "loading" });
    try {
      setUsers({
        kind: "ready",
        data: await fetchAdminUsers({
          page,
          pageSize: 20,
          q: appliedQuery || undefined,
          role: role || undefined,
          active: active || undefined,
        }),
      });
    } catch (cause) {
      setUsers({ kind: "error", message: errorMessage(cause) });
    }
  }, [page, appliedQuery, role, active]);
  const loadAudit = useCallback(async () => {
    setAudit({ kind: "loading" });
    try {
      setAudit({ kind: "ready", data: await fetchAdminAuditEvents({ page: 1, pageSize: 10 }) });
    } catch (cause) {
      setAudit({ kind: "error", message: errorMessage(cause) });
    }
  }, []);
  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);
  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  function search(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }
  async function submitStatus(event: FormEvent) {
    event.preventDefault();
    if (!target || reason.trim().length < 10 || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await setAdminUserActive(target.id, !target.isActive, reason.trim());
      setTarget(null);
      setReason("");
      setNotice(`Account ${target.isActive ? "deactivated" : "activated"}.`);
      await Promise.all([loadUsers(), loadAudit()]);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-10">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-800">
        Administrator workspace
      </p>
      <h1 className="mt-2 text-3xl font-bold text-stone-900 dark:text-stone-100 sm:text-4xl">
        User management
      </h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600 dark:text-stone-300">
        Search accounts and change activation status with a recorded reason. Roles and administrator
        creation are not editable here.
      </p>
      <AdminWorkspaceNav activePath="/admin/users" onNavigate={onNavigate} />
      {notice && (
        <p
          className="mt-5 rounded-xl bg-teal-50 p-4 text-sm text-teal-900 dark:bg-teal-950 dark:text-teal-100"
          role="status"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950 dark:text-red-100"
          role="alert"
        >
          {error}
        </p>
      )}
      <section
        className="mt-7 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-700 dark:bg-stone-900 sm:p-6"
        aria-labelledby="accounts-title"
      >
        <h2 id="accounts-title" className="text-xl font-bold text-stone-900 dark:text-stone-100">
          Accounts
        </h2>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,1fr)_12rem_12rem_auto]"
          onSubmit={search}
        >
          <label className="text-sm font-semibold">
            Search accounts
            <input
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-normal dark:border-stone-600 dark:bg-stone-950 dark:text-stone-100"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={100}
              placeholder="Email, guide name or account ID"
            />
          </label>
          <label className="text-sm font-semibold">
            Role
            <select
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 dark:border-stone-600 dark:bg-stone-950 dark:text-stone-100"
              value={role}
              onChange={(event) => {
                setPage(1);
                setRole(event.target.value);
              }}
            >
              <option value="">All roles</option>
              <option>TOURIST</option>
              <option>GUIDE</option>
              <option>ADMIN</option>
            </select>
          </label>
          <label className="text-sm font-semibold">
            Account status
            <select
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 dark:border-stone-600 dark:bg-stone-950 dark:text-stone-100"
              value={active}
              onChange={(event) => {
                setPage(1);
                setActive(event.target.value);
              }}
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </label>
          <button
            className="self-end rounded-xl bg-teal-800 px-4 py-2.5 font-semibold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            type="submit"
          >
            Search
          </button>
        </form>
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          The API prevents self-deactivation and protects the last active administrator. Role
          changes and administrator creation are unavailable here.
        </p>
        {users.kind === "loading" ? (
          <p className="mt-5" role="status" aria-busy="true">
            Loading accounts…
          </p>
        ) : users.kind === "error" ? (
          <div className="mt-5 rounded-xl bg-red-50 p-4 dark:bg-red-950" role="alert">
            <p>{users.message}</p>
            <button className="mt-2 underline" type="button" onClick={() => void loadUsers()}>
              Retry
            </button>
          </div>
        ) : users.data.items.length === 0 ? (
          <p className="mt-5 rounded-xl bg-stone-100 p-4 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300">
            No accounts match these filters.
          </p>
        ) : (
          <>
            <ul className="mt-5 divide-y divide-stone-200 dark:divide-stone-700">
              {users.data.items.map((user) => (
                <li
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                  key={user.id}
                >
                  <div className="min-w-0">
                    <p className="break-all font-semibold text-stone-900 dark:text-stone-100">
                      {user.displayName || user.emailHint}
                    </p>
                    <p className="break-all text-sm text-stone-600 dark:text-stone-300">
                      {user.emailHint} · {user.role} · {user.isActive ? "Active" : "Inactive"}
                      {user.guideVerificationStatus
                        ? ` · Guide ${user.guideVerificationStatus}`
                        : ""}
                    </p>
                    <p className="mt-1 text-xs text-stone-500">
                      Created {date(user.createdAt)} · ID {user.id}
                    </p>
                  </div>
                  <button
                    className="w-fit rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50 dark:border-stone-600 dark:text-stone-100 dark:hover:bg-stone-800"
                    type="button"
                    onClick={() => {
                      setTarget(user);
                      setReason("");
                      setError("");
                    }}
                  >
                    {user.isActive ? "Deactivate" : "Activate"}
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-between text-sm">
              <span>
                {users.data.pagination.totalItems} accounts · page {users.data.pagination.page} of{" "}
                {Math.max(1, users.data.pagination.totalPages)}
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
                  disabled={page >= users.data.pagination.totalPages}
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
      {target && (
        <section
          className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-950"
          aria-labelledby="account-confirm-title"
        >
          <h2 id="account-confirm-title" className="font-bold text-amber-950 dark:text-amber-100">
            Confirm {target.isActive ? "deactivation" : "activation"}
          </h2>
          <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">
            {target.displayName || target.emailHint} ({target.role}). Deactivation revokes every
            active session. Reactivation does not restore revoked sessions.
          </p>
          <form className="mt-3 space-y-3" onSubmit={submitStatus}>
            <label className="block text-sm font-semibold">
              Required rationale
              <textarea
                className="mt-1.5 min-h-20 w-full rounded-xl border border-amber-400 bg-white px-3 py-2 font-normal dark:bg-stone-900"
                minLength={10}
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
              />
              <span className="mt-1 block text-xs font-normal">
                Keep the rationale factual and do not include contact information or identity
                details.
              </span>
            </label>
            <div className="flex gap-2">
              <button
                className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-50"
                disabled={busy || reason.trim().length < 10}
                type="submit"
              >
                {busy ? "Saving…" : `Confirm ${target.isActive ? "deactivation" : "activation"}`}
              </button>
              <button
                className="rounded-lg border px-4 py-2 dark:border-stone-600"
                onClick={() => setTarget(null)}
                type="button"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}
      <section
        className="mt-7 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-700 dark:bg-stone-900"
        aria-labelledby="audit-title"
      >
        <h2 id="audit-title" className="text-xl font-bold text-stone-900 dark:text-stone-100">
          Recent administrator audit events
        </h2>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
          Account status decisions and private evidence access are recorded. Evidence contents are
          never stored in this log.
        </p>
        {audit.kind === "loading" ? (
          <p className="mt-4" role="status">
            Loading audit events…
          </p>
        ) : audit.kind === "error" ? (
          <div role="alert" className="mt-4 text-sm">
            {audit.message}{" "}
            <button className="underline" onClick={() => void loadAudit()} type="button">
              Retry
            </button>
          </div>
        ) : audit.data.items.length === 0 ? (
          <p className="mt-4 text-sm text-stone-600 dark:text-stone-300">No audit events yet.</p>
        ) : (
          <ol className="mt-4 space-y-3">
            {audit.data.items.map((event) => (
              <li
                className="rounded-xl border border-stone-200 p-3 text-sm dark:border-stone-700"
                key={event.id}
              >
                <p className="font-semibold">
                  {event.action.replaceAll("_", " ")} · {event.targetType} · {event.targetId}
                </p>
                <p className="mt-1 text-xs text-stone-600 dark:text-stone-300">
                  {date(event.createdAt)} · actor {event.actorUserId}
                </p>
                {event.reason && <p className="mt-1 text-sm">Reason: {event.reason}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
