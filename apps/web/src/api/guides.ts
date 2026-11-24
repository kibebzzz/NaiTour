export type PublicGuide = {
  id: string;
  displayName: string;
  bio: string | null;
  languages: string[];
  guidingSpecializations: string[];
  serviceAreas: string[];
  experienceSummary: string | null;
  isVerified: true;
  profilePhotoUrl: string | null;
  businessContact?: {
    businessPhone: string | null;
    whatsappPhone: string | null;
    whatsappUrl: string | null;
  } | null;
};

export type PublicGuideFilters = {
  q?: string;
  language?: string;
  specialization?: string;
  serviceArea?: string;
  page?: number;
  pageSize?: number;
};

export type PublicGuidePage = {
  guides: PublicGuide[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
};

export class PublicGuideApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function parseGuide(value: unknown): PublicGuide | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.id) ||
    typeof value.displayName !== "string" ||
    (typeof value.bio !== "string" && value.bio !== null) ||
    !stringArray(value.languages) ||
    !stringArray(value.guidingSpecializations) ||
    !stringArray(value.serviceAreas) ||
    (typeof value.experienceSummary !== "string" && value.experienceSummary !== null) ||
    value.isVerified !== true
  ) {
    return null;
  }
  const expectedPhotoPath = `/api/v1/guides/${encodeURIComponent(value.id)}/profile-photo`;
  const profilePhotoUrl = value.profilePhotoUrl === expectedPhotoPath ? expectedPhotoPath : null;
  let businessContact: PublicGuide["businessContact"];
  if (Object.hasOwn(value, "businessContact")) {
    if (value.businessContact === null) businessContact = null;
    else if (
      isRecord(value.businessContact) &&
      (value.businessContact.businessPhone === null ||
        (typeof value.businessContact.businessPhone === "string" &&
          /^\+[1-9]\d{7,14}$/.test(value.businessContact.businessPhone))) &&
      (value.businessContact.whatsappPhone === null ||
        (typeof value.businessContact.whatsappPhone === "string" &&
          /^\+[1-9]\d{7,14}$/.test(value.businessContact.whatsappPhone))) &&
      (value.businessContact.whatsappUrl === null ||
        (typeof value.businessContact.whatsappUrl === "string" &&
          safeWhatsappUrl(value.businessContact.whatsappUrl)))
    ) {
      businessContact = {
        businessPhone: value.businessContact.businessPhone as string | null,
        whatsappPhone: value.businessContact.whatsappPhone as string | null,
        whatsappUrl: value.businessContact.whatsappUrl as string | null,
      };
    } else return null;
  }
  return {
    id: value.id,
    displayName: value.displayName,
    bio: value.bio,
    languages: value.languages,
    guidingSpecializations: value.guidingSpecializations,
    serviceAreas: value.serviceAreas,
    experienceSummary: value.experienceSummary,
    isVerified: true,
    profilePhotoUrl,
    ...(businessContact !== undefined ? { businessContact } : {}),
  };
}

function safeWhatsappUrl(value: string) {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "wa.me" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash &&
      /^\d{8,15}$/.test(parsed.pathname.slice(1))
    );
  } catch {
    return false;
  }
}

function parsePagination(value: unknown): PublicGuidePage["pagination"] | null {
  if (!isRecord(value)) return null;
  const pageValues = [value.page, value.pageSize];
  const totalValues = [value.totalItems, value.totalPages];
  if (
    !pageValues.every((entry) => Number.isInteger(entry) && (entry as number) >= 1) ||
    !totalValues.every((entry) => Number.isInteger(entry) && (entry as number) >= 0)
  )
    return null;
  return {
    page: value.page as number,
    pageSize: value.pageSize as number,
    totalItems: value.totalItems as number,
    totalPages: value.totalPages as number,
  };
}

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, { signal, headers: { Accept: "application/json" } });
  } catch {
    if (signal?.aborted) throw new DOMException("The request was aborted.", "AbortError");
    throw new PublicGuideApiError(
      "We could not reach NaiTour. Check your connection and retry.",
      0,
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new PublicGuideApiError(
      response.status === 404
        ? "This guide profile is not available."
        : "We could not load guide profiles. Please try again.",
      response.status,
    );
  }
  return payload;
}

export function buildPublicGuideQuery(filters: PublicGuideFilters = {}) {
  const params = new URLSearchParams();
  params.set("page", String(filters.page ?? 1));
  params.set("pageSize", String(filters.pageSize ?? 12));
  for (const key of ["q", "language", "specialization", "serviceArea"] as const) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  return params;
}

export async function fetchPublicGuides(
  filters: PublicGuideFilters = {},
  signal?: AbortSignal,
): Promise<PublicGuidePage> {
  const params = buildPublicGuideQuery(filters);
  const payload = await getJson(`/api/v1/guides?${params.toString()}`, signal);
  if (!isRecord(payload) || !Array.isArray(payload.guides)) {
    throw new PublicGuideApiError("NaiTour returned an unexpected guide list response.", 502);
  }
  const pagination = parsePagination(payload.pagination);
  const guides = payload.guides.map(parseGuide);
  if (!pagination || guides.some((guide) => guide === null)) {
    throw new PublicGuideApiError("NaiTour returned incomplete guide information.", 502);
  }
  return { guides: guides as PublicGuide[], pagination };
}

export async function fetchPublicGuide(
  guideId: string,
  signal?: AbortSignal,
): Promise<PublicGuide> {
  const payload = await getJson(`/api/v1/guides/${encodeURIComponent(guideId)}`, signal);
  if (!isRecord(payload))
    throw new PublicGuideApiError("NaiTour returned an unexpected guide response.", 502);
  const guide = parseGuide(payload.guide);
  if (!guide) throw new PublicGuideApiError("NaiTour returned incomplete guide information.", 502);
  return guide;
}
