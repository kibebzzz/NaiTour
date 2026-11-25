import { AuthRequestError, authenticatedFetch } from "./session.ts";

export type TouristGuideRequestStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED";
export type GuideContactVisibility = "PRIVATE" | "AFTER_ACCEPTANCE" | "PUBLIC";

export type RequestBusinessContact = {
  businessPhone: string | null;
  whatsappPhone: string | null;
  whatsappUrl: string | null;
};

export type TouristGuideRequest = {
  id: string;
  status: TouristGuideRequestStatus;
  message: string;
  preferredDate: string | null;
  service: { id: string | null; title: string; revision: number; serviceArea: string | null };
  guide: { id: string | null; displayName: string; isVerified: boolean };
  tourist?: { displayName: string };
  acceptedAt?: string;
  declinedAt?: string;
  cancelledAt?: string;
  cancellationMessage: string | null;
  events: Array<{
    type: "CREATED" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "CLARIFICATION_ADDED";
    fromStatus: TouristGuideRequestStatus | null;
    toStatus: TouristGuideRequestStatus;
    response: string | null;
    actor: "SYSTEM" | "TOURIST" | "GUIDE";
    createdAt: string;
  }>;
  businessContact: RequestBusinessContact | null;
  createdAt: string;
  updatedAt: string;
};

export type TouristGuideRequestPage = {
  requests: TouristGuideRequest[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
};

export type GuideBusinessContact = {
  businessPhone: string | null;
  whatsappPhone: string | null;
  sharingEnabled: boolean;
  visibility: GuideContactVisibility;
  updatedAt: string | null;
};

export class TouristGuideRequestApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "TouristGuideRequestApiError";
    this.status = status;
    this.code = code;
  }
}

type RecordValue = Record<string, unknown>;
const statuses: TouristGuideRequestStatus[] = ["PENDING", "ACCEPTED", "DECLINED", "CANCELLED"];
const eventTypes = ["CREATED", "ACCEPTED", "DECLINED", "CANCELLED", "CLARIFICATION_ADDED"] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const phone = /^\+[1-9]\d{7,14}$/;

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nullableString(value: unknown): value is string | null {
  return typeof value === "string" || value === null;
}

function optionalPublicId(value: unknown): string | null {
  return typeof value === "string" && uuid.test(value) ? value : null;
}

function safeContact(value: unknown): RequestBusinessContact | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const businessPhone = value.businessPhone;
  const whatsappPhone = value.whatsappPhone;
  const whatsappUrl = value.whatsappUrl;
  const safePhone = (item: unknown) =>
    item === null || (typeof item === "string" && phone.test(item));
  if (!safePhone(businessPhone) || !safePhone(whatsappPhone)) return undefined;
  let safeWhatsappUrl: string | null = null;
  if (whatsappUrl !== null) {
    if (typeof whatsappUrl !== "string") return undefined;
    try {
      const parsed = new URL(whatsappUrl);
      if (
        parsed.protocol !== "https:" ||
        parsed.hostname !== "wa.me" ||
        parsed.username ||
        parsed.password ||
        parsed.search ||
        parsed.hash ||
        !/^\d{8,15}$/.test(parsed.pathname.slice(1))
      )
        return undefined;
      safeWhatsappUrl = parsed.toString();
    } catch {
      return undefined;
    }
  }
  return {
    businessPhone: businessPhone as string | null,
    whatsappPhone: whatsappPhone as string | null,
    whatsappUrl: safeWhatsappUrl,
  };
}

function parseEvent(value: unknown): TouristGuideRequest["events"][number] | null {
  if (!isRecord(value)) return null;
  if (
    !eventTypes.includes(value.type as (typeof eventTypes)[number]) ||
    (value.fromStatus !== null &&
      !statuses.includes(value.fromStatus as TouristGuideRequestStatus)) ||
    !statuses.includes(value.toStatus as TouristGuideRequestStatus) ||
    !nullableString(value.response) ||
    !["SYSTEM", "TOURIST", "GUIDE"].includes(value.actor as string) ||
    typeof value.createdAt !== "string"
  )
    return null;
  return {
    type: value.type as TouristGuideRequest["events"][number]["type"],
    fromStatus: value.fromStatus as TouristGuideRequestStatus | null,
    toStatus: value.toStatus as TouristGuideRequestStatus,
    response: value.response,
    actor: value.actor as "SYSTEM" | "TOURIST" | "GUIDE",
    createdAt: value.createdAt,
  };
}

function parseRequest(value: unknown): TouristGuideRequest | null {
  if (!isRecord(value) || !isRecord(value.service) || !isRecord(value.guide)) return null;
  const service = value.service;
  const guide = value.guide;
  const serviceId = optionalPublicId(service.id);
  const guideId = optionalPublicId(guide.id);
  const contact = safeContact(value.businessContact);
  if (
    typeof value.id !== "string" ||
    !uuid.test(value.id) ||
    !statuses.includes(value.status as TouristGuideRequestStatus) ||
    typeof value.message !== "string" ||
    !nullableString(value.preferredDate) ||
    typeof service.title !== "string" ||
    typeof service.revision !== "number" ||
    !Number.isInteger(service.revision) ||
    !nullableString(service.serviceArea) ||
    typeof guide.displayName !== "string" ||
    typeof guide.isVerified !== "boolean" ||
    (value.tourist !== undefined &&
      (!isRecord(value.tourist) || typeof value.tourist.displayName !== "string")) ||
    (value.acceptedAt !== undefined && typeof value.acceptedAt !== "string") ||
    (value.declinedAt !== undefined && typeof value.declinedAt !== "string") ||
    (value.cancelledAt !== undefined && typeof value.cancelledAt !== "string") ||
    !nullableString(value.cancellationMessage) ||
    !Array.isArray(value.events) ||
    value.events.some((event) => parseEvent(event) === null) ||
    contact === undefined ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string"
  )
    return null;
  return {
    id: value.id,
    status: value.status as TouristGuideRequestStatus,
    message: value.message,
    preferredDate: value.preferredDate,
    service: {
      id: serviceId,
      title: service.title,
      revision: service.revision,
      serviceArea: service.serviceArea,
    },
    guide: { id: guideId, displayName: guide.displayName, isVerified: guide.isVerified },
    ...(isRecord(value.tourist)
      ? { tourist: { displayName: value.tourist.displayName as string } }
      : {}),
    ...(typeof value.acceptedAt === "string" ? { acceptedAt: value.acceptedAt } : {}),
    ...(typeof value.declinedAt === "string" ? { declinedAt: value.declinedAt } : {}),
    ...(typeof value.cancelledAt === "string" ? { cancelledAt: value.cancelledAt } : {}),
    cancellationMessage: value.cancellationMessage,
    events: value.events.map((event) => parseEvent(event)!),
    businessContact: contact,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function parseContact(value: unknown): GuideBusinessContact | null {
  if (!isRecord(value)) return null;
  if (
    !nullableString(value.businessPhone) ||
    (value.businessPhone !== null && !phone.test(value.businessPhone)) ||
    !nullableString(value.whatsappPhone) ||
    (value.whatsappPhone !== null && !phone.test(value.whatsappPhone)) ||
    typeof value.sharingEnabled !== "boolean" ||
    !["PRIVATE", "AFTER_ACCEPTANCE", "PUBLIC"].includes(value.visibility as string) ||
    !nullableString(value.updatedAt)
  )
    return null;
  return {
    businessPhone: value.businessPhone,
    whatsappPhone: value.whatsappPhone,
    sharingEnabled: value.sharingEnabled,
    visibility: value.visibility as GuideContactVisibility,
    updatedAt: value.updatedAt,
  };
}

async function requestJson(path: string, init: RequestInit = {}): Promise<RecordValue> {
  let response: Response;
  try {
    response = await authenticatedFetch(path, init);
  } catch (cause) {
    if (cause instanceof TouristGuideRequestApiError || cause instanceof AuthRequestError)
      throw cause;
    throw new TouristGuideRequestApiError(
      "We could not reach NaiTour. Check your connection and retry.",
      0,
      "NETWORK_ERROR",
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    throw new TouristGuideRequestApiError(
      typeof error.message === "string" ? error.message : "We could not complete this request.",
      response.status,
      typeof error.code === "string" ? error.code : "REQUEST_FAILED",
    );
  }
  if (!isRecord(payload))
    throw new TouristGuideRequestApiError(
      "NaiTour returned an invalid response.",
      502,
      "INVALID_RESPONSE",
    );
  return payload;
}

export function buildRequestQuery(
  filters: { page?: number; pageSize?: number; status?: TouristGuideRequestStatus } = {},
) {
  const query = new URLSearchParams({
    page: String(filters.page ?? 1),
    pageSize: String(filters.pageSize ?? 20),
  });
  if (filters.status) query.set("status", filters.status);
  return query;
}

function requireRequest(payload: RecordValue) {
  const request = parseRequest(payload.request);
  if (!request)
    throw new TouristGuideRequestApiError(
      "NaiTour returned an unexpected request.",
      502,
      "INVALID_RESPONSE",
    );
  return request;
}

function parsePage(payload: RecordValue): TouristGuideRequestPage {
  if (!Array.isArray(payload.requests) || !isRecord(payload.pagination))
    throw new TouristGuideRequestApiError(
      "NaiTour returned an unexpected request list.",
      502,
      "INVALID_RESPONSE",
    );
  const requests = payload.requests.map(parseRequest);
  const pagination = payload.pagination;
  if (
    requests.some((request) => request === null) ||
    ![pagination.page, pagination.pageSize, pagination.totalItems, pagination.totalPages].every(
      (value) => typeof value === "number" && Number.isInteger(value) && value >= 0,
    ) ||
    typeof pagination.page !== "number" ||
    pagination.page < 1 ||
    typeof pagination.pageSize !== "number" ||
    pagination.pageSize < 1 ||
    pagination.pageSize > 50
  )
    throw new TouristGuideRequestApiError(
      "NaiTour returned incomplete request list data.",
      502,
      "INVALID_RESPONSE",
    );
  return {
    requests: requests as TouristGuideRequest[],
    pagination: {
      page: pagination.page as number,
      pageSize: pagination.pageSize as number,
      totalItems: pagination.totalItems as number,
      totalPages: pagination.totalPages as number,
    },
  };
}

function jsonPost(body?: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  };
}

export async function fetchTouristRequests(
  filters: { page?: number; pageSize?: number; status?: TouristGuideRequestStatus } = {},
) {
  return parsePage(await requestJson(`/api/v1/tourist/requests?${buildRequestQuery(filters)}`));
}

export async function fetchTouristRequest(requestId: string) {
  return requireRequest(
    await requestJson(`/api/v1/tourist/requests/${encodeURIComponent(requestId)}`),
  );
}

export async function createTouristRequest(input: {
  serviceId: string;
  message: string;
  preferredDate?: string;
}) {
  return requireRequest(await requestJson("/api/v1/tourist/requests", jsonPost(input)));
}

export async function cancelTouristRequest(requestId: string) {
  return requireRequest(
    await requestJson(
      `/api/v1/tourist/requests/${encodeURIComponent(requestId)}/cancel`,
      jsonPost(),
    ),
  );
}

export async function fetchGuideRequests(
  filters: { page?: number; pageSize?: number; status?: TouristGuideRequestStatus } = {},
) {
  return parsePage(await requestJson(`/api/v1/guide/requests?${buildRequestQuery(filters)}`));
}

export async function fetchGuideRequest(requestId: string) {
  return requireRequest(
    await requestJson(`/api/v1/guide/requests/${encodeURIComponent(requestId)}`),
  );
}

export async function decideGuideRequest(
  requestId: string,
  decision: "accept" | "decline",
  response: string,
) {
  return requireRequest(
    await requestJson(
      `/api/v1/guide/requests/${encodeURIComponent(requestId)}/${decision}`,
      jsonPost({ response }),
    ),
  );
}

export async function clarifyGuideRequest(requestId: string, message: string) {
  return requireRequest(
    await requestJson(
      `/api/v1/guide/requests/${encodeURIComponent(requestId)}/clarification`,
      jsonPost({ message }),
    ),
  );
}

export async function fetchGuideBusinessContact(): Promise<GuideBusinessContact> {
  const contact = parseContact((await requestJson("/api/v1/guide/business-contact")).contact);
  if (!contact)
    throw new TouristGuideRequestApiError(
      "NaiTour returned invalid contact settings.",
      502,
      "INVALID_RESPONSE",
    );
  return contact;
}

export async function updateGuideBusinessContact(
  input: Partial<Omit<GuideBusinessContact, "updatedAt">>,
) {
  const response = await requestJson("/api/v1/guide/business-contact", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const contact = parseContact(response.contact);
  if (!contact)
    throw new TouristGuideRequestApiError(
      "NaiTour returned invalid contact settings.",
      502,
      "INVALID_RESPONSE",
    );
  return contact;
}
