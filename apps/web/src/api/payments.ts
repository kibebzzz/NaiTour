import { AuthRequestError, authenticatedFetch } from "./session.ts";

export const paymentStatuses = [
  "PENDING",
  "SUCCEEDED",
  "FAILED",
  "TIMED_OUT",
  "REQUIRES_REVIEW",
] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

const attemptStatuses = paymentStatuses;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const kesAmount = /^\d{1,10}\.\d{2}$/;
type RecordValue = Record<string, unknown>;

export type TouristPayment = {
  id: string;
  bookingId: string;
  status: PaymentStatus;
  amount: string;
  currency: "KES";
  termsVersion: number;
  currentAttemptNumber: number;
  mode: "SIMULATED";
  attempts: Array<{
    attemptNumber: number;
    status: PaymentStatus;
    amount: string;
    currency: "KES";
    termsVersion: number;
    initiatedAt: string;
    outcomeReceivedAt: string | null;
    completedAt: string | null;
  }>;
  createdAt: string;
  updatedAt: string;
};

export class PaymentApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "PaymentApiError";
    this.status = status;
    this.code = code;
  }
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableIsoDate(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && Number.isFinite(Date.parse(value)));
}

function parsePayment(value: unknown): TouristPayment | null {
  if (!isRecord(value) || !Array.isArray(value.attempts)) return null;
  if (
    typeof value.id !== "string" ||
    !uuid.test(value.id) ||
    typeof value.bookingId !== "string" ||
    !uuid.test(value.bookingId) ||
    !paymentStatuses.includes(value.status as PaymentStatus) ||
    typeof value.amount !== "string" ||
    !kesAmount.test(value.amount) ||
    value.currency !== "KES" ||
    !Number.isInteger(value.termsVersion) ||
    !Number.isInteger(value.currentAttemptNumber) ||
    (value.currentAttemptNumber as number) < 1 ||
    (value.currentAttemptNumber as number) > 3 ||
    value.mode !== "SIMULATED" ||
    value.attempts.length < 1 ||
    value.attempts.length > 3 ||
    typeof value.createdAt !== "string" ||
    !Number.isFinite(Date.parse(value.createdAt)) ||
    typeof value.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(value.updatedAt))
  )
    return null;

  const attempts: TouristPayment["attempts"] = [];
  for (const item of value.attempts) {
    if (
      !isRecord(item) ||
      !Number.isInteger(item.attemptNumber) ||
      (item.attemptNumber as number) < 1 ||
      (item.attemptNumber as number) > 3 ||
      !attemptStatuses.includes(item.status as PaymentStatus) ||
      typeof item.amount !== "string" ||
      !kesAmount.test(item.amount) ||
      item.currency !== "KES" ||
      !Number.isInteger(item.termsVersion) ||
      typeof item.initiatedAt !== "string" ||
      !Number.isFinite(Date.parse(item.initiatedAt)) ||
      !isNullableIsoDate(item.outcomeReceivedAt) ||
      !isNullableIsoDate(item.completedAt)
    )
      return null;
    attempts.push({
      attemptNumber: item.attemptNumber as number,
      status: item.status as PaymentStatus,
      amount: item.amount,
      currency: "KES",
      termsVersion: item.termsVersion as number,
      initiatedAt: item.initiatedAt,
      outcomeReceivedAt: item.outcomeReceivedAt,
      completedAt: item.completedAt,
    });
  }

  return {
    id: value.id,
    bookingId: value.bookingId,
    status: value.status as PaymentStatus,
    amount: value.amount,
    currency: "KES",
    termsVersion: value.termsVersion as number,
    currentAttemptNumber: value.currentAttemptNumber as number,
    mode: "SIMULATED",
    attempts,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

async function requestJson(path: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await authenticatedFetch(path, init);
  } catch (cause) {
    if (cause instanceof AuthRequestError || cause instanceof PaymentApiError) throw cause;
    throw new PaymentApiError(
      "We could not reach NaiTour. Check your connection and retry.",
      0,
      "NETWORK_ERROR",
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    throw new PaymentApiError(
      typeof error.message === "string" ? error.message : "We could not load payment status.",
      response.status,
      typeof error.code === "string" ? error.code : "PAYMENT_REQUEST_FAILED",
    );
  }
  if (!isRecord(payload) || !parsePayment(payload.payment))
    throw new PaymentApiError(
      "NaiTour returned an invalid payment response.",
      502,
      "INVALID_RESPONSE",
    );
  return parsePayment(payload.payment)!;
}

export async function initiateTouristPayment(bookingId: string, idempotencyKey: string) {
  const payload: unknown = await authenticatedFetch(
    `/api/v1/tourist/bookings/${encodeURIComponent(bookingId)}/payment`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey }),
    },
  )
    .then(async (response) => {
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const error = isRecord(body) && isRecord(body.error) ? body.error : {};
        throw new PaymentApiError(
          typeof error.message === "string"
            ? error.message
            : "We could not initiate the simulated payment.",
          response.status,
          typeof error.code === "string" ? error.code : "PAYMENT_REQUEST_FAILED",
        );
      }
      return body;
    })
    .catch((cause: unknown) => {
      if (cause instanceof AuthRequestError || cause instanceof PaymentApiError) throw cause;
      throw new PaymentApiError(
        "We could not reach NaiTour. Check your connection and retry.",
        0,
        "NETWORK_ERROR",
      );
    });
  if (!isRecord(payload) || typeof payload.replayed !== "boolean" || !parsePayment(payload.payment))
    throw new PaymentApiError(
      "NaiTour returned an invalid payment response.",
      502,
      "INVALID_RESPONSE",
    );
  return { payment: parsePayment(payload.payment)!, replayed: payload.replayed };
}

export function fetchTouristBookingPayment(bookingId: string) {
  return requestJson(`/api/v1/tourist/bookings/${encodeURIComponent(bookingId)}/payment`);
}

export function fetchTouristPayment(paymentId: string) {
  return requestJson(`/api/v1/tourist/payments/${encodeURIComponent(paymentId)}`);
}
