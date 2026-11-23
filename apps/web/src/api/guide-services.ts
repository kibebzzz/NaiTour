import { authenticatedFetch } from "./session.ts";

export type GuideServiceStatus =
  "DRAFT" | "PENDING" | "PUBLISHED" | "REJECTED" | "SUSPENDED" | "ARCHIVED";

export type GuideServiceFields = {
  title: string;
  description: string;
  serviceArea: string | null;
  attractionId: string | null;
  durationMinutes: number | null;
  price: string | null;
  languages: string[];
  availabilityDescription: string | null;
};

export type GuideService = GuideServiceFields & {
  id: string;
  attraction: { id: string; slug: string; name: string } | null;
  currency: "KES";
  status: GuideServiceStatus;
  revision: number;
  submittedRevision: number | null;
  submittedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  history?: Array<{
    serviceRevision: number;
    eventType: string;
    fromStatus: GuideServiceStatus | null;
    toStatus: GuideServiceStatus;
    feedback: string | null;
    createdAt: string;
  }>;
};

export type GuideServiceFilters = {
  page?: number;
  pageSize?: number;
  status?: GuideServiceStatus;
  q?: string;
};

export class GuideServiceApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Array<{ field: string; message: string }>;

  constructor(
    message: string,
    status: number,
    code: string,
    fields?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function serviceFrom(value: unknown): GuideService | null {
  if (!isRecord(value)) return null;
  const statuses: GuideServiceStatus[] = [
    "DRAFT",
    "PENDING",
    "PUBLISHED",
    "REJECTED",
    "SUSPENDED",
    "ARCHIVED",
  ];
  const attraction = value.attraction;
  const safeAttraction =
    attraction === null
      ? null
      : isRecord(attraction) &&
          typeof attraction.id === "string" &&
          typeof attraction.slug === "string" &&
          typeof attraction.name === "string"
        ? { id: attraction.id, slug: attraction.slug, name: attraction.name }
        : null;
  if (
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.description !== "string" ||
    (typeof value.serviceArea !== "string" && value.serviceArea !== null) ||
    (typeof value.attractionId !== "string" && value.attractionId !== null) ||
    (typeof value.durationMinutes !== "number" && value.durationMinutes !== null) ||
    (typeof value.price !== "string" && value.price !== null) ||
    !Array.isArray(value.languages) ||
    !value.languages.every((language) => typeof language === "string") ||
    (typeof value.availabilityDescription !== "string" && value.availabilityDescription !== null) ||
    value.currency !== "KES" ||
    !statuses.includes(value.status as GuideServiceStatus) ||
    typeof value.revision !== "number" ||
    (typeof value.submittedRevision !== "number" && value.submittedRevision !== null) ||
    (typeof value.submittedAt !== "string" && value.submittedAt !== null) ||
    (typeof value.publishedAt !== "string" && value.publishedAt !== null) ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string"
  ) {
    return null;
  }
  const result: GuideService = {
    id: value.id,
    title: value.title,
    description: value.description,
    serviceArea: value.serviceArea as string | null,
    attractionId: value.attractionId as string | null,
    attraction: safeAttraction,
    durationMinutes: value.durationMinutes as number | null,
    price: value.price as string | null,
    currency: "KES",
    languages: value.languages as string[],
    availabilityDescription: value.availabilityDescription as string | null,
    status: value.status as GuideServiceStatus,
    revision: value.revision,
    submittedRevision: value.submittedRevision as number | null,
    submittedAt: value.submittedAt as string | null,
    publishedAt: value.publishedAt as string | null,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
  if (Array.isArray(value.history)) {
    result.history = value.history.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const fromStatus = entry.fromStatus;
      if (
        typeof entry.serviceRevision !== "number" ||
        typeof entry.eventType !== "string" ||
        (fromStatus !== null && !statuses.includes(fromStatus as GuideServiceStatus)) ||
        !statuses.includes(entry.toStatus as GuideServiceStatus) ||
        (typeof entry.feedback !== "string" && entry.feedback !== null) ||
        typeof entry.createdAt !== "string"
      )
        return [];
      return [
        {
          serviceRevision: entry.serviceRevision,
          eventType: entry.eventType,
          fromStatus: fromStatus as GuideServiceStatus | null,
          toStatus: entry.toStatus as GuideServiceStatus,
          feedback: entry.feedback as string | null,
          createdAt: entry.createdAt,
        },
      ];
    });
  }
  return result;
}

export function buildGuideServiceQuery(filters: GuideServiceFilters = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  return query;
}

async function requestJson(path: string, init: RequestInit = {}) {
  const response = await authenticatedFetch(path, init);
  const payload: unknown = await response.json().catch(() => ({}));
  const body = isRecord(payload) ? payload : {};
  const apiError = isRecord(body.error) ? body.error : {};
  if (!response.ok) {
    throw new GuideServiceApiError(
      typeof apiError.message === "string"
        ? apiError.message
        : "We could not complete this service request.",
      response.status,
      typeof apiError.code === "string" ? apiError.code : "REQUEST_FAILED",
      Array.isArray(apiError.fields)
        ? apiError.fields.flatMap((item) =>
            isRecord(item) && typeof item.field === "string" && typeof item.message === "string"
              ? [{ field: item.field, message: item.message }]
              : [],
          )
        : undefined,
    );
  }
  return body;
}

function jsonInit(method: "POST" | "PATCH", body?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

function requireService(payload: Record<string, unknown>): GuideService {
  const service = serviceFrom(payload.service);
  if (!service)
    throw new GuideServiceApiError(
      "NaiTour returned an unexpected service response.",
      502,
      "INVALID_RESPONSE",
    );
  return service;
}

export async function fetchGuideServices(filters: GuideServiceFilters = {}) {
  const query = buildGuideServiceQuery(filters);
  const payload = await requestJson(`/api/v1/guide/services${query.size ? `?${query}` : ""}`);
  if (!Array.isArray(payload.services) || !isRecord(payload.pagination)) {
    throw new GuideServiceApiError(
      "NaiTour returned an unexpected service list.",
      502,
      "INVALID_RESPONSE",
    );
  }
  const services = payload.services.map(serviceFrom);
  if (services.some((service) => service === null)) {
    throw new GuideServiceApiError(
      "NaiTour returned an unexpected service item.",
      502,
      "INVALID_RESPONSE",
    );
  }
  const { page, pageSize, totalItems, totalPages } = payload.pagination;
  if (![page, pageSize, totalItems, totalPages].every((value) => typeof value === "number")) {
    throw new GuideServiceApiError(
      "NaiTour returned incomplete pagination details.",
      502,
      "INVALID_RESPONSE",
    );
  }
  return {
    services: services as GuideService[],
    pagination: {
      page: page as number,
      pageSize: pageSize as number,
      totalItems: totalItems as number,
      totalPages: totalPages as number,
    },
  };
}

export async function fetchGuideService(serviceId: string) {
  return requireService(
    await requestJson(`/api/v1/guide/services/${encodeURIComponent(serviceId)}`),
  );
}

export async function createGuideService(fields: GuideServiceFields) {
  return requireService(await requestJson("/api/v1/guide/services", jsonInit("POST", fields)));
}

export async function updateGuideService(serviceId: string, fields: Partial<GuideServiceFields>) {
  return requireService(
    await requestJson(
      `/api/v1/guide/services/${encodeURIComponent(serviceId)}`,
      jsonInit("PATCH", fields),
    ),
  );
}

export async function submitGuideService(serviceId: string) {
  return requireService(
    await requestJson(
      `/api/v1/guide/services/${encodeURIComponent(serviceId)}/submit`,
      jsonInit("POST"),
    ),
  );
}

export async function archiveGuideService(serviceId: string) {
  return requireService(
    await requestJson(
      `/api/v1/guide/services/${encodeURIComponent(serviceId)}/archive`,
      jsonInit("POST"),
    ),
  );
}
