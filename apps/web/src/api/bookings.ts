import { AuthRequestError, authenticatedFetch } from "./session.ts";

export const bookingStatuses = [
  "PENDING_GUIDE",
  "AWAITING_TOURIST_CONFIRMATION",
  "AWAITING_PAYMENT",
  "CONFIRMED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
  "BLOCKED",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export const bookingEventTypes = [
  "CREATED",
  "GUIDE_PROPOSED",
  "GUIDE_DECLINED",
  "TOURIST_ACCEPTED_FREE",
  "TOURIST_ACCEPTED_PAID",
  "TOURIST_CANCELLED",
  "ELIGIBILITY_LOST",
  "EXPIRED",
] as const;
export type BookingEventType = (typeof bookingEventTypes)[number];

export type BookingEvent = {
  type: BookingEventType;
  actor: "TOURIST" | "GUIDE" | "SYSTEM";
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  termsVersion: number;
  createdAt: string;
};

export type Booking = {
  id: string;
  status: BookingStatus;
  requestedStartAt: string;
  requestedParticipantCount: number;
  service: {
    id: string;
    title: string;
    revision: number;
    serviceArea: string | null;
    listedPrice: string | null;
    currency: "KES";
  };
  guide?: { displayName: string };
  tourist?: { displayName: string };
  proposedTerms: {
    startAt: string;
    durationMinutes: number;
    totalAmount: string;
    participantCount: number;
    currency: "KES";
    termsVersion: number;
    expiresAt: string | null;
    accepted: boolean;
  } | null;
  confirmedAt: string | null;
  declinedAt: string | null;
  cancelledAt: string | null;
  blockedAt: string | null;
  notice: string | null;
  events: BookingEvent[];
  createdAt: string;
  updatedAt: string;
};

export type BookingPage = {
  bookings: Booking[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
};

export class BookingApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "BookingApiError";
    this.status = status;
    this.code = code;
  }
}

type RecordValue = Record<string, unknown>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const eventActors = ["TOURIST", "GUIDE", "SYSTEM"] as const;

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function parseEvent(value: unknown): BookingEvent | null {
  if (
    !isRecord(value) ||
    !bookingEventTypes.includes(value.type as BookingEventType) ||
    !eventActors.includes(value.actor as (typeof eventActors)[number]) ||
    (value.fromStatus !== null && !bookingStatuses.includes(value.fromStatus as BookingStatus)) ||
    !bookingStatuses.includes(value.toStatus as BookingStatus) ||
    typeof value.termsVersion !== "number" ||
    !Number.isInteger(value.termsVersion) ||
    !isIsoDate(value.createdAt)
  )
    return null;
  return {
    type: value.type as BookingEventType,
    actor: value.actor as BookingEvent["actor"],
    fromStatus: value.fromStatus as BookingStatus | null,
    toStatus: value.toStatus as BookingStatus,
    termsVersion: value.termsVersion,
    createdAt: value.createdAt,
  };
}

function parseBooking(value: unknown, viewer: "TOURIST" | "GUIDE"): Booking | null {
  if (!isRecord(value) || !isRecord(value.service)) return null;
  const service = value.service;
  if (
    typeof value.id !== "string" ||
    !uuid.test(value.id) ||
    !bookingStatuses.includes(value.status as BookingStatus) ||
    !isIsoDate(value.requestedStartAt) ||
    typeof value.requestedParticipantCount !== "number" ||
    !Number.isInteger(value.requestedParticipantCount) ||
    value.requestedParticipantCount < 1 ||
    value.requestedParticipantCount > 10 ||
    typeof service.id !== "string" ||
    !uuid.test(service.id) ||
    typeof service.title !== "string" ||
    typeof service.revision !== "number" ||
    !Number.isInteger(service.revision) ||
    !isNullableString(service.serviceArea) ||
    !isNullableString(service.listedPrice) ||
    service.currency !== "KES" ||
    (viewer === "TOURIST" &&
      (!isRecord(value.guide) || typeof value.guide.displayName !== "string")) ||
    (viewer === "GUIDE" &&
      (!isRecord(value.tourist) || typeof value.tourist.displayName !== "string")) ||
    (value.proposedTerms !== null && !isRecord(value.proposedTerms)) ||
    !isNullableString(value.confirmedAt) ||
    !isNullableString(value.declinedAt) ||
    !isNullableString(value.cancelledAt) ||
    !isNullableString(value.blockedAt) ||
    !isNullableString(value.notice) ||
    !Array.isArray(value.events) ||
    value.events.some((event) => parseEvent(event) === null) ||
    !isIsoDate(value.createdAt) ||
    !isIsoDate(value.updatedAt)
  )
    return null;

  let proposedTerms: Booking["proposedTerms"] = null;
  if (isRecord(value.proposedTerms)) {
    const terms = value.proposedTerms;
    if (
      !isIsoDate(terms.startAt) ||
      typeof terms.durationMinutes !== "number" ||
      !Number.isInteger(terms.durationMinutes) ||
      typeof terms.totalAmount !== "string" ||
      !/^\d{1,10}\.\d{2}$/.test(terms.totalAmount) ||
      typeof terms.participantCount !== "number" ||
      !Number.isInteger(terms.participantCount) ||
      terms.participantCount < 1 ||
      terms.participantCount > 10 ||
      terms.currency !== "KES" ||
      typeof terms.termsVersion !== "number" ||
      !Number.isInteger(terms.termsVersion) ||
      !isNullableString(terms.expiresAt) ||
      typeof terms.accepted !== "boolean"
    )
      return null;
    proposedTerms = {
      startAt: terms.startAt,
      durationMinutes: terms.durationMinutes,
      totalAmount: terms.totalAmount,
      participantCount: terms.participantCount,
      currency: "KES",
      termsVersion: terms.termsVersion,
      expiresAt: terms.expiresAt,
      accepted: terms.accepted,
    };
  }

  return {
    id: value.id,
    status: value.status as BookingStatus,
    requestedStartAt: value.requestedStartAt,
    requestedParticipantCount: value.requestedParticipantCount,
    service: {
      id: service.id,
      title: service.title,
      revision: service.revision,
      serviceArea: service.serviceArea,
      listedPrice: service.listedPrice,
      currency: "KES",
    },
    ...(isRecord(value.guide) && typeof value.guide.displayName === "string"
      ? { guide: { displayName: value.guide.displayName } }
      : {}),
    ...(isRecord(value.tourist) && typeof value.tourist.displayName === "string"
      ? { tourist: { displayName: value.tourist.displayName } }
      : {}),
    proposedTerms,
    confirmedAt: value.confirmedAt,
    declinedAt: value.declinedAt,
    cancelledAt: value.cancelledAt,
    blockedAt: value.blockedAt,
    notice: value.notice,
    events: value.events.map((event) => parseEvent(event)!),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

async function requestJson(path: string, init: RequestInit = {}): Promise<RecordValue> {
  let response: Response;
  try {
    response = await authenticatedFetch(path, init);
  } catch (cause) {
    if (cause instanceof AuthRequestError || cause instanceof BookingApiError) throw cause;
    throw new BookingApiError(
      "We could not reach NaiTour. Check your connection and retry.",
      0,
      "NETWORK_ERROR",
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    throw new BookingApiError(
      typeof error.message === "string"
        ? error.message
        : "We could not complete this booking action.",
      response.status,
      typeof error.code === "string" ? error.code : "BOOKING_REQUEST_FAILED",
    );
  }
  if (!isRecord(payload))
    throw new BookingApiError(
      "NaiTour returned an invalid booking response.",
      502,
      "INVALID_RESPONSE",
    );
  return payload;
}

export function buildBookingQuery(
  filters: { page?: number; pageSize?: number; status?: BookingStatus } = {},
) {
  const query = new URLSearchParams({
    page: String(Math.min(1000, Math.max(1, Math.trunc(filters.page ?? 1)))),
    pageSize: String(Math.min(50, Math.max(1, Math.trunc(filters.pageSize ?? 20)))),
  });
  if (filters.status) query.set("status", filters.status);
  return query;
}

function requireBooking(payload: RecordValue, viewer: "TOURIST" | "GUIDE"): Booking {
  const booking = parseBooking(payload.booking, viewer);
  if (!booking)
    throw new BookingApiError("NaiTour returned an unexpected booking.", 502, "INVALID_RESPONSE");
  return booking;
}

function parsePage(payload: RecordValue, viewer: "TOURIST" | "GUIDE"): BookingPage {
  if (!Array.isArray(payload.bookings) || !isRecord(payload.pagination))
    throw new BookingApiError(
      "NaiTour returned an unexpected booking list.",
      502,
      "INVALID_RESPONSE",
    );
  const bookings = payload.bookings.map((booking) => parseBooking(booking, viewer));
  const pagination = payload.pagination;
  if (
    bookings.some((booking) => booking === null) ||
    ![pagination.page, pagination.pageSize, pagination.totalItems, pagination.totalPages].every(
      (value) => typeof value === "number" && Number.isInteger(value) && value >= 0,
    ) ||
    typeof pagination.page !== "number" ||
    pagination.page < 1 ||
    typeof pagination.pageSize !== "number" ||
    pagination.pageSize < 1 ||
    pagination.pageSize > 50
  )
    throw new BookingApiError(
      "NaiTour returned incomplete booking list data.",
      502,
      "INVALID_RESPONSE",
    );
  return {
    bookings: bookings as Booking[],
    pagination: {
      page: pagination.page as number,
      pageSize: pagination.pageSize as number,
      totalItems: pagination.totalItems as number,
      totalPages: pagination.totalPages as number,
    },
  };
}

function jsonPost(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function fetchTouristBookings(
  filters: { page?: number; pageSize?: number; status?: BookingStatus } = {},
) {
  return parsePage(
    await requestJson(`/api/v1/tourist/bookings?${buildBookingQuery(filters)}`),
    "TOURIST",
  );
}

export async function fetchTouristBooking(bookingId: string) {
  return requireBooking(
    await requestJson(`/api/v1/tourist/bookings/${encodeURIComponent(bookingId)}`),
    "TOURIST",
  );
}

export async function createTouristBooking(input: {
  serviceId: string;
  idempotencyKey: string;
  requestedStartAt: string;
  participantCount: number;
  sourceRequestId?: string;
}) {
  const payload = await requestJson("/api/v1/tourist/bookings", jsonPost(input));
  if (typeof payload.replayed !== "boolean")
    throw new BookingApiError(
      "NaiTour returned an unexpected booking receipt.",
      502,
      "INVALID_RESPONSE",
    );
  return { booking: requireBooking(payload, "TOURIST"), replayed: payload.replayed };
}

export async function acceptTouristBookingProposal(bookingId: string, termsVersion: number) {
  return requireBooking(
    await requestJson(
      `/api/v1/tourist/bookings/${encodeURIComponent(bookingId)}/accept-proposal`,
      jsonPost({ termsVersion }),
    ),
    "TOURIST",
  );
}

export async function cancelTouristBooking(bookingId: string) {
  return requireBooking(
    await requestJson(
      `/api/v1/tourist/bookings/${encodeURIComponent(bookingId)}/cancel`,
      jsonPost({}),
    ),
    "TOURIST",
  );
}

export async function fetchGuideBookings(
  filters: { page?: number; pageSize?: number; status?: BookingStatus } = {},
) {
  return parsePage(
    await requestJson(`/api/v1/guide/bookings?${buildBookingQuery(filters)}`),
    "GUIDE",
  );
}

export async function fetchGuideBooking(bookingId: string) {
  return requireBooking(
    await requestJson(`/api/v1/guide/bookings/${encodeURIComponent(bookingId)}`),
    "GUIDE",
  );
}

export async function proposeGuideBooking(
  bookingId: string,
  input: {
    startAt: string;
    durationMinutes: number;
    totalAmount: string;
    participantCount: number;
  },
) {
  return requireBooking(
    await requestJson(
      `/api/v1/guide/bookings/${encodeURIComponent(bookingId)}/propose`,
      jsonPost(input),
    ),
    "GUIDE",
  );
}

export async function declineGuideBooking(bookingId: string) {
  return requireBooking(
    await requestJson(
      `/api/v1/guide/bookings/${encodeURIComponent(bookingId)}/decline`,
      jsonPost({}),
    ),
    "GUIDE",
  );
}
