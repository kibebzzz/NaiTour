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
  operatingHours?: Record<string, string> | null;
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

function contentFrom(value: unknown): value is TourismContent {
  if (!isRecord(value) || !isRecord(value.category)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.slug === "string" &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    Array.isArray(value.imageReferences) &&
    value.imageReferences.every((image) => typeof image === "string") &&
    typeof value.category.id === "string" &&
    typeof value.category.slug === "string" &&
    typeof value.category.name === "string"
  );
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
  const items = payload.items.filter(contentFrom);
  return { items, pagination: pagination as PageResult["pagination"] };
}

export async function fetchContentDetail(
  kind: ContentKind,
  slug: string,
  signal?: AbortSignal,
): Promise<TourismContent> {
  const payload: unknown = await getJson(`/api/v1/${kind}/${encodeURIComponent(slug)}`, signal);
  const key = kind === "attractions" ? "attraction" : "activity";
  if (!isRecord(payload) || !contentFrom(payload[key]))
    throw new TourismApiError("NaiTour returned an unexpected detail response.");
  return payload[key];
}
