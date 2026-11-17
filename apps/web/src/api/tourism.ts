export type Category = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
};

export type TourismContent = {
  id: string;
  slug: string;
  name: string;
  description: string;
  locationName: string | null;
  imageReferences: string[];
  currency: string;
  category: { id: string; slug: string; name: string };
  entryFee?: string | number | null;
  price?: string | number | null;
  durationMinutes?: number | null;
  address?: string | null;
  visitorAccessInformation?: string | null;
  meetingPoint?: string | null;
  venue?: { id: string; slug: string; name: string } | null;
  operatingHours?: Record<string, string> | null;
  officialVisitorInformationUrl?: string | null;
};

export type ContentKind = "attractions" | "activities";
export type ContentFilters = {
  q?: string;
  category?: string;
  location?: string;
  minPrice?: string;
  maxPrice?: string;
  minDuration?: string;
  maxDuration?: string;
  page?: number;
  pageSize?: number;
};
export type PageResult = {
  items: TourismContent[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
};

export class TourismApiError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { signal, headers: { Accept: "application/json" } });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new TourismApiError(
      "We couldn’t reach NaiTour right now. Check your connection and try again.",
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TourismApiError("NaiTour returned an unexpected response. Please try again.");
  }

  if (!response.ok) {
    const apiError = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const message =
      apiError && typeof apiError.message === "string"
        ? apiError.message
        : "Something went wrong. Please try again.";
    throw new TourismApiError(message);
  }
  return payload as T;
}

export function isSafeOfficialVisitorInformationUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

export function formatTourismPrice(
  content: Pick<TourismContent, "entryFee" | "price" | "currency">,
): string {
  const price = content.entryFee ?? content.price;
  if (price === null || price === undefined) return "Price not listed";
  const amount = Number(price);
  if (!Number.isFinite(amount)) return "Price not listed";
  try {
    return new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency: content.currency?.trim() || "KES",
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${content.currency?.trim() || "KES"} ${amount.toFixed(2)}`;
  }
}

function contentFrom(value: unknown): TourismContent | null {
  if (!isRecord(value) || !isRecord(value.category)) return null;
  const isValid =
    typeof value.id === "string" &&
    typeof value.slug === "string" &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    Array.isArray(value.imageReferences) &&
    value.imageReferences.every((image) => typeof image === "string") &&
    typeof value.category.id === "string" &&
    typeof value.category.slug === "string" &&
    typeof value.category.name === "string";
  if (!isValid) return null;

  const content: TourismContent = {
    id: value.id as string,
    slug: value.slug as string,
    name: value.name as string,
    description: value.description as string,
    locationName: typeof value.locationName === "string" ? value.locationName : null,
    imageReferences: value.imageReferences as string[],
    currency: typeof value.currency === "string" ? value.currency.trim() : "KES",
    category: {
      id: value.category.id as string,
      slug: value.category.slug as string,
      name: value.category.name as string,
    },
  };

  if (typeof value.entryFee === "string" || typeof value.entryFee === "number")
    content.entryFee = value.entryFee;
  else if (value.entryFee === null) content.entryFee = null;
  if (typeof value.price === "string" || typeof value.price === "number")
    content.price = value.price;
  else if (value.price === null) content.price = null;
  if (typeof value.durationMinutes === "number" || value.durationMinutes === null)
    content.durationMinutes = value.durationMinutes;
  if (typeof value.address === "string" || value.address === null) content.address = value.address;
  if (
    typeof value.visitorAccessInformation === "string" ||
    value.visitorAccessInformation === null
  ) {
    content.visitorAccessInformation = value.visitorAccessInformation;
  }
  if (typeof value.meetingPoint === "string" || value.meetingPoint === null) {
    content.meetingPoint = value.meetingPoint;
  }
  if (
    value.venue === null ||
    (isRecord(value.venue) &&
      typeof value.venue.id === "string" &&
      typeof value.venue.slug === "string" &&
      typeof value.venue.name === "string")
  ) {
    content.venue = value.venue as TourismContent["venue"];
  }
  if (
    value.operatingHours === null ||
    (isRecord(value.operatingHours) &&
      Object.values(value.operatingHours).every((hours) => typeof hours === "string"))
  ) {
    content.operatingHours = value.operatingHours as Record<string, string> | null;
  }
  if ("officialVisitorInformationUrl" in value) {
    content.officialVisitorInformationUrl =
      value.officialVisitorInformationUrl === null
        ? null
        : isSafeOfficialVisitorInformationUrl(value.officialVisitorInformationUrl)
          ? value.officialVisitorInformationUrl
          : null;
  }
  return content;
}

export async function fetchCategories(signal?: AbortSignal): Promise<Category[]> {
  const payload: unknown = await getJson("/api/v1/categories", signal);
  if (!isRecord(payload) || !Array.isArray(payload.categories))
    throw new TourismApiError("NaiTour returned an unexpected categories response.");
  return payload.categories.filter(
    (item): item is Category =>
      isRecord(item) &&
      typeof item.id === "string" &&
      typeof item.slug === "string" &&
      typeof item.name === "string" &&
      (typeof item.description === "string" || item.description === null),
  );
}

export async function fetchContent(
  kind: ContentKind,
  filters: ContentFilters,
  signal?: AbortSignal,
): Promise<PageResult> {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  });
  const payload: unknown = await getJson(
    `/api/v1/${kind}${params.size ? `?${params}` : ""}`,
    signal,
  );
  if (!isRecord(payload) || !Array.isArray(payload.items) || !isRecord(payload.pagination)) {
    throw new TourismApiError("NaiTour returned an unexpected discovery response.");
  }
  const pagination = payload.pagination;
  if (
    !["page", "pageSize", "totalItems", "totalPages"].every(
      (key) => typeof pagination[key] === "number",
    )
  ) {
    throw new TourismApiError("NaiTour returned incomplete pagination details.");
  }
  const items = payload.items
    .map(contentFrom)
    .filter((item): item is TourismContent => item !== null);
  return { items, pagination: pagination as PageResult["pagination"] };
}

export async function fetchContentDetail(
  kind: ContentKind,
  slug: string,
  signal?: AbortSignal,
): Promise<TourismContent> {
  const payload: unknown = await getJson(`/api/v1/${kind}/${encodeURIComponent(slug)}`, signal);
  const key = kind === "attractions" ? "attraction" : "activity";
  if (!isRecord(payload))
    throw new TourismApiError("NaiTour returned an unexpected detail response.");
  const content = contentFrom(payload[key]);
  if (!content) throw new TourismApiError("NaiTour returned an unexpected detail response.");
  return content;
}
