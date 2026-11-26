import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  AdminModerationApiError,
  fetchGuideApplication,
  fetchGuideApplications,
  fetchGuideService,
  fetchGuideServices,
  submitGuideApplicationDecision,
  submitGuideEvidenceDecision,
  submitGuideServiceDecision,
} from "../src/api/admin-moderation.ts";
import { setAuthSession } from "../src/api/session.ts";

const adminSession = {
  accessToken: "synthetic-admin-access-token",
  user: {
    id: "60000000-0000-4000-8000-000000000001",
    email: "admin@example.test",
    role: "ADMIN" as const,
    profile: null,
  },
};

function guideQueueItem() {
  return {
    guideUserId: "70000000-0000-4000-8000-000000000001",
    email: "guide@example.test",
    isActive: true,
    displayName: "Synthetic Guide",
    verificationStatus: "PENDING",
    submittedAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-11-20T10:00:00.000Z",
    documentCount: 1,
    photoCount: 1,
  };
}

function applicationDetail() {
  return {
    application: {
      guideUserId: "70000000-0000-4000-8000-000000000001",
      email: "guide@example.test",
      accountActive: true,
      accountRole: "GUIDE",
      accountCreatedAt: "2026-01-01T10:00:00.000Z",
      displayName: "Synthetic Guide",
      bio: "Synthetic test profile.",
      phone: null,
      languages: ["English"],
      guidingSpecializations: ["Nature"],
      serviceAreas: ["Nairobi"],
      experienceSummary: "Synthetic experience.",
      verificationStatus: "PENDING",
      submittedAt: "2026-11-20T10:00:00.000Z",
      verifiedAt: null,
      verifiedByUserId: null,
      publicPhotoAssetId: null,
      unexpectedPrivateStorageKey: "must-not-survive-client-allowlist",
    },
    documents: [
      {
        id: "80000000-0000-4000-8000-000000000001",
        guideUserId: "70000000-0000-4000-8000-000000000001",
        documentType: "IDENTITY",
        mimeType: "application/pdf",
        byteSize: 1000,
        reviewStatus: "PENDING",
        uploadedAt: "2026-11-20T10:00:00.000Z",
        reviewedAt: null,
        reviewedByUserId: null,
        applicantFeedback: null,
        privateReviewNote: null,
        retentionDeleteAfter: null,
        retentionHoldReason: null,
        purgedAt: null,
        storageKey: "must-not-survive-client-allowlist",
        contentUrl: "/api/v1/admin/guide-verification-documents/private/content",
      },
    ],
    photos: [
      {
        id: "90000000-0000-4000-8000-000000000001",
        guideUserId: "70000000-0000-4000-8000-000000000001",
        mimeType: "image/webp",
        byteSize: 500,
        width: 400,
        height: 400,
        reviewStatus: "PENDING",
        uploadedAt: "2026-11-20T10:00:00.000Z",
        reviewedAt: null,
        reviewedByUserId: null,
        applicantFeedback: null,
        privateReviewNote: "private note",
        storageKey: "must-not-survive-client-allowlist",
        contentUrl: "/api/v1/admin/guide-profile-photos/private/content",
      },
    ],
    history: [
      {
        id: "a0000000-0000-4000-8000-000000000001",
        actorUserId: "60000000-0000-4000-8000-000000000001",
        eventType: "APPLICATION_SUBMITTED",
        fromStatus: "DRAFT",
        toStatus: "PENDING",
        privateNote: null,
        applicantFeedback: null,
        createdAt: "2026-11-20T10:00:00.000Z",
      },
    ],
    limits: { historyTruncated: false, documentsTruncated: false, photosTruncated: false },
  };
}

function serviceQueueItem() {
  return {
    id: "b0000000-0000-4000-8000-000000000001",
    guideUserId: "70000000-0000-4000-8000-000000000001",
    title: "Synthetic Nairobi Walk",
    description: "Synthetic service description.",
    serviceArea: "Nairobi",
    attractionId: "c0000000-0000-4000-8000-000000000001",
    durationMinutes: 120,
    price: "2500.00",
    currency: "KES",
    languages: ["English"],
    availabilityDescription: "Contact the guide to discuss dates.",
    status: "PENDING",
    revision: 2,
    submittedRevision: 2,
    submittedAt: "2026-11-20T10:00:00.000Z",
    publishedAt: null,
    createdAt: "2026-11-19T10:00:00.000Z",
    updatedAt: "2026-11-20T10:00:00.000Z",
    guide: {
      displayName: "Synthetic Guide",
      verificationStatus: "VERIFIED",
      verifiedAt: "2026-10-01T10:00:00.000Z",
      accountActive: true,
      userId: "70000000-0000-4000-8000-000000000001",
      role: "GUIDE",
      bio: "Synthetic profile.",
      languages: ["English"],
      specializations: ["Nature"],
      serviceAreas: ["Nairobi"],
      experienceSummary: "Synthetic experience.",
      phone: "must-not-be-rendered",
    },
    attraction: {
      id: "c0000000-0000-4000-8000-000000000001",
      slug: "synthetic-attraction",
      name: "Synthetic Attraction",
      status: "PUBLISHED",
      categoryActive: true,
    },
    approvedGuideVerifiedAt: "2026-10-01T10:00:00.000Z",
    reviewedAt: null,
    reviewedByUserId: null,
    applicantFeedback: null,
    privateReviewNote: null,
    history: [],
    contact: "must-not-survive-client-allowlist",
  };
}

describe("Phase 9.2 administrator moderation routes", () => {
  it("gates guide and service queues/details behind the ADMIN workspace", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /adminGuideModerationMatch\s*\|\|\s*adminServiceModerationMatch/);
    assert.match(app, /requiredRole="ADMIN"[\s\S]*?<AdminModerationPage route=\{path\}/);
    assert.match(app, /const adminGuideModerationMatch = path\.match\(\/\^\\\/admin\\\/guides/);
    assert.match(app, /const adminServiceModerationMatch = path\.match\(\/\^\\\/admin\\\/services/);
  });

  it("provides accessible review navigation with audited memory-only raster evidence previews", async () => {
    const page = await readFile(
      new URL("../src/views/AdminModeration.tsx", import.meta.url),
      "utf8",
    );
    const nav = await readFile(
      new URL("../src/components/AdminWorkspaceNav.tsx", import.meta.url),
      "utf8",
    );
    assert.match(nav, /Guide Applications.*\/admin\/guides/);
    assert.match(nav, /Guide Services.*\/admin\/services/);
    const api = await readFile(new URL("../src/api/admin-moderation.ts", import.meta.url), "utf8");
    assert.match(page, /Private evidence review is audited/);
    assert.match(page, /PDF preview is unavailable/);
    assert.match(page, /fetchGuideEvidencePreview/);
    assert.match(page, /URL\.createObjectURL/);
    assert.match(page, /URL\.revokeObjectURL/);
    assert.match(api, /cache: "no-store"/);
    assert.match(api, /guide-profile-photos/);
    assert.match(page, /window\.confirm/);
    assert.match(page, /Applicant-facing feedback/);
    assert.match(page, /aria-busy="true"/);
    assert.match(page, /role="alert"/);
    assert.match(page, /action !== "approve" && action/);
    assert.match(page, /alt=\{`Private \$\{item\.kind\} preview`\}/);
    assert.doesNotMatch(page, /contentUrl|window\.open/);
  });
});

describe("Phase 9.2 moderation API contracts", () => {
  it("loads the guide queue with supported filtering and private no-store requests", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    let requestedUrl = "";
    let requestInit: RequestInit | undefined;
    globalThis.fetch = async (input, init) => {
      requestedUrl = String(input);
      requestInit = init;
      return Response.json({
        items: [guideQueueItem()],
        pagination: { page: 1, pageSize: 20, totalItems: 1 },
      });
    };
    try {
      const result = await fetchGuideApplications({
        page: 1,
        pageSize: 20,
        status: "PENDING",
        q: "Synthetic",
      });
      assert.equal(result.items[0]?.guideUserId, guideQueueItem().guideUserId);
      assert.match(requestedUrl, /status=PENDING/);
      assert.match(requestedUrl, /q=Synthetic/);
      assert.equal(requestInit?.cache, "no-store");
      assert.match(new Headers(requestInit?.headers).get("Authorization") ?? "", /^Bearer /);
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("allowlists guide evidence metadata and drops storage keys and private-content URLs", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    globalThis.fetch = async () => Response.json(applicationDetail());
    try {
      const detail = await fetchGuideApplication(guideQueueItem().guideUserId);
      assert.equal(detail.documents[0]?.reviewStatus, "PENDING");
      assert.equal("storageKey" in (detail.documents[0] ?? {}), false);
      assert.equal("contentUrl" in (detail.documents[0] ?? {}), false);
      assert.equal("privateReviewNote" in (detail.photos[0] ?? {}), false);
      assert.equal("unexpectedPrivateStorageKey" in detail.application, false);
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("loads bounded service queue and allowlists service detail fields and history", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    globalThis.fetch = async (input) =>
      String(input).includes("/admin/guide-services?")
        ? Response.json({
            services: [serviceQueueItem()],
            pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
          })
        : Response.json({ service: serviceQueueItem() });
    try {
      const queue = await fetchGuideServices({
        page: 1,
        pageSize: 20,
        status: "PENDING",
        q: "Walk",
      });
      assert.equal(queue.services[0]?.price, "2500.00");
      assert.equal(queue.pagination.totalPages, 1);
      const detail = await fetchGuideService(serviceQueueItem().id);
      assert.equal(detail.guide.displayName, "Synthetic Guide");
      assert.equal(detail.attraction?.slug, "synthetic-attraction");
      assert.equal("contact" in detail, false);
      assert.equal("phone" in detail.guide, false);
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("surfaces stale-state and authorization API errors rather than treating decisions as successful", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    globalThis.fetch = async () =>
      Response.json(
        {
          error: {
            code: "SERVICE_STATE_CONFLICT",
            message: "Only a pending service can receive this decision.",
          },
        },
        { status: 409 },
      );
    try {
      await assert.rejects(
        fetchGuideServices({ page: 1, pageSize: 20, status: "PENDING" }),
        (error: unknown) => {
          assert.ok(error instanceof AdminModerationApiError);
          assert.equal(error.status, 409);
          assert.match(error.message, /Only a pending service/);
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("sends guide, evidence and service moderation decisions only to existing ADMIN endpoints", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = async (input, init) => {
      requests.push({ url: String(input), init });
      return Response.json({ application: { verificationStatus: "REJECTED" } });
    };
    try {
      await submitGuideApplicationDecision(guideQueueItem().guideUserId, "reject", {
        privateNote: "Synthetic internal finding.",
        applicantFeedback: "Please update your synthetic profile details.",
      });
      await submitGuideApplicationDecision(guideQueueItem().guideUserId, "approve", {
        privateNote: "Synthetic application reviewed.",
        applicantFeedback: "This unsupported approval feedback must be omitted.",
      });
      await submitGuideEvidenceDecision(
        guideQueueItem().guideUserId,
        "documents",
        "80000000-0000-4000-8000-000000000001",
        "reject",
        {
          privateNote: "Synthetic evidence quality issue.",
          applicantFeedback: "Please provide a clearer synthetic file.",
        },
      );
      await submitGuideServiceDecision(serviceQueueItem().id, "approve", {
        privateNote: "Synthetic service reviewed.",
        applicantFeedback: "This unsupported approval feedback must be omitted.",
      });
      assert.match(requests[0]?.url ?? "", /\/api\/v1\/admin\/guide-applications\/.+\/reject$/);
      assert.match(requests[1]?.url ?? "", /\/api\/v1\/admin\/guide-applications\/.+\/approve$/);
      assert.match(requests[2]?.url ?? "", /\/documents\/.+\/reject$/);
      assert.match(requests[3]?.url ?? "", /\/api\/v1\/admin\/guide-services\/.+\/approve$/);
      assert.equal(
        JSON.parse(String(requests[0]?.init?.body)).privateNote,
        "Synthetic internal finding.",
      );
      assert.deepEqual(JSON.parse(String(requests[1]?.init?.body)), {
        privateNote: "Synthetic application reviewed.",
      });
      assert.deepEqual(JSON.parse(String(requests[3]?.init?.body)), {
        privateNote: "Synthetic service reviewed.",
      });
      for (const request of requests) assert.equal(request.init?.cache, "no-store");
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });
});
