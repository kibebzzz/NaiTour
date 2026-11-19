export type Category = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
};

export type PublicEntrance = {
  locationType: "VERIFIED_ENTRANCE";
  id: string;
  identifier: string;
  name: string;
  latitude: number;
  longitude: number;
  visitorAccessNotes: string | null;
  accuracyMeters: number | null;
  verifiedAt: string | null;
};

export type PublicGeneralAttractionLocation = {
  locationType: "GENERAL_ATTRACTION_POINT";
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  visitorAccessNotes: null;
  accuracyMeters: number | null;
  source: { url: string; publisher: string; checkedAt: string };
};

export type PublicMapLocation = PublicEntrance | PublicGeneralAttractionLocation;

export type MapLocationItem = {
  location: PublicMapLocation;
  attraction: {
    id: string;
    slug: string;
    name: string;
    locationName: string | null;
    category: { slug: string; name: string };
  };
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
  entrances?: PublicEntrance[];
  mapLocations?: PublicMapLocation[];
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
  if (Array.isArray(value.entrances)) {
    content.entrances = value.entrances
      .map(publicEntranceFrom)
      .filter((entrance): entrance is PublicEntrance => entrance !== null);
  }
  if (Array.isArray(value.mapLocations)) {
    content.mapLocations = value.mapLocations
      .map(publicMapLocationFrom)
      .filter((location): location is PublicMapLocation => location !== null);
  }
  return content;
}

function publicEntranceFrom(value: unknown): PublicEntrance | null {
  if (!isRecord(value)) return null;
  const validCoordinates =
    typeof value.latitude === "number" &&
    Number.isFinite(value.latitude) &&
    value.latitude >= -90 &&
    value.latitude <= 90 &&
    typeof value.longitude === "number" &&
    Number.isFinite(value.longitude) &&
    value.longitude >= -180 &&
    value.longitude <= 180;
  if (
    value.locationType !== "VERIFIED_ENTRANCE" ||
    typeof value.id !== "string" ||
    typeof value.identifier !== "string" ||
    typeof value.name !== "string" ||
    !validCoordinates
  ) {
    return null;
  }
  return {
    locationType: "VERIFIED_ENTRANCE",
    id: value.id,
    identifier: value.identifier,
    name: value.name,
    latitude: value.latitude as number,
    longitude: value.longitude as number,
    visitorAccessNotes:
      typeof value.visitorAccessNotes === "string" ? value.visitorAccessNotes : null,
    accuracyMeters:
      typeof value.accuracyMeters === "number" && Number.isFinite(value.accuracyMeters)
        ? value.accuracyMeters
        : null,
    verifiedAt: typeof value.verifiedAt === "string" ? value.verifiedAt : null,
  };
}

function publicGeneralAttractionLocationFrom(
  value: unknown,
): PublicGeneralAttractionLocation | null {
  if (!isRecord(value) || !isRecord(value.source)) return null;
  const validCoordinates =
    typeof value.latitude === "number" &&
    Number.isFinite(value.latitude) &&
    value.latitude >= -90 &&
    value.latitude <= 90 &&
    typeof value.longitude === "number" &&
    Number.isFinite(value.longitude) &&
    value.longitude >= -180 &&
    value.longitude <= 180;
  if (
    value.locationType !== "GENERAL_ATTRACTION_POINT" ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    !validCoordinates ||
    typeof value.source.url !== "string" ||
    !isSafeOfficialVisitorInformationUrl(value.source.url) ||
    typeof value.source.publisher !== "string" ||
    typeof value.source.checkedAt !== "string"
  ) {
    return null;
  }
  return {
    locationType: "GENERAL_ATTRACTION_POINT",
    id: value.id,
    name: value.name,
    latitude: value.latitude as number,
    longitude: value.longitude as number,
    visitorAccessNotes: null,
    accuracyMeters:
      typeof value.accuracyMeters === "number" && Number.isFinite(value.accuracyMeters)
        ? value.accuracyMeters
        : null,
    source: {
      url: value.source.url,
      publisher: value.source.publisher,
      checkedAt: value.source.checkedAt,
    },
  };
}

function publicMapLocationFrom(value: unknown): PublicMapLocation | null {
  if (!isRecord(value)) return null;
  if (value.locationType === "VERIFIED_ENTRANCE") return publicEntranceFrom(value);
  if (value.locationType === "GENERAL_ATTRACTION_POINT")
    return publicGeneralAttractionLocationFrom(value);
  return null;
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

export async function fetchMapLocations(
  page = 1,
  pageSize = 100,
  signal?: AbortSignal,
): Promise<{ items: MapLocationItem[]; pagination: PageResult["pagination"] }> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  const payload: unknown = await getJson(`/api/v1/attractions/map?${params}`, signal);
  if (!isRecord(payload) || !Array.isArray(payload.items) || !isRecord(payload.pagination)) {
    throw new TourismApiError("NaiTour returned an unexpected map response.");
  }
  const pagination = payload.pagination;
  if (
    !["page", "pageSize", "totalItems", "totalPages"].every(
      (key) => typeof pagination[key] === "number",
    )
  ) {
    throw new TourismApiError("NaiTour returned incomplete map pagination details.");
  }

  const items = payload.items
    .map((item): MapLocationItem | null => {
      if (!isRecord(item) || !isRecord(item.attraction)) return null;
      const location = publicMapLocationFrom(item.location);
      const attraction = item.attraction;
      const category = isRecord(attraction.category) ? attraction.category : null;
      if (!category) return null;
      if (
        !location ||
        typeof attraction.id !== "string" ||
        typeof attraction.slug !== "string" ||
        typeof attraction.name !== "string" ||
        (typeof attraction.locationName !== "string" && attraction.locationName !== null) ||
        typeof category.slug !== "string" ||
        typeof category.name !== "string"
      ) {
        return null;
      }
      return {
        location,
        attraction: {
          id: attraction.id,
          slug: attraction.slug,
          name: attraction.name,
          locationName: attraction.locationName,
          category: { slug: category.slug, name: category.name },
        },
      };
    })
    .filter((item): item is MapLocationItem => item !== null);
  return { items, pagination: pagination as PageResult["pagination"] };
}

const maximumCompleteMapPages = 100;

/**
 * Loads a complete, consistent map-location snapshot before client-side nearby filtering.
 * If pagination changes or any map item is invalid/duplicated, fail explicitly
 * instead of presenting a partial nearby result set as complete.
 */
export async function fetchAllMapLocations(
  signal?: AbortSignal,
): Promise<{ items: MapLocationItem[]; pagination: PageResult["pagination"] }> {
  const pageSize = 100;
  const firstPage = await fetchMapLocations(1, pageSize, signal);
  const { totalItems, totalPages } = firstPage.pagination;
  const expectedPages = Math.ceil(totalItems / pageSize);

  if (
    firstPage.pagination.page !== 1 ||
    firstPage.pagination.pageSize !== pageSize ||
    totalPages !== expectedPages
  ) {
    throw new TourismApiError("NaiTour returned inconsistent map pagination details.");
  }
  if (totalPages > maximumCompleteMapPages) {
    throw new TourismApiError(
      "Nearby search is limited to 10,000 attraction map locations. Browse the map without Near Me for the full catalog.",
    );
  }

  const items = [...firstPage.items];
  const seenIds = new Set(items.map(({ location }) => location.id));
  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchMapLocations(page, pageSize, signal);
    if (
      nextPage.pagination.page !== page ||
      nextPage.pagination.pageSize !== pageSize ||
      nextPage.pagination.totalItems !== totalItems ||
      nextPage.pagination.totalPages !== totalPages
    ) {
      throw new TourismApiError(
        "The map catalog changed while nearby results were loading. Try Near Me again.",
      );
    }
    for (const item of nextPage.items) {
      if (seenIds.has(item.location.id)) {
        throw new TourismApiError(
          "NaiTour returned duplicate attraction locations across map pages. Nearby results could not be completed.",
        );
      }
      seenIds.add(item.location.id);
      items.push(item);
    }
  }

  if (items.length !== totalItems) {
    throw new TourismApiError(
      "Some attraction locations could not be loaded. Nearby results were not filtered from an incomplete list.",
    );
  }

  return {
    items,
    pagination: { ...firstPage.pagination, page: Math.max(1, totalPages) },
  };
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
