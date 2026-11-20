import { authenticatedFetch } from "./session.ts";

export type GuideVerificationStatus = "DRAFT" | "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";

export type GuideApplication = {
  displayName: string;
  bio: string | null;
  phone: string | null;
  languages: string[];
  guidingSpecializations: string[];
  serviceAreas: string[];
  experienceSummary: string | null;
  verificationStatus: GuideVerificationStatus;
  submittedAt: string | null;
  verifiedAt: string | null;
  history: Array<{
    eventType: string;
    fromStatus: GuideVerificationStatus;
    toStatus: GuideVerificationStatus;
    feedback: string | null;
    createdAt: string;
  }>;
};

export type GuideApplicationFields = Pick<
  GuideApplication,
  | "displayName"
  | "bio"
  | "languages"
  | "guidingSpecializations"
  | "serviceAreas"
  | "experienceSummary"
>;

export type GuideMediaReviewStatus =
  "PENDING" | "APPROVED" | "REJECTED" | "SUPERSEDED" | "PURGE_PENDING" | "PURGED";

export type GuideProfilePhoto = {
  id: string;
  reviewStatus: GuideMediaReviewStatus;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  uploadedAt: string;
  reviewedAt: string | null;
  applicantFeedback: string | null;
  isCurrentPublicPhoto: boolean;
};

export type GuideVerificationDocument = {
  id: string;
  documentType: "IDENTITY" | "PROFESSIONAL_LICENSE" | "QUALIFICATION";
  reviewStatus: GuideMediaReviewStatus;
  uploadedAt: string;
  reviewedAt: string | null;
  retentionDeleteAfter: string | null;
  applicantFeedback: string | null;
};

export class GuideApiError extends Error {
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

async function requestApplication(
  method: "GET" | "PATCH" | "POST",
  body?: GuideApplicationFields,
): Promise<GuideApplication> {
  const response = await authenticatedFetch(
    method === "POST" ? "/api/v1/guide/application/submit" : "/api/v1/guide/application",
    {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  const payload = (await response.json()) as {
    application?: GuideApplication;
    error?: { code?: string; message?: string; fields?: Array<{ field: string; message: string }> };
  };
  if (!response.ok || !payload.application) {
    throw new GuideApiError(
      payload.error?.message ?? "We could not load your guide application.",
      response.status,
      payload.error?.code ?? "REQUEST_FAILED",
      payload.error?.fields,
    );
  }
  return payload.application;
}

export function fetchGuideApplication() {
  return requestApplication("GET");
}

export function saveGuideApplication(fields: GuideApplicationFields) {
  return requestApplication("PATCH", fields);
}

export function submitGuideApplication() {
  return requestApplication("POST");
}

async function mediaRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authenticatedFetch(path, init);
  const payload = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string; fields?: Array<{ field: string; message: string }> };
  } & T;
  if (!response.ok) {
    throw new GuideApiError(
      payload.error?.message ?? "We could not complete the private media request.",
      response.status,
      payload.error?.code ?? "REQUEST_FAILED",
      payload.error?.fields,
    );
  }
  return payload;
}

export async function fetchGuideProfilePhotos() {
  return mediaRequest<{ photos: GuideProfilePhoto[]; publicPhotoUrl: string | null }>(
    "/api/v1/guide/profile-photo",
  );
}

export async function uploadGuideProfilePhoto(file: File) {
  const body = new FormData();
  body.append("file", file);
  return mediaRequest<{ photo: GuideProfilePhoto }>("/api/v1/guide/profile-photo", {
    method: "POST",
    body,
  });
}

export async function fetchGuideVerificationDocuments(page = 1, pageSize = 50) {
  return mediaRequest<{
    documents: GuideVerificationDocument[];
    page: number;
    pageSize: number;
    total: number;
  }>(`/api/v1/guide/verification-documents?page=${page}&pageSize=${pageSize}`);
}

export async function uploadGuideVerificationDocument(
  documentType: GuideVerificationDocument["documentType"],
  file: File,
) {
  const body = new FormData();
  body.append("documentType", documentType);
  body.append("file", file);
  return mediaRequest<{ document: GuideVerificationDocument }>(
    "/api/v1/guide/verification-documents",
    { method: "POST", body },
  );
}

export async function replaceGuideVerificationDocument(documentId: string, file: File) {
  const body = new FormData();
  body.append("file", file);
  return mediaRequest<{ document: GuideVerificationDocument }>(
    `/api/v1/guide/verification-documents/${encodeURIComponent(documentId)}`,
    { method: "PUT", body },
  );
}

export async function deleteGuideVerificationDocument(documentId: string) {
  return mediaRequest<{ id: string; reviewStatus: "PURGED" }>(
    `/api/v1/guide/verification-documents/${encodeURIComponent(documentId)}`,
    { method: "DELETE" },
  );
}

export async function downloadGuideVerificationDocument(documentId: string) {
  const response = await authenticatedFetch(
    `/api/v1/guide/verification-documents/${encodeURIComponent(documentId)}/content`,
  );
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as {
      error?: { code?: string; message?: string };
    };
    throw new GuideApiError(
      payload.error?.message ?? "We could not retrieve this verification document.",
      response.status,
      payload.error?.code ?? "REQUEST_FAILED",
    );
  }
  return response.blob();
}

export function missingGuideApplicationFields(fields: GuideApplicationFields): string[] {
  const missing: string[] = [];
  if (!fields.displayName.trim()) missing.push("Display name");
  if ((fields.bio ?? "").trim().length < 30) missing.push("Biography (at least 30 characters)");
  if (fields.languages.length === 0) missing.push("At least one language");
  if (fields.guidingSpecializations.length === 0) missing.push("At least one specialization");
  if (fields.serviceAreas.length === 0) missing.push("At least one service area");
  if ((fields.experienceSummary ?? "").trim().length < 20)
    missing.push("Relevant guiding experience (at least 20 characters)");
  return missing;
}

export function splitApplicationList(value: string): string[] {
  const seen = new Set<string>();
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => {
      const normalized = item.toLocaleLowerCase("en");
      if (!item || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
}
