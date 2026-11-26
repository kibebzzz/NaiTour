import { AuthRequestError, authenticatedFetch } from "./session.ts";

export type AdminUser = {
  id: string;
  emailHint: string;
  role: "TOURIST" | "GUIDE" | "ADMIN";
  isActive: boolean;
  displayName: string | null;
  guideVerificationStatus: string | null;
  createdAt: string;
  updatedAt: string;
};
export type AdminPage<T> = {
  items: T[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
};
export type AdminAuditEvent = {
  id: string;
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  createdAt: string;
};

export type AdminBooking = {
  id: string;
  touristUserId: string;
  guideUserId: string;
  serviceId: string;
  status: string;
  service: { id: string; title: string; currentStatus: string };
  requestedStartAt: string;
  participantCount: number;
  snapshotPrice: string | null;
  snapshotCurrency: string;
  agreedTotal: string | null;
  payment: { id: string; status: string } | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
};
export type AdminPayment = {
  id: string;
  booking: { id: string; status: string; serviceId: string; serviceTitle: string };
  status: string;
  provider: string;
  amount: string;
  currency: string;
  termsVersion: number;
  currentAttemptNumber: number;
  createdAt: string;
  updatedAt: string;
};
export type AdminBookingDetail = AdminBooking & {
  request: { startAt: string; participantCount: number };
  proposal: {
    startAt: string;
    durationMinutes: number | null;
    participantCount: number | null;
    total: string | null;
    termsVersion: number;
  } | null;
  snapshot: { price: string | null; currency: string };
  paymentConfirmedAt: string | null;
  events: Array<{
    eventType: string;
    actorType: string;
    fromStatus: string | null;
    toStatus: string;
    termsVersion: number;
    createdAt: string;
  }>;
  payment: null | {
    id: string;
    status: string;
    amount: string;
    currency: string;
    provider: string;
    termsVersion: number;
    attempts: Array<{
      attemptNumber: number;
      status: string;
      amount: string;
      currency: string;
      initiatedAt: string;
      completedAt: string | null;
    }>;
    events: Array<{
      eventType: string;
      actorType: string;
      paymentStatusFrom: string | null;
      paymentStatusTo: string | null;
      bookingStatusFrom: string | null;
      bookingStatusTo: string | null;
      createdAt: string;
    }>;
  };
};
export type AdminPaymentDetail = AdminPayment & {
  attempts: Array<{
    attemptNumber: number;
    status: string;
    amount: string;
    currency: string;
    initiatedAt: string;
    completedAt: string | null;
  }>;
  events: Array<{
    eventType: string;
    actorType: string;
    paymentStatusFrom: string | null;
    paymentStatusTo: string | null;
    bookingStatusFrom: string | null;
    bookingStatusTo: string | null;
    termsVersion: number;
    createdAt: string;
  }>;
};

export class AdminOperationsApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "AdminOperationsApiError";
    this.status = status;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function string(value: unknown): value is string {
  return typeof value === "string";
}
function parsePage<T>(value: unknown, parse: (item: unknown) => T): AdminPage<T> {
  const body = record(value);
  const pagination = record(body?.pagination);
  if (!body || !Array.isArray(body.items) || !pagination)
    throw new AdminOperationsApiError("NaiTour returned unexpected administrator records.", 502);
  const numbers = [
    pagination.page,
    pagination.pageSize,
    pagination.totalItems,
    pagination.totalPages,
  ];
  if (
    !numbers.every((n) => Number.isSafeInteger(n) && (n as number) >= 0) ||
    (numbers[0] as number) < 1 ||
    (numbers[1] as number) < 1
  )
    throw new AdminOperationsApiError("NaiTour returned unexpected pagination.", 502);
  return {
    items: body.items.map(parse),
    pagination: {
      page: pagination.page as number,
      pageSize: pagination.pageSize as number,
      totalItems: pagination.totalItems as number,
      totalPages: pagination.totalPages as number,
    },
  };
}
function requireString(value: unknown, message: string): string {
  if (!string(value)) throw new AdminOperationsApiError(message, 502);
  return value;
}
function parseUser(value: unknown): AdminUser {
  const item = record(value);
  if (!item) throw new AdminOperationsApiError("NaiTour returned unexpected account data.", 502);
  if (
    !(["TOURIST", "GUIDE", "ADMIN"] as unknown[]).includes(item.role) ||
    typeof item.isActive !== "boolean"
  )
    throw new AdminOperationsApiError("NaiTour returned unexpected account data.", 502);
  return {
    id: requireString(item.id, "NaiTour returned unexpected account data."),
    emailHint: requireString(item.emailHint, "NaiTour returned unexpected account data."),
    role: item.role as AdminUser["role"],
    isActive: item.isActive,
    displayName: string(item.displayName) ? item.displayName : null,
    guideVerificationStatus: string(item.guideVerificationStatus)
      ? item.guideVerificationStatus
      : null,
    createdAt: requireString(item.createdAt, "NaiTour returned unexpected account data."),
    updatedAt: requireString(item.updatedAt, "NaiTour returned unexpected account data."),
  };
}
function parseAudit(value: unknown): AdminAuditEvent {
  const item = record(value);
  if (!item) throw new AdminOperationsApiError("NaiTour returned unexpected audit data.", 502);
  return {
    id: requireString(item.id, "NaiTour returned unexpected audit data."),
    actorUserId: requireString(item.actorUserId, "NaiTour returned unexpected audit data."),
    action: requireString(item.action, "NaiTour returned unexpected audit data."),
    targetType: requireString(item.targetType, "NaiTour returned unexpected audit data."),
    targetId: requireString(item.targetId, "NaiTour returned unexpected audit data."),
    reason: string(item.reason) ? item.reason : null,
    createdAt: requireString(item.createdAt, "NaiTour returned unexpected audit data."),
  };
}
function parseBooking(value: unknown): AdminBooking {
  const item = record(value);
  const service = record(item?.service);
  const payment = item?.payment === null ? null : record(item?.payment);
  if (!item || !service || (item.payment !== null && !payment))
    throw new AdminOperationsApiError("NaiTour returned unexpected booking data.", 502);
  return {
    id: requireString(item.id, "NaiTour returned unexpected booking data."),
    touristUserId: requireString(item.touristUserId, "NaiTour returned unexpected booking data."),
    guideUserId: requireString(item.guideUserId, "NaiTour returned unexpected booking data."),
    serviceId: requireString(item.serviceId, "NaiTour returned unexpected booking data."),
    status: requireString(item.status, "NaiTour returned unexpected booking data."),
    service: {
      id: requireString(service.id, "NaiTour returned unexpected booking data."),
      title: requireString(service.title, "NaiTour returned unexpected booking data."),
      currentStatus: requireString(
        service.currentStatus,
        "NaiTour returned unexpected booking data.",
      ),
    },
    requestedStartAt: requireString(
      item.requestedStartAt,
      "NaiTour returned unexpected booking data.",
    ),
    participantCount: item.participantCount as number,
    snapshotPrice: string(item.snapshotPrice) ? item.snapshotPrice : null,
    snapshotCurrency: requireString(
      item.snapshotCurrency,
      "NaiTour returned unexpected booking data.",
    ),
    agreedTotal: string(item.agreedTotal) ? item.agreedTotal : null,
    payment: payment
      ? {
          id: requireString(payment.id, "NaiTour returned unexpected payment data."),
          status: requireString(payment.status, "NaiTour returned unexpected payment data."),
        }
      : null,
    createdAt: requireString(item.createdAt, "NaiTour returned unexpected booking data."),
    updatedAt: requireString(item.updatedAt, "NaiTour returned unexpected booking data."),
    confirmedAt: string(item.confirmedAt) ? item.confirmedAt : null,
  };
}
function parsePayment(value: unknown): AdminPayment {
  const item = record(value);
  const booking = record(item?.booking);
  if (!item || !booking)
    throw new AdminOperationsApiError("NaiTour returned unexpected payment data.", 502);
  return {
    id: requireString(item.id, "NaiTour returned unexpected payment data."),
    booking: {
      id: requireString(booking.id, "NaiTour returned unexpected payment data."),
      status: requireString(booking.status, "NaiTour returned unexpected payment data."),
      serviceId: requireString(booking.serviceId, "NaiTour returned unexpected payment data."),
      serviceTitle: requireString(
        booking.serviceTitle,
        "NaiTour returned unexpected payment data.",
      ),
    },
    status: requireString(item.status, "NaiTour returned unexpected payment data."),
    provider: requireString(item.provider, "NaiTour returned unexpected payment data."),
    amount: requireString(item.amount, "NaiTour returned unexpected payment data."),
    currency: requireString(item.currency, "NaiTour returned unexpected payment data."),
    termsVersion: item.termsVersion as number,
    currentAttemptNumber: item.currentAttemptNumber as number,
    createdAt: requireString(item.createdAt, "NaiTour returned unexpected payment data."),
    updatedAt: requireString(item.updatedAt, "NaiTour returned unexpected payment data."),
  };
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await authenticatedFetch(path, {
      ...init,
      cache: "no-store",
      headers: { Accept: "application/json", ...init?.headers },
    });
  } catch (error) {
    if (error instanceof AuthRequestError)
      throw new AdminOperationsApiError(error.message, error.status);
    throw new AdminOperationsApiError(
      "We could not reach the NaiTour API. Check your connection and retry.",
      0,
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const body = record(payload);
    const apiError = record(body?.error);
    throw new AdminOperationsApiError(
      string(apiError?.message) ? apiError.message : "The administrator request failed.",
      response.status,
    );
  }
  return payload;
}
function params(input: {
  page: number;
  pageSize: number;
  q?: string;
  status?: string;
  role?: string;
  active?: string;
}) {
  const result = new URLSearchParams({
    page: String(input.page),
    pageSize: String(input.pageSize),
  });
  for (const [key, value] of Object.entries(input))
    if (key !== "page" && key !== "pageSize" && typeof value === "string" && value)
      result.set(key, value);
  return result;
}
export async function fetchAdminUsers(input: {
  page: number;
  pageSize: number;
  q?: string;
  role?: string;
  active?: string;
}) {
  return parsePage(await request(`/api/v1/admin/users?${params(input)}`), parseUser);
}
export async function setAdminUserActive(userId: string, active: boolean, reason: string) {
  return request(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/${active ? "activate" : "deactivate"}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    },
  );
}
export async function fetchAdminAuditEvents(input: { page: number; pageSize: number }) {
  return parsePage(await request(`/api/v1/admin/audit-events?${params(input)}`), parseAudit);
}
export async function fetchAdminBookings(input: {
  page: number;
  pageSize: number;
  q?: string;
  status?: string;
}) {
  return parsePage(await request(`/api/v1/admin/bookings?${params(input)}`), parseBooking);
}
export async function fetchAdminPayments(input: {
  page: number;
  pageSize: number;
  q?: string;
  status?: string;
}) {
  return parsePage(await request(`/api/v1/admin/payments?${params(input)}`), parsePayment);
}
export async function fetchAdminBooking(id: string) {
  const payload = record(await request(`/api/v1/admin/bookings/${encodeURIComponent(id)}`));
  const value = record(payload?.booking);
  if (!value)
    throw new AdminOperationsApiError("NaiTour returned unexpected booking details.", 502);
  return value as unknown as AdminBookingDetail;
}
export async function fetchAdminPayment(id: string) {
  const payload = record(await request(`/api/v1/admin/payments/${encodeURIComponent(id)}`));
  const value = record(payload?.payment);
  if (!value)
    throw new AdminOperationsApiError("NaiTour returned unexpected payment details.", 502);
  return value as unknown as AdminPaymentDetail;
}
