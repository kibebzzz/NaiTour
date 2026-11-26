import { AuthRequestError, authenticatedFetch } from "./session.ts";

export type ContentStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type EntranceStatus = "PENDING" | "VERIFIED" | "REJECTED" | "ARCHIVED";
export type EntranceSourceStatus = "PENDING" | "APPROVED" | "REJECTED" | "ARCHIVED";
export type EntranceFact = "ENTRANCE_IDENTITY" | "COORDINATES" | "VISITOR_ACCESS";
export type GeneralLocationFact = "ATTRACTION_IDENTITY" | "GENERAL_LOCATION" | "COORDINATES";

export type Category = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
};

export type AdminSource = {
  id: string;
  sourceUrl: string;
  publisher: string;
  verifiedAt: string;
  supportedFacts: string[];
};

export type AdminAttraction = {
  id: string;
  slug: string;
  name: string;
  description: string;
  locationName: string | null;
  address: string | null;
  visitorAccessInformation: string | null;
  operatingHours: Record<string, string> | null;
  entryFee: string | null;
  currency: string;
  imageReferences: string[];
  status: ContentStatus;
  publishedAt: string | null;
  category: Pick<Category, "id" | "slug" | "name">;
  sources: AdminSource[];
};

export type AdminActivity = {
  id: string;
  slug: string;
  name: string;
  description: string;
  locationName: string | null;
  meetingPoint: string | null;
  price: string | null;
  currency: string;
  durationMinutes: number | null;
  imageReferences: string[];
  status: ContentStatus;
  publishedAt: string | null;
  category: Pick<Category, "id" | "slug" | "name">;
  attraction: {
    id: string;
    slug: string;
    name: string;
    locationName: string | null;
    address: string | null;
  } | null;
  sources: AdminSource[];
};

export type Entrance = {
  id: string;
  attractionId: string;
  identifier: string;
  name: string;
  latitude: number;
  longitude: number;
  visitorAccessNotes: string | null;
  accuracyMeters: number | null;
  reviewNotes: string | null;
  verificationStatus: EntranceStatus;
  verifiedAt: string | null;
  reviewedAt: string | null;
  archivedAt: string | null;
  _count: { sources: number };
};

export type EntranceSource = {
  id: string;
  entranceId: string;
  sourceUrl: string;
  publisher: string;
  verifiedAt: string;
  supportedFacts: EntranceFact[];
  status: EntranceSourceStatus;
  reviewedAt: string | null;
  reviewNotes: string | null;
};

export type GeneralLocation = {
  id: string;
  attractionId: string;
  locationType: "GENERAL_ATTRACTION_POINT";
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  sourceUrl: string;
  publisher: string;
  sourceCheckedAt: string;
  supportedFacts: GeneralLocationFact[];
  isActive: boolean;
};

export type AdminPage<T> = {
  items: T[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages?: number };
};

export class AdminTourismApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AdminTourismApiError";
    this.status = status;
  }
}

type RecordValue = Record<string, unknown>;
function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function expectRecord(value: unknown, message: string): RecordValue {
  if (!isRecord(value)) throw new AdminTourismApiError(message, 502);
  return value;
}
function text(value: unknown, message: string): string {
  if (typeof value !== "string") throw new AdminTourismApiError(message, 502);
  return value;
}
function nullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string")
    throw new AdminTourismApiError("NaiTour returned invalid tourism data.", 502);
  return value;
}
function numberValue(value: unknown, message: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new AdminTourismApiError(message, 502);
  return value;
}
function bool(value: unknown, message: string): boolean {
  if (typeof value !== "boolean") throw new AdminTourismApiError(message, 502);
  return value;
}
function stringArray(value: unknown, message: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new AdminTourismApiError(message, 502);
  }
  return value;
}
function parseCategory(value: unknown): Category {
  const record = expectRecord(value, "NaiTour returned unexpected category data.");
  return {
    id: text(record.id, "NaiTour returned unexpected category data."),
    name: text(record.name, "NaiTour returned unexpected category data."),
    slug: text(record.slug, "NaiTour returned unexpected category data."),
    description: nullableText(record.description),
    isActive: bool(record.isActive, "NaiTour returned unexpected category data."),
  };
}
function parseSources(value: unknown): AdminSource[] {
  if (!Array.isArray(value))
    throw new AdminTourismApiError("NaiTour returned invalid source data.", 502);
  return value.map((item) => {
    const source = expectRecord(item, "NaiTour returned invalid source data.");
    return {
      id: text(source.id, "NaiTour returned invalid source data."),
      sourceUrl: text(source.sourceUrl, "NaiTour returned invalid source data."),
      publisher: text(source.publisher, "NaiTour returned invalid source data."),
      verifiedAt: text(source.verifiedAt, "NaiTour returned invalid source data."),
      supportedFacts: stringArray(source.supportedFacts, "NaiTour returned invalid source data."),
    };
  });
}
function parseCategoryRelation(value: unknown): Pick<Category, "id" | "slug" | "name"> {
  const category = expectRecord(value, "NaiTour returned invalid category relationship.");
  return {
    id: text(category.id, "NaiTour returned invalid category relationship."),
    slug: text(category.slug, "NaiTour returned invalid category relationship."),
    name: text(category.name, "NaiTour returned invalid category relationship."),
  };
}
function parseAttraction(value: unknown): AdminAttraction {
  const record = expectRecord(value, "NaiTour returned unexpected attraction data.");
  const operatingHours = record.operatingHours === undefined ? null : record.operatingHours;
  if (
    operatingHours !== null &&
    (!isRecord(operatingHours) ||
      !Object.values(operatingHours).every((item) => typeof item === "string"))
  ) {
    throw new AdminTourismApiError("NaiTour returned invalid operating-hours data.", 502);
  }
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(String(record.status))) {
    throw new AdminTourismApiError("NaiTour returned invalid attraction status.", 502);
  }
  return {
    id: text(record.id, "NaiTour returned unexpected attraction data."),
    slug: text(record.slug, "NaiTour returned unexpected attraction data."),
    name: text(record.name, "NaiTour returned unexpected attraction data."),
    description: text(record.description, "NaiTour returned unexpected attraction data."),
    locationName: nullableText(record.locationName),
    address: nullableText(record.address),
    visitorAccessInformation: nullableText(record.visitorAccessInformation),
    operatingHours: operatingHours as Record<string, string> | null,
    entryFee:
      record.entryFee === null || record.entryFee === undefined ? null : String(record.entryFee),
    currency: text(record.currency, "NaiTour returned unexpected attraction data."),
    imageReferences: stringArray(
      record.imageReferences,
      "NaiTour returned invalid image references.",
    ),
    status: record.status as ContentStatus,
    publishedAt: nullableText(record.publishedAt),
    category: parseCategoryRelation(record.category),
    sources: parseSources(record.sources),
  };
}
function parseActivity(value: unknown): AdminActivity {
  const record = expectRecord(value, "NaiTour returned unexpected activity data.");
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(String(record.status))) {
    throw new AdminTourismApiError("NaiTour returned invalid activity status.", 502);
  }
  let attraction: AdminActivity["attraction"] = null;
  if (record.attraction !== null && record.attraction !== undefined) {
    const linked = expectRecord(
      record.attraction,
      "NaiTour returned invalid attraction relationship.",
    );
    attraction = {
      id: text(linked.id, "NaiTour returned invalid attraction relationship."),
      slug: text(linked.slug, "NaiTour returned invalid attraction relationship."),
      name: text(linked.name, "NaiTour returned invalid attraction relationship."),
      locationName: nullableText(linked.locationName),
      address: nullableText(linked.address),
    };
  }
  return {
    id: text(record.id, "NaiTour returned unexpected activity data."),
    slug: text(record.slug, "NaiTour returned unexpected activity data."),
    name: text(record.name, "NaiTour returned unexpected activity data."),
    description: text(record.description, "NaiTour returned unexpected activity data."),
    locationName: nullableText(record.locationName),
    meetingPoint: nullableText(record.meetingPoint),
    price: record.price === null || record.price === undefined ? null : String(record.price),
    currency: text(record.currency, "NaiTour returned unexpected activity data."),
    durationMinutes:
      record.durationMinutes === null
        ? null
        : numberValue(record.durationMinutes, "NaiTour returned invalid activity duration."),
    imageReferences: stringArray(
      record.imageReferences,
      "NaiTour returned invalid image references.",
    ),
    status: record.status as ContentStatus,
    publishedAt: nullableText(record.publishedAt),
    category: parseCategoryRelation(record.category),
    attraction,
    sources: parseSources(record.sources),
  };
}
function parsePagination(value: unknown): AdminPage<never>["pagination"] {
  const record = expectRecord(value, "NaiTour returned invalid pagination.");
  const page = numberValue(record.page, "NaiTour returned invalid pagination.");
  const pageSize = numberValue(record.pageSize, "NaiTour returned invalid pagination.");
  const totalItems = numberValue(record.totalItems, "NaiTour returned invalid pagination.");
  if (
    ![page, pageSize, totalItems].every(Number.isSafeInteger) ||
    page < 1 ||
    pageSize < 1 ||
    totalItems < 0
  ) {
    throw new AdminTourismApiError("NaiTour returned invalid pagination.", 502);
  }
  return {
    page,
    pageSize,
    totalItems,
    ...(record.totalPages === undefined
      ? {}
      : { totalPages: numberValue(record.totalPages, "NaiTour returned invalid pagination.") }),
  };
}
function parsePage<T>(value: unknown, parser: (item: unknown) => T): AdminPage<T> {
  const record = expectRecord(value, "NaiTour returned invalid tourism records.");
  if (!Array.isArray(record.items))
    throw new AdminTourismApiError("NaiTour returned invalid tourism records.", 502);
  return { items: record.items.map(parser), pagination: parsePagination(record.pagination) };
}

async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await authenticatedFetch(path, {
      ...init,
      cache: "no-store",
      headers: { Accept: "application/json", ...init.headers },
    });
  } catch (error) {
    if (error instanceof AuthRequestError)
      throw new AdminTourismApiError(error.message, error.status);
    throw new AdminTourismApiError(
      "Could not reach the tourism management API. Retry the request.",
      0,
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const root = isRecord(payload) ? payload.error : null;
    const baseMessage =
      isRecord(root) && typeof root.message === "string"
        ? root.message
        : "Tourism management request failed.";
    const fieldMessages =
      isRecord(root) && Array.isArray(root.fields)
        ? root.fields
            .filter((item): item is RecordValue => isRecord(item))
            .filter((item) => typeof item.field === "string" && typeof item.message === "string")
            .slice(0, 8)
            .map((item) => `${item.field}: ${item.message as string}`)
        : [];
    const message = fieldMessages.length
      ? `${baseMessage} ${fieldMessages.join("; ")}`
      : baseMessage;
    throw new AdminTourismApiError(message, response.status);
  }
  return payload;
}
function body(value: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  };
}
function patchBody(value: unknown): RequestInit {
  return {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  };
}
function query(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== "") params.set(key, String(value));
  return params.toString();
}

export async function fetchAdminCategories(): Promise<Category[]> {
  const result = expectRecord(
    await requestJson("/api/v1/admin/categories"),
    "NaiTour returned invalid categories.",
  );
  if (!Array.isArray(result.categories))
    throw new AdminTourismApiError("NaiTour returned invalid categories.", 502);
  return result.categories.map(parseCategory);
}
export async function createAdminCategory(input: {
  name: string;
  slug: string;
  description: string | null;
}) {
  const result = expectRecord(
    await requestJson("/api/v1/admin/categories", body(input)),
    "NaiTour returned invalid category data.",
  );
  return parseCategory(result.category);
}
export async function updateAdminCategory(
  id: string,
  input: Partial<{ name: string; slug: string; description: string | null; isActive: boolean }>,
) {
  const result = expectRecord(
    await requestJson(`/api/v1/admin/categories/${encodeURIComponent(id)}`, patchBody(input)),
    "NaiTour returned invalid category data.",
  );
  return parseCategory(result.category);
}
export async function fetchAdminAttractions(input: {
  page: number;
  pageSize?: number;
  q?: string;
  status?: ContentStatus;
  category?: string;
}) {
  const result = await requestJson(
    `/api/v1/admin/attractions?${query({ ...input, pageSize: input.pageSize ?? 20 })}`,
  );
  return parsePage(result, parseAttraction);
}
export type AttractionInput = {
  slug: string;
  name: string;
  description: string;
  locationName: string | null;
  categoryId: string;
  imageReferences: string[];
  currency: string;
  status: ContentStatus;
  address?: string | null;
  visitorAccessInformation?: string | null;
  operatingHours?: Record<string, string>;
  entryFee?: number | null;
};
export async function createAdminAttraction(input: AttractionInput) {
  await requestJson("/api/v1/admin/attractions", body(input));
}
export async function updateAdminAttraction(id: string, input: Partial<AttractionInput>) {
  const result = expectRecord(
    await requestJson(`/api/v1/admin/attractions/${encodeURIComponent(id)}`, patchBody(input)),
    "NaiTour returned invalid attraction data.",
  );
  return result.attraction;
}
export async function fetchAdminActivities(input: {
  page: number;
  pageSize?: number;
  q?: string;
  status?: ContentStatus;
  category?: string;
}) {
  const result = await requestJson(
    `/api/v1/admin/activities?${query({ ...input, pageSize: input.pageSize ?? 20 })}`,
  );
  return parsePage(result, parseActivity);
}
export type ActivityInput = {
  slug: string;
  name: string;
  description: string;
  locationName: string | null;
  categoryId: string;
  imageReferences: string[];
  currency: string;
  status: ContentStatus;
  attractionId: string | null;
  meetingPoint: string | null;
  price: number | null;
  durationMinutes: number | null;
};
export async function createAdminActivity(input: ActivityInput) {
  await requestJson("/api/v1/admin/activities", body(input));
}
export async function updateAdminActivity(id: string, input: Partial<ActivityInput>) {
  const result = expectRecord(
    await requestJson(`/api/v1/admin/activities/${encodeURIComponent(id)}`, patchBody(input)),
    "NaiTour returned invalid activity data.",
  );
  return result.activity;
}

export async function fetchAdminEntrances(
  attractionId: string,
  page = 1,
  pageSize = 50,
): Promise<AdminPage<Entrance>> {
  const result = expectRecord(
    await requestJson(
      `/api/v1/admin/attractions/${encodeURIComponent(attractionId)}/entrances?${query({ page, pageSize })}`,
    ),
    "NaiTour returned invalid entrance data.",
  );
  return parsePage(result, (value) => {
    const item = expectRecord(value, "NaiTour returned invalid entrance data.");
    if (!["PENDING", "VERIFIED", "REJECTED", "ARCHIVED"].includes(String(item.verificationStatus)))
      throw new AdminTourismApiError("NaiTour returned invalid entrance status.", 502);
    const count = expectRecord(item._count, "NaiTour returned invalid entrance data.");
    return {
      id: text(item.id, "NaiTour returned invalid entrance data."),
      attractionId: text(item.attractionId, "NaiTour returned invalid entrance data."),
      identifier: text(item.identifier, "NaiTour returned invalid entrance data."),
      name: text(item.name, "NaiTour returned invalid entrance data."),
      latitude: numberValue(item.latitude, "NaiTour returned invalid latitude."),
      longitude: numberValue(item.longitude, "NaiTour returned invalid longitude."),
      visitorAccessNotes: nullableText(item.visitorAccessNotes),
      accuracyMeters:
        item.accuracyMeters === null
          ? null
          : numberValue(item.accuracyMeters, "NaiTour returned invalid accuracy."),
      reviewNotes: nullableText(item.reviewNotes),
      verificationStatus: item.verificationStatus as EntranceStatus,
      verifiedAt: nullableText(item.verifiedAt),
      reviewedAt: nullableText(item.reviewedAt),
      archivedAt: nullableText(item.archivedAt),
      _count: { sources: numberValue(count.sources, "NaiTour returned invalid entrance data.") },
    };
  });
}
export async function fetchEntranceSources(entranceId: string): Promise<EntranceSource[]> {
  const result = expectRecord(
    await requestJson(
      `/api/v1/admin/entrances/${encodeURIComponent(entranceId)}/sources?page=1&pageSize=100`,
    ),
    "NaiTour returned invalid source data.",
  );
  if (!Array.isArray(result.items))
    throw new AdminTourismApiError("NaiTour returned invalid source data.", 502);
  return result.items.map((value) => {
    const source = expectRecord(value, "NaiTour returned invalid source data.");
    if (!["PENDING", "APPROVED", "REJECTED", "ARCHIVED"].includes(String(source.status)))
      throw new AdminTourismApiError("NaiTour returned invalid source status.", 502);
    return {
      id: text(source.id, "NaiTour returned invalid source data."),
      entranceId: text(source.entranceId, "NaiTour returned invalid source data."),
      sourceUrl: text(source.sourceUrl, "NaiTour returned invalid source data."),
      publisher: text(source.publisher, "NaiTour returned invalid source data."),
      verifiedAt: text(source.verifiedAt, "NaiTour returned invalid source data."),
      supportedFacts: stringArray(
        source.supportedFacts,
        "NaiTour returned invalid source facts.",
      ) as EntranceFact[],
      status: source.status as EntranceSourceStatus,
      reviewedAt: nullableText(source.reviewedAt),
      reviewNotes: nullableText(source.reviewNotes),
    };
  });
}
export async function createEntrance(attractionId: string, input: Record<string, unknown>) {
  return requestJson(
    `/api/v1/admin/attractions/${encodeURIComponent(attractionId)}/entrances`,
    body(input),
  );
}
export async function updateEntrance(id: string, input: Record<string, unknown>) {
  return requestJson(`/api/v1/admin/entrances/${encodeURIComponent(id)}`, patchBody(input));
}
export async function createEntranceSource(id: string, input: Record<string, unknown>) {
  return requestJson(`/api/v1/admin/entrances/${encodeURIComponent(id)}/sources`, body(input));
}
export async function updateEntranceSource(
  entranceId: string,
  sourceId: string,
  input: Record<string, unknown>,
) {
  return requestJson(
    `/api/v1/admin/entrances/${encodeURIComponent(entranceId)}/sources/${encodeURIComponent(sourceId)}`,
    patchBody(input),
  );
}
export async function entranceAction(
  id: string,
  action: "verify" | "reject" | "unverify" | "archive",
  input: Record<string, unknown> = {},
) {
  return requestJson(`/api/v1/admin/entrances/${encodeURIComponent(id)}/${action}`, body(input));
}
export async function entranceSourceAction(
  entranceId: string,
  sourceId: string,
  action: "approve" | "reject" | "archive",
  input: Record<string, unknown> = {},
) {
  return requestJson(
    `/api/v1/admin/entrances/${encodeURIComponent(entranceId)}/sources/${encodeURIComponent(sourceId)}/${action}`,
    body(input),
  );
}

export async function fetchGeneralLocation(attractionId: string): Promise<GeneralLocation | null> {
  const result = expectRecord(
    await requestJson(
      `/api/v1/admin/attractions/${encodeURIComponent(attractionId)}/general-location`,
    ),
    "NaiTour returned invalid general-location data.",
  );
  if (result.generalLocation === null) return null;
  const item = expectRecord(
    result.generalLocation,
    "NaiTour returned invalid general-location data.",
  );
  if (item.locationType !== "GENERAL_ATTRACTION_POINT") {
    throw new AdminTourismApiError(
      "NaiTour returned an unsupported attraction location type.",
      502,
    );
  }
  return {
    id: text(item.id, "NaiTour returned invalid general-location data."),
    attractionId: text(item.attractionId, "NaiTour returned invalid general-location data."),
    locationType: "GENERAL_ATTRACTION_POINT",
    latitude: numberValue(item.latitude, "NaiTour returned invalid latitude."),
    longitude: numberValue(item.longitude, "NaiTour returned invalid longitude."),
    accuracyMeters:
      item.accuracyMeters === null
        ? null
        : numberValue(item.accuracyMeters, "NaiTour returned invalid accuracy."),
    sourceUrl: text(item.sourceUrl, "NaiTour returned invalid provenance."),
    publisher: text(item.publisher, "NaiTour returned invalid provenance."),
    sourceCheckedAt: text(item.sourceCheckedAt, "NaiTour returned invalid provenance."),
    supportedFacts: stringArray(
      item.supportedFacts,
      "NaiTour returned invalid source facts.",
    ) as GeneralLocationFact[],
    isActive: bool(item.isActive, "NaiTour returned invalid location status."),
  };
}
export async function createGeneralLocation(attractionId: string, input: Record<string, unknown>) {
  return requestJson(
    `/api/v1/admin/attractions/${encodeURIComponent(attractionId)}/general-location`,
    body(input),
  );
}
export async function updateGeneralLocation(id: string, input: Record<string, unknown>) {
  return requestJson(`/api/v1/admin/general-locations/${encodeURIComponent(id)}`, patchBody(input));
}
export async function setGeneralLocationActive(id: string, active: boolean) {
  return requestJson(
    `/api/v1/admin/general-locations/${encodeURIComponent(id)}/${active ? "activate" : "deactivate"}`,
    body({}),
  );
}
