import { AuthRequestError, authenticatedFetch } from "./session.ts";

export const bookingStatusKeys = [
  "PENDING_GUIDE",
  "AWAITING_TOURIST_CONFIRMATION",
  "AWAITING_PAYMENT",
  "CONFIRMED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
  "BLOCKED",
] as const;

export const paymentStatusKeys = [
  "PENDING",
  "SUCCEEDED",
  "FAILED",
  "TIMED_OUT",
  "REQUIRES_REVIEW",
] as const;

export type AdminOverview = {
  generatedAt: string;
  metrics: {
    pendingGuideApplications: number;
    pendingGuideServices: number;
    verifiedGuides: number;
    publishedAttractions: number;
    publishedActivities: number;
    activeUsers: number;
  };
  bookingsByStatus: Record<(typeof bookingStatusKeys)[number], number>;
  paymentsByStatus: Record<(typeof paymentStatusKeys)[number], number>;
};

export class AdminOverviewApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AdminOverviewApiError";
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function parseStatusCounts<const T extends readonly string[]>(
  value: unknown,
  statuses: T,
): Record<T[number], number> | null {
  if (!isRecord(value) || !hasExactKeys(value, statuses)) return null;
  if (
    !statuses.every(
      (status) => Number.isSafeInteger(value[status]) && (value[status] as number) >= 0,
    )
  )
    return null;
  return Object.fromEntries(statuses.map((status) => [status, value[status]])) as Record<
    T[number],
    number
  >;
}

function parseAdminOverview(value: unknown): AdminOverview | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["generatedAt", "metrics", "bookingsByStatus", "paymentsByStatus"])
  )
    return null;
  if (typeof value.generatedAt !== "string" || Number.isNaN(Date.parse(value.generatedAt)))
    return null;
  if (
    !isRecord(value.metrics) ||
    !hasExactKeys(value.metrics, [
      "pendingGuideApplications",
      "pendingGuideServices",
      "verifiedGuides",
      "publishedAttractions",
      "publishedActivities",
      "activeUsers",
    ])
  )
    return null;
  const metricValues = Object.values(value.metrics);
  if (!metricValues.every((count) => Number.isSafeInteger(count) && (count as number) >= 0))
    return null;
  const bookingsByStatus = parseStatusCounts(value.bookingsByStatus, bookingStatusKeys);
  const paymentsByStatus = parseStatusCounts(value.paymentsByStatus, paymentStatusKeys);
  if (!bookingsByStatus || !paymentsByStatus) return null;

  return {
    generatedAt: value.generatedAt,
    metrics: value.metrics as AdminOverview["metrics"],
    bookingsByStatus,
    paymentsByStatus,
  };
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  let response: Response;
  try {
    response = await authenticatedFetch("/api/v1/admin/overview", {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    if (error instanceof AuthRequestError) {
      throw new AdminOverviewApiError(error.message, error.status);
    }
    throw new AdminOverviewApiError(
      "We could not reach the NaiTour API. Check your connection and retry.",
      0,
    );
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
        ? payload.error.message
        : "The administrator overview could not be loaded.";
    throw new AdminOverviewApiError(message, response.status);
  }

  if (!isRecord(payload)) {
    throw new AdminOverviewApiError("NaiTour returned an unexpected administrator overview.", 502);
  }
  const overview = parseAdminOverview(payload);
  if (!overview) {
    throw new AdminOverviewApiError("NaiTour returned an unexpected administrator overview.", 502);
  }
  return overview;
}
