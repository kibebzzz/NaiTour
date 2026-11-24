import type { PublicGuide } from "./guides.ts";

export type PublicGuideService = {
  id: string;
  title: string;
  description: string;
  serviceArea: string | null;
  durationMinutes: number | null;
  price: string | null;
  currency: "KES";
  languages: string[];
  availabilityDescription: string | null;
  attraction: null | { id: string; slug: string; name: string };
  guide: PublicGuide;
};

export type PublicGuideServiceFilters = {
  q?: string;
  language?: string;
  serviceArea?: string;
  attraction?: string;
  attractionId?: string;
  categoryId?: string;
  guideId?: string;
  sort?: "title" | "price-asc" | "price-desc" | "duration-asc";
  page?: number;
  pageSize?: number;
};

export type PublicGuideServicePage = {
  services: PublicGuideService[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
};

export class PublicGuideServiceApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function parseGuide(value: unknown): PublicGuide | null {
  if (
    !isRecord(value) ||
    !isUuid(value.id) ||
    typeof value.displayName !== "string" ||
    (typeof value.bio !== "string" && value.bio !== null) ||
    !isStringArray(value.languages) ||
    !isStringArray(value.guidingSpecializations) ||
    !isStringArray(value.serviceAreas) ||
    (typeof value.experienceSummary !== "string" && value.experienceSummary !== null) ||
    value.isVerified !== true
  ) {
    return null;
  }
  const expectedPhotoPath = `/api/v1/guides/${encodeURIComponent(value.id)}/profile-photo`;
  return {
    id: value.id,
    displayName: value.displayName,
    bio: value.bio,
    languages: value.languages,
    guidingSpecializations: value.guidingSpecializations,
    serviceAreas: value.serviceAreas,
    experienceSummary: value.experienceSummary,
    isVerified: true,
    profilePhotoUrl: value.profilePhotoUrl === expectedPhotoPath ? expectedPhotoPath : null,
  };
}

function parseAttraction(value: unknown): PublicGuideService["attraction"] | undefined {
  if (value === null) return null;
  if (
    !isRecord(value) ||
    !isUuid(value.id) ||
    typeof value.slug !== "string" ||
    typeof value.name !== "string"
  ) {
    return undefined;
  }
  return { id: value.id, slug: value.slug, name: value.name };
}

function parseService(value: unknown): PublicGuideService | null {
  if (
    !isRecord(value) ||
    !isUuid(value.id) ||
    typeof value.title !== "string" ||
    typeof value.description !== "string" ||
    (typeof value.serviceArea !== "string" && value.serviceArea !== null) ||
    (typeof value.durationMinutes !== "number" && value.durationMinutes !== null) ||
    (value.durationMinutes !== null &&
      (!Number.isInteger(value.durationMinutes) || value.durationMinutes < 1)) ||
    (typeof value.price !== "string" && value.price !== null) ||
    (typeof value.price === "string" && !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value.price)) ||
    value.currency !== "KES" ||
    !isStringArray(value.languages) ||
    (typeof value.availabilityDescription !== "string" && value.availabilityDescription !== null)
  ) {
    return null;
  }
  const attraction = parseAttraction(value.attraction);
  const guide = parseGuide(value.guide);
  if (attraction === undefined || guide === null) return null;
  return {
    id: value.id,
    title: value.title,
    description: value.description,
    serviceArea: value.serviceArea,
    durationMinutes: value.durationMinutes,
    price: value.price,
    currency: "KES",
    languages: value.languages,
    availabilityDescription: value.availabilityDescription,
    attraction,
    guide,
  };
}

function parsePagination(value: unknown): PublicGuideServicePage["pagination"] | null {
  if (!isRecord(value)) return null;
  const { page, pageSize, totalItems, totalPages } = value;
  if (
    !Number.isInteger(page) ||
    (page as number) < 1 ||
    !Number.isInteger(pageSize) ||
    (pageSize as number) < 1 ||
    (pageSize as number) > 50 ||
    !Number.isInteger(totalItems) ||
    (totalItems as number) < 0 ||
    !Number.isInteger(totalPages) ||
    (totalPages as number) < 0
  ) {
    return null;
  }
  return {
    page: page as number,
    pageSize: pageSize as number,
    totalItems: totalItems as number,
    totalPages: totalPages as number,
  };
}

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
  } catch {
    if (signal?.aborted) throw new DOMException("The request was aborted.", "AbortError");
    throw new PublicGuideServiceApiError(
      "We could not reach NaiTour. Check your connection and retry.",
      0,
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new PublicGuideServiceApiError(
      response.status === 404
        ? "This guide service is not available."
        : "We could not load guide services. Please try again.",
      response.status,
    );
  }
  return payload;
}

export function buildPublicGuideServiceQuery(filters: PublicGuideServiceFilters = {}) {
  const params = new URLSearchParams();
  params.set("page", String(filters.page ?? 1));
  params.set("pageSize", String(filters.pageSize ?? 12));
  params.set("sort", filters.sort ?? "title");
  for (const key of [
    "q",
    "language",
    "serviceArea",
    "attraction",
    "attractionId",
    "categoryId",
    "guideId",
  ] as const) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  return params;
}

export function parsePublicGuideServiceFilters(search: string): PublicGuideServiceFilters {
  const params = new URLSearchParams(search);
  const rawPage = Number(params.get("page") ?? 1);
  const rawPageSize = Number(params.get("pageSize") ?? 12);
  const sort = params.get("sort");
  return {
    q: params.get("q") ?? undefined,
    language: params.get("language") ?? undefined,
    serviceArea: params.get("serviceArea") ?? undefined,
    attraction: params.get("attraction") ?? undefined,
    attractionId: isUuid(params.get("attractionId")) ? params.get("attractionId")! : undefined,
    categoryId: isUuid(params.get("categoryId")) ? params.get("categoryId")! : undefined,
    guideId: isUuid(params.get("guideId")) ? params.get("guideId")! : undefined,
    sort: sort === "price-asc" || sort === "price-desc" || sort === "duration-asc" ? sort : "title",
    page: Number.isSafeInteger(rawPage) && rawPage >= 1 && rawPage <= 10_000 ? rawPage : 1,
    pageSize:
      Number.isSafeInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 50 ? rawPageSize : 12,
  };
}

export async function fetchPublicGuideServices(
  filters: PublicGuideServiceFilters = {},
  signal?: AbortSignal,
): Promise<PublicGuideServicePage> {
  const params = buildPublicGuideServiceQuery(filters);
  const payload = await getJson(`/api/v1/guide-services?${params.toString()}`, signal);
  if (!isRecord(payload) || !Array.isArray(payload.services)) {
    throw new PublicGuideServiceApiError(
      "NaiTour returned an unexpected service list response.",
      502,
    );
  }
  const pagination = parsePagination(payload.pagination);
  const services = payload.services.map(parseService);
  if (!pagination || services.some((service) => service === null)) {
    throw new PublicGuideServiceApiError(
      "NaiTour returned incomplete public service information.",
      502,
    );
  }
  return { services: services as PublicGuideService[], pagination };
}

export async function fetchPublicGuideService(
  serviceId: string,
  signal?: AbortSignal,
): Promise<PublicGuideService> {
  const payload = await getJson(`/api/v1/guide-services/${encodeURIComponent(serviceId)}`, signal);
  if (!isRecord(payload)) {
    throw new PublicGuideServiceApiError("NaiTour returned an unexpected service response.", 502);
  }
  const service = parseService(payload.service);
  if (!service) throw new PublicGuideServiceApiError("This guide service is not available.", 404);
  return service;
}

export function formatPublicServicePrice(price: string | null, currency = "KES") {
  if (price === null) return "Price not listed";
  const amount = Number(price);
  if (!Number.isFinite(amount)) return "Price not listed";
  if (amount === 0) return "Free";
  return `${currency} ${new Intl.NumberFormat("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}
