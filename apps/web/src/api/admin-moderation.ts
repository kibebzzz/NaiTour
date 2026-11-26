import { AuthRequestError, authenticatedFetch } from "./session.ts";

export const guideApplicationStatuses = [
  "DRAFT",
  "PENDING",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
] as const;

export const guideServiceStatuses = [
  "PENDING",
  "PUBLISHED",
  "REJECTED",
  "SUSPENDED",
  "ARCHIVED",
] as const;

export type GuideApplicationStatus = (typeof guideApplicationStatuses)[number];
export type GuideServiceStatus = (typeof guideServiceStatuses)[number];

export type GuideApplicationQueueItem = {
  guideUserId: string;
  email: string;
  isActive: boolean;
  displayName: string | null;
  verificationStatus: GuideApplicationStatus;
  submittedAt: string | null;
  updatedAt: string;
  documentCount: number;
  photoCount: number;
};

export type GuideApplicationQueue = {
  items: GuideApplicationQueueItem[];
  pagination: { page: number; pageSize: number; totalItems: number };
};

export type GuideEvidenceMetadata = {
  id: string;
  documentType?: string;
  mimeType: string;
  byteSize: number;
  reviewStatus: string;
  uploadedAt: string;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  applicantFeedback: string | null;
  retentionDeleteAfter?: string | null;
  purgedAt?: string | null;
  contentAvailable: boolean;
};

export type GuidePhotoMetadata = {
  id: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  reviewStatus: string;
  uploadedAt: string;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  applicantFeedback: string | null;
  contentAvailable: boolean;
};

export type GuideApplicationDetail = {
  application: {
    guideUserId: string;
    email: string;
    accountActive: boolean;
    accountRole: string;
    accountCreatedAt: string;
    displayName: string | null;
    bio: string | null;
    phone: string | null;
    languages: string[];
    guidingSpecializations: string[];
    serviceAreas: string[];
    experienceSummary: string | null;
    verificationStatus: GuideApplicationStatus;
    submittedAt: string | null;
    verifiedAt: string | null;
    verifiedByUserId: string | null;
    publicPhotoAssetId: string | null;
  };
  documents: GuideEvidenceMetadata[];
  photos: GuidePhotoMetadata[];
  history: Array<{
    id: string;
    actorUserId: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    privateNote: string | null;
    applicantFeedback: string | null;
    createdAt: string;
  }>;
  limits: { historyTruncated: boolean; documentsTruncated: boolean; photosTruncated: boolean };
};

export type GuideServiceQueueItem = {
  id: string;
  guideUserId: string;
  title: string;
  description: string;
  serviceArea: string;
  attractionId: string | null;
  durationMinutes: number;
  price: string | null;
  currency: string;
  languages: string[];
  availabilityDescription: string;
  status: GuideServiceStatus;
  revision: number;
  submittedRevision: number | null;
  submittedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  guide: {
    displayName: string | null;
    verificationStatus: string;
    verifiedAt: string | null;
    accountActive: boolean;
  };
  attraction: {
    id: string;
    slug: string;
    name: string;
    status: string;
    categoryActive: boolean;
  } | null;
};

export type GuideServiceQueue = {
  services: GuideServiceQueueItem[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
};

export type GuideServiceDetail = GuideServiceQueueItem & {
  approvedGuideVerifiedAt: string | null;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  applicantFeedback: string | null;
  privateReviewNote: string | null;
  guide: GuideServiceQueueItem["guide"] & {
    userId: string;
    role: string;
    bio: string | null;
    languages: string[];
    specializations: string[];
    serviceAreas: string[];
    experienceSummary: string | null;
  };
  history: Array<{
    actorUserId: string;
    serviceRevision: number;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    applicantFeedback: string | null;
    privateNote: string | null;
    createdAt: string;
  }>;
};

export class AdminModerationApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AdminModerationApiError";
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, message: string): Record<string, unknown> {
  if (!isRecord(value)) throw new AdminModerationApiError(message, 502);
  return value;
}

function requiredString(value: unknown, message: string): string {
  if (typeof value !== "string") throw new AdminModerationApiError(message, 502);
  return value;
}

function requiredNumber(value: unknown, message: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new AdminModerationApiError(message, 502);
  }
  return value;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function requiredBoolean(value: unknown, message: string): boolean {
  if (typeof value !== "boolean") throw new AdminModerationApiError(message, 502);
  return value;
}

function stringArray(value: unknown, message: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new AdminModerationApiError(message, 502);
  }
  return [...value];
}

function parseGuideApplicationQueueItem(value: unknown): GuideApplicationQueueItem {
  const record = requireRecord(value, "NaiTour returned unexpected guide applications.");
  if (!guideApplicationStatuses.includes(record.verificationStatus as GuideApplicationStatus)) {
    throw new AdminModerationApiError("NaiTour returned unexpected guide applications.", 502);
  }
  return {
    guideUserId: requiredString(
      record.guideUserId,
      "NaiTour returned unexpected guide applications.",
    ),
    email: requiredString(record.email, "NaiTour returned unexpected guide applications."),
    isActive: requiredBoolean(record.isActive, "NaiTour returned unexpected guide applications."),
    displayName: nullableString(record.displayName),
    verificationStatus: record.verificationStatus as GuideApplicationStatus,
    submittedAt: nullableString(record.submittedAt),
    updatedAt: requiredString(record.updatedAt, "NaiTour returned unexpected guide applications."),
    documentCount: requiredNumber(
      record.documentCount,
      "NaiTour returned unexpected guide applications.",
    ),
    photoCount: requiredNumber(
      record.photoCount,
      "NaiTour returned unexpected guide applications.",
    ),
  };
}

function parseGuideServiceQueueItem(value: unknown): GuideServiceQueueItem {
  const record = requireRecord(value, "NaiTour returned unexpected guide service data.");
  const guide = requireRecord(
    record.guide,
    "NaiTour returned unexpected guide service guide data.",
  );
  const attraction =
    record.attraction === null
      ? null
      : requireRecord(
          record.attraction,
          "NaiTour returned unexpected guide service attraction data.",
        );
  if (!guideServiceStatuses.includes(record.status as GuideServiceStatus)) {
    throw new AdminModerationApiError("NaiTour returned unexpected guide service data.", 502);
  }
  if (record.price !== null && typeof record.price !== "string") {
    throw new AdminModerationApiError("NaiTour returned unexpected guide service price.", 502);
  }
  return {
    id: requiredString(record.id, "NaiTour returned unexpected guide service data."),
    guideUserId: requiredString(
      record.guideUserId,
      "NaiTour returned unexpected guide service data.",
    ),
    title: requiredString(record.title, "NaiTour returned unexpected guide service data."),
    description: requiredString(
      record.description,
      "NaiTour returned unexpected guide service data.",
    ),
    serviceArea: requiredString(
      record.serviceArea,
      "NaiTour returned unexpected guide service data.",
    ),
    attractionId: nullableString(record.attractionId),
    durationMinutes: requiredNumber(
      record.durationMinutes,
      "NaiTour returned unexpected guide service data.",
    ),
    price: nullableString(record.price),
    currency: requiredString(record.currency, "NaiTour returned unexpected guide service data."),
    languages: stringArray(
      record.languages,
      "NaiTour returned unexpected guide service languages.",
    ),
    availabilityDescription: requiredString(
      record.availabilityDescription,
      "NaiTour returned unexpected guide service data.",
    ),
    status: record.status as GuideServiceStatus,
    revision: requiredNumber(record.revision, "NaiTour returned unexpected guide service data."),
    submittedRevision:
      typeof record.submittedRevision === "number" ? record.submittedRevision : null,
    submittedAt: nullableString(record.submittedAt),
    publishedAt: nullableString(record.publishedAt),
    createdAt: requiredString(record.createdAt, "NaiTour returned unexpected guide service data."),
    updatedAt: requiredString(record.updatedAt, "NaiTour returned unexpected guide service data."),
    guide: {
      displayName: nullableString(guide.displayName),
      verificationStatus: requiredString(
        guide.verificationStatus,
        "NaiTour returned unexpected guide status.",
      ),
      verifiedAt: nullableString(guide.verifiedAt),
      accountActive: requiredBoolean(
        guide.accountActive,
        "NaiTour returned unexpected guide account status.",
      ),
    },
    attraction: attraction
      ? {
          id: requiredString(attraction.id, "NaiTour returned unexpected attraction data."),
          slug: requiredString(attraction.slug, "NaiTour returned unexpected attraction data."),
          name: requiredString(attraction.name, "NaiTour returned unexpected attraction data."),
          status: requiredString(attraction.status, "NaiTour returned unexpected attraction data."),
          categoryActive: requiredBoolean(
            attraction.categoryActive,
            "NaiTour returned unexpected attraction category status.",
          ),
        }
      : null,
  };
}

function parsePagination(
  value: unknown,
  hasTotalPages: true,
): { page: number; pageSize: number; totalItems: number; totalPages: number };
function parsePagination(
  value: unknown,
  hasTotalPages: false,
): { page: number; pageSize: number; totalItems: number };
function parsePagination(
  value: unknown,
  hasTotalPages: boolean,
): { page: number; pageSize: number; totalItems: number; totalPages?: number };
function parsePagination(value: unknown, hasTotalPages: boolean) {
  const record = requireRecord(value, "NaiTour returned unexpected moderation pagination.");
  const page = requiredNumber(record.page, "NaiTour returned unexpected moderation pagination.");
  const pageSize = requiredNumber(
    record.pageSize,
    "NaiTour returned unexpected moderation pagination.",
  );
  const totalItems = requiredNumber(
    record.totalItems,
    "NaiTour returned unexpected moderation pagination.",
  );
  if (
    ![page, pageSize, totalItems].every(Number.isSafeInteger) ||
    page < 1 ||
    pageSize < 1 ||
    totalItems < 0
  ) {
    throw new AdminModerationApiError("NaiTour returned unexpected moderation pagination.", 502);
  }
  if (!hasTotalPages) return { page, pageSize, totalItems };
  const totalPages = requiredNumber(
    record.totalPages,
    "NaiTour returned unexpected moderation pagination.",
  );
  if (!Number.isSafeInteger(totalPages) || totalPages < 0) {
    throw new AdminModerationApiError("NaiTour returned unexpected moderation pagination.", 502);
  }
  return { page, pageSize, totalItems, totalPages };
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
    if (error instanceof AuthRequestError) {
      throw new AdminModerationApiError(error.message, error.status);
    }
    throw new AdminModerationApiError(
      "Could not reach the administrator review API. Retry the request.",
      0,
    );
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const root = isRecord(payload) ? payload : {};
    const body = isRecord(root.error) ? root.error : {};
    throw new AdminModerationApiError(
      typeof body.message === "string"
        ? body.message
        : "The moderation request could not be completed.",
      response.status,
    );
  }
  return payload;
}

function jsonBody(body: object): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function fetchGuideApplications(input: {
  page: number;
  pageSize: number;
  status?: GuideApplicationStatus;
  q?: string;
}): Promise<GuideApplicationQueue> {
  const params = new URLSearchParams({
    page: String(input.page),
    pageSize: String(input.pageSize),
  });
  if (input.status) params.set("status", input.status);
  if (input.q) params.set("q", input.q);
  const result = requireRecord(
    await requestJson(`/api/v1/admin/guide-applications?${params.toString()}`),
    "NaiTour returned unexpected guide applications.",
  );
  if (!Array.isArray(result.items))
    throw new AdminModerationApiError("NaiTour returned unexpected guide applications.", 502);
  return {
    items: result.items.map(parseGuideApplicationQueueItem),
    pagination: parsePagination(result.pagination, false),
  };
}

export async function fetchGuideApplication(guideUserId: string): Promise<GuideApplicationDetail> {
  const result = requireRecord(
    await requestJson(`/api/v1/admin/guide-applications/${encodeURIComponent(guideUserId)}`),
    "NaiTour returned unexpected guide application details.",
  );
  if (
    !isRecord(result.application) ||
    !Array.isArray(result.documents) ||
    !Array.isArray(result.photos) ||
    !Array.isArray(result.history)
  ) {
    throw new AdminModerationApiError(
      "NaiTour returned unexpected guide application details.",
      502,
    );
  }
  const application = requireRecord(
    result.application,
    "NaiTour returned unexpected guide application details.",
  );
  const applicationStatus = application.verificationStatus;
  if (!guideApplicationStatuses.includes(applicationStatus as GuideApplicationStatus)) {
    throw new AdminModerationApiError("NaiTour returned unexpected guide application status.", 502);
  }
  const limits = requireRecord(
    result.limits,
    "NaiTour returned unexpected guide application limits.",
  );
  return {
    application: {
      guideUserId: requiredString(
        application.guideUserId,
        "NaiTour returned unexpected guide application details.",
      ),
      email: requiredString(
        application.email,
        "NaiTour returned unexpected guide application details.",
      ),
      accountActive: requiredBoolean(
        application.accountActive,
        "NaiTour returned unexpected guide account status.",
      ),
      accountRole: requiredString(
        application.accountRole,
        "NaiTour returned unexpected guide application details.",
      ),
      accountCreatedAt: requiredString(
        application.accountCreatedAt,
        "NaiTour returned unexpected guide application details.",
      ),
      displayName: nullableString(application.displayName),
      bio: nullableString(application.bio),
      phone: nullableString(application.phone),
      languages: stringArray(
        application.languages,
        "NaiTour returned unexpected guide application languages.",
      ),
      guidingSpecializations: stringArray(
        application.guidingSpecializations,
        "NaiTour returned unexpected guide specializations.",
      ),
      serviceAreas: stringArray(
        application.serviceAreas,
        "NaiTour returned unexpected guide service areas.",
      ),
      experienceSummary: nullableString(application.experienceSummary),
      verificationStatus: applicationStatus as GuideApplicationStatus,
      submittedAt: nullableString(application.submittedAt),
      verifiedAt: nullableString(application.verifiedAt),
      verifiedByUserId: nullableString(application.verifiedByUserId),
      publicPhotoAssetId: nullableString(application.publicPhotoAssetId),
    },
    documents: result.documents.map((item) => {
      const record = requireRecord(item, "NaiTour returned unexpected document metadata.");
      return {
        id: requiredString(record.id, "NaiTour returned unexpected document metadata."),
        documentType: requiredString(
          record.documentType,
          "NaiTour returned unexpected document metadata.",
        ),
        mimeType: requiredString(record.mimeType, "NaiTour returned unexpected document metadata."),
        byteSize: requiredNumber(record.byteSize, "NaiTour returned unexpected document metadata."),
        reviewStatus: requiredString(
          record.reviewStatus,
          "NaiTour returned unexpected document metadata.",
        ),
        uploadedAt: requiredString(
          record.uploadedAt,
          "NaiTour returned unexpected document metadata.",
        ),
        reviewedAt: typeof record.reviewedAt === "string" ? record.reviewedAt : null,
        reviewedByUserId:
          typeof record.reviewedByUserId === "string" ? record.reviewedByUserId : null,
        applicantFeedback:
          typeof record.applicantFeedback === "string" ? record.applicantFeedback : null,
        retentionDeleteAfter:
          typeof record.retentionDeleteAfter === "string" ? record.retentionDeleteAfter : null,
        purgedAt: typeof record.purgedAt === "string" ? record.purgedAt : null,
        contentAvailable: record.contentAvailable === true,
      };
    }),
    photos: result.photos.map((item) => {
      const record = requireRecord(item, "NaiTour returned unexpected photo metadata.");
      return {
        id: requiredString(record.id, "NaiTour returned unexpected photo metadata."),
        mimeType: requiredString(record.mimeType, "NaiTour returned unexpected photo metadata."),
        byteSize: requiredNumber(record.byteSize, "NaiTour returned unexpected photo metadata."),
        width: typeof record.width === "number" ? record.width : null,
        height: typeof record.height === "number" ? record.height : null,
        reviewStatus: requiredString(
          record.reviewStatus,
          "NaiTour returned unexpected photo metadata.",
        ),
        uploadedAt: requiredString(
          record.uploadedAt,
          "NaiTour returned unexpected photo metadata.",
        ),
        reviewedAt: typeof record.reviewedAt === "string" ? record.reviewedAt : null,
        reviewedByUserId:
          typeof record.reviewedByUserId === "string" ? record.reviewedByUserId : null,
        applicantFeedback:
          typeof record.applicantFeedback === "string" ? record.applicantFeedback : null,
        contentAvailable: record.contentAvailable === true,
      };
    }),
    history: result.history.map((item) => {
      const event = requireRecord(item, "NaiTour returned unexpected application history.");
      return {
        id: requiredString(event.id, "NaiTour returned unexpected application history."),
        actorUserId: requiredString(
          event.actorUserId,
          "NaiTour returned unexpected application history.",
        ),
        eventType: requiredString(
          event.eventType,
          "NaiTour returned unexpected application history.",
        ),
        fromStatus: nullableString(event.fromStatus),
        toStatus: nullableString(event.toStatus),
        privateNote: nullableString(event.privateNote),
        applicantFeedback: nullableString(event.applicantFeedback),
        createdAt: requiredString(
          event.createdAt,
          "NaiTour returned unexpected application history.",
        ),
      };
    }),
    limits: {
      historyTruncated: requiredBoolean(
        limits.historyTruncated,
        "NaiTour returned unexpected guide application limits.",
      ),
      documentsTruncated: requiredBoolean(
        limits.documentsTruncated,
        "NaiTour returned unexpected guide application limits.",
      ),
      photosTruncated: requiredBoolean(
        limits.photosTruncated,
        "NaiTour returned unexpected guide application limits.",
      ),
    },
  };
}

export async function submitGuideApplicationDecision(
  guideUserId: string,
  action: "approve" | "reject" | "suspend" | "re-review",
  body: { privateNote: string; applicantFeedback?: string },
) {
  const submittedBody = action === "approve" ? { privateNote: body.privateNote } : body;
  return requestJson(
    `/api/v1/admin/guide-applications/${encodeURIComponent(guideUserId)}/${action}`,
    jsonBody(submittedBody),
  );
}

export async function submitGuideEvidenceDecision(
  guideUserId: string,
  type: "documents" | "photos",
  evidenceId: string,
  action: "approve" | "reject",
  body: { privateNote: string; applicantFeedback?: string },
) {
  return requestJson(
    `/api/v1/admin/guide-applications/${encodeURIComponent(guideUserId)}/${type}/${encodeURIComponent(evidenceId)}/${action}`,
    jsonBody(body),
  );
}

export async function fetchGuideEvidencePreview(
  type: "documents" | "photos",
  evidenceId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const contentPath =
    type === "documents" ? "guide-verification-documents" : "guide-profile-photos";
  let response: Response;
  try {
    response = await authenticatedFetch(
      `/api/v1/admin/${contentPath}/${encodeURIComponent(evidenceId)}/content`,
      {
        method: "GET",
        cache: "no-store",
        signal,
        headers: { Accept: "image/webp,image/png,image/jpeg,application/pdf" },
      },
    );
  } catch (error) {
    if (error instanceof AuthRequestError)
      throw new AdminModerationApiError(error.message, error.status);
    throw new AdminModerationApiError(
      "The private evidence could not be reached. Retry securely.",
      0,
    );
  }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const body = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    throw new AdminModerationApiError(
      body && typeof body.message === "string"
        ? body.message
        : "Private evidence could not be loaded.",
      response.status,
    );
  }
  const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (
    !contentType ||
    !["image/webp", "image/png", "image/jpeg", "application/pdf"].includes(contentType)
  ) {
    throw new AdminModerationApiError(
      "The evidence type is not supported for a protected preview.",
      415,
    );
  }
  return response.blob();
}

export async function fetchGuideServices(input: {
  page: number;
  pageSize: number;
  status: GuideServiceStatus;
  q?: string;
}): Promise<GuideServiceQueue> {
  const params = new URLSearchParams({
    page: String(input.page),
    pageSize: String(input.pageSize),
    status: input.status,
  });
  if (input.q) params.set("q", input.q);
  const result = requireRecord(
    await requestJson(`/api/v1/admin/guide-services?${params.toString()}`),
    "NaiTour returned unexpected guide services.",
  );
  if (!Array.isArray(result.services))
    throw new AdminModerationApiError("NaiTour returned unexpected guide services.", 502);
  return {
    services: result.services.map(parseGuideServiceQueueItem),
    pagination: parsePagination(result.pagination, true),
  };
}

export async function fetchGuideService(serviceId: string): Promise<GuideServiceDetail> {
  const result = requireRecord(
    await requestJson(`/api/v1/admin/guide-services/${encodeURIComponent(serviceId)}`),
    "NaiTour returned unexpected guide service details.",
  );
  if (!isRecord(result.service))
    throw new AdminModerationApiError("NaiTour returned unexpected guide service details.", 502);
  const service = parseGuideServiceQueueItem(result.service);
  const record = result.service;
  const guide = requireRecord(record.guide, "NaiTour returned unexpected guide profile details.");
  const history = Array.isArray(record.history) ? record.history : null;
  if (!history)
    throw new AdminModerationApiError("NaiTour returned unexpected service history.", 502);
  return {
    ...service,
    approvedGuideVerifiedAt: nullableString(record.approvedGuideVerifiedAt),
    reviewedAt: nullableString(record.reviewedAt),
    reviewedByUserId: nullableString(record.reviewedByUserId),
    applicantFeedback: nullableString(record.applicantFeedback),
    privateReviewNote: nullableString(record.privateReviewNote),
    guide: {
      ...service.guide,
      userId: requiredString(guide.userId, "NaiTour returned unexpected guide profile details."),
      role: requiredString(guide.role, "NaiTour returned unexpected guide profile details."),
      bio: nullableString(guide.bio),
      languages: stringArray(
        guide.languages,
        "NaiTour returned unexpected guide profile languages.",
      ),
      specializations: stringArray(
        guide.specializations,
        "NaiTour returned unexpected guide specializations.",
      ),
      serviceAreas: stringArray(
        guide.serviceAreas,
        "NaiTour returned unexpected guide service areas.",
      ),
      experienceSummary: nullableString(guide.experienceSummary),
    },
    history: history.map((item) => {
      const event = requireRecord(item, "NaiTour returned unexpected service history.");
      return {
        actorUserId: requiredString(
          event.actorUserId,
          "NaiTour returned unexpected service history.",
        ),
        serviceRevision: requiredNumber(
          event.serviceRevision,
          "NaiTour returned unexpected service history.",
        ),
        eventType: requiredString(event.eventType, "NaiTour returned unexpected service history."),
        fromStatus: nullableString(event.fromStatus),
        toStatus: nullableString(event.toStatus),
        applicantFeedback: nullableString(event.applicantFeedback),
        privateNote: nullableString(event.privateNote),
        createdAt: requiredString(event.createdAt, "NaiTour returned unexpected service history."),
      };
    }),
  };
}

export async function submitGuideServiceDecision(
  serviceId: string,
  action: "approve" | "reject" | "suspend" | "reopen",
  body: { privateNote: string; applicantFeedback?: string },
) {
  const submittedBody = action === "approve" ? { privateNote: body.privateNote } : body;
  return requestJson(
    `/api/v1/admin/guide-services/${encodeURIComponent(serviceId)}/${action}`,
    jsonBody(submittedBody),
  );
}
