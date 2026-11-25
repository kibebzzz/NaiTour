import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  buildRequestQuery,
  cancelTouristRequest,
  createTouristRequest,
  decideGuideRequest,
  fetchGuideBusinessContact,
  fetchGuideRequest,
  fetchGuideRequests,
  fetchTouristRequest,
  fetchTouristRequests,
  updateGuideBusinessContact,
  TouristGuideRequestApiError,
} from "../src/api/tourist-guide-requests.ts";
import { setAuthSession, type AuthSession } from "../src/api/session.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  setAuthSession(null);
});

const ids = {
  request: "a12c999a-f1da-4d28-9e5b-0903d01fb855",
  service: "b12c999a-f1da-4d28-9e5b-0903d01fb855",
  guide: "c12c999a-f1da-4d28-9e5b-0903d01fb855",
};
const touristSession: AuthSession = {
  accessToken: "memory-only-tourist-token",
  user: {
    id: "tourist-id",
    email: "tourist@example.test",
    role: "TOURIST",
    profile: { displayName: "Tourist" },
  },
};
const guideSession: AuthSession = {
  accessToken: "memory-only-guide-token",
  user: {
    id: "guide-id",
    email: "guide@example.test",
    role: "GUIDE",
    profile: { displayName: "Guide" },
  },
};

// Mirrors request-service.ts toRequestView() and its role-specific contact/tourist fields.
const requestResponse = {
  id: ids.request,
  status: "PENDING",
  message: "Could you tell me more about this experience?",
  preferredDate: "2026-12-20",
  service: {
    id: ids.service,
    title: "Nairobi heritage walk",
    revision: 3,
    serviceArea: "Nairobi CBD",
  },
  guide: { id: ids.guide, displayName: "Local Guide", isVerified: true },
  cancellationMessage: null,
  events: [
    {
      type: "CREATED",
      fromStatus: null,
      toStatus: "PENDING",
      response: null,
      actor: "TOURIST",
      createdAt: "2026-11-24T08:00:00.000Z",
    },
  ],
  businessContact: null,
  createdAt: "2026-11-24T08:00:00.000Z",
  updatedAt: "2026-11-24T08:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("tourist-guide request API client", () => {
  it("encodes bounded list filters for both participant inboxes", () => {
    const query = buildRequestQuery({ page: 2, pageSize: 10, status: "PENDING" });
    assert.equal(query.get("page"), "2");
    assert.equal(query.get("pageSize"), "10");
    assert.equal(query.get("status"), "PENDING");
  });

  it("submits a tourist inquiry and reads its real serialized response shape", async () => {
    setAuthSession(touristSession);
    let url = "";
    let method = "";
    let body = "";
    let authorization = "";
    globalThis.fetch = async (input, init) => {
      url = String(input);
      method = String(init?.method ?? "GET");
      body = String(init?.body ?? "");
      authorization = new Headers(init?.headers).get("Authorization") ?? "";
      return jsonResponse(
        { request: { ...requestResponse, privateReviewerNote: "never returned to user" } },
        201,
      );
    };

    const created = await createTouristRequest({
      serviceId: ids.service,
      message: requestResponse.message,
      preferredDate: requestResponse.preferredDate,
    });
    assert.equal(url, "/api/v1/tourist/requests");
    assert.equal(method, "POST");
    assert.deepEqual(JSON.parse(body), {
      serviceId: ids.service,
      message: requestResponse.message,
      preferredDate: requestResponse.preferredDate,
    });
    assert.equal(authorization, "Bearer memory-only-tourist-token");
    assert.equal(created.id, ids.request);
    assert.equal(created.service.id, ids.service);
    assert.equal(created.guide.id, ids.guide);
    assert.equal("privateReviewerNote" in created, false);
    assert.equal("businessContact" in created && created.businessContact, null);
  });

  it("parses paginated list and detail responses for both scoped endpoints", async () => {
    setAuthSession(touristSession);
    const listPaths: string[] = [];
    globalThis.fetch = async (input) => {
      const path = String(input);
      listPaths.push(path);
      return path.includes("?")
        ? jsonResponse({
            requests: [requestResponse],
            pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
          })
        : jsonResponse({ request: requestResponse });
    };
    const touristList = await fetchTouristRequests({ page: 1, pageSize: 10 });
    assert.equal(touristList.requests[0]?.service.title, "Nairobi heritage walk");
    assert.equal(touristList.pagination.totalItems, 1);
    assert.deepEqual(await fetchTouristRequest(ids.request), touristList.requests[0]);
    assert.ok(listPaths.some((path) => path.startsWith("/api/v1/tourist/requests?")));

    setAuthSession(guideSession);
    globalThis.fetch = async (input) => {
      const path = String(input);
      assert.match(path, /^\/api\/v1\/guide\/requests/);
      const guideRequest = { ...requestResponse, tourist: { displayName: "Tourist" } };
      return path.includes("?")
        ? jsonResponse({
            requests: [guideRequest],
            pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
          })
        : jsonResponse({ request: guideRequest });
    };
    const guideList = await fetchGuideRequests({ page: 1, pageSize: 10, status: "PENDING" });
    assert.equal(guideList.requests[0]?.tourist?.displayName, "Tourist");
    assert.equal((await fetchGuideRequest(ids.request)).tourist?.displayName, "Tourist");
  });

  it("keeps historical inquiries readable when a public destination ID is unavailable", async () => {
    setAuthSession(touristSession);
    globalThis.fetch = async () =>
      jsonResponse({
        request: {
          ...requestResponse,
          service: { ...requestResponse.service, id: null },
          guide: { ...requestResponse.guide, id: undefined },
        },
      });
    const result = await fetchTouristRequest(ids.request);
    assert.equal(result.service.id, null);
    assert.equal(result.guide.id, null);
  });

  it("sends cancellation and guide decisions using the implemented action payloads", async () => {
    setAuthSession(touristSession);
    const calls: Array<{ url: string; method: string; body: string }> = [];
    globalThis.fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: String(init?.method),
        body: String(init?.body ?? ""),
      });
      return jsonResponse({ request: requestResponse });
    };
    await cancelTouristRequest(ids.request);
    setAuthSession(guideSession);
    await decideGuideRequest(ids.request, "accept", "Happy to help.");
    assert.deepEqual(
      calls.map(({ url, method, body }) => ({ url, method, body: JSON.parse(body) })),
      [
        { url: `/api/v1/tourist/requests/${ids.request}/cancel`, method: "POST", body: {} },
        {
          url: `/api/v1/guide/requests/${ids.request}/accept`,
          method: "POST",
          body: { response: "Happy to help." },
        },
      ],
    );
  });

  it("accepts only the contact fields returned for an accepted tourist request", async () => {
    setAuthSession(touristSession);
    const accepted = {
      ...requestResponse,
      status: "ACCEPTED",
      acceptedAt: "2026-11-24T09:00:00.000Z",
      businessContact: {
        businessPhone: "+254712345678",
        whatsappPhone: "+254712345678",
        whatsappUrl: "https://wa.me/254712345678",
        privateAccountPhone: "+254700000000",
      },
      events: [
        ...requestResponse.events,
        {
          type: "ACCEPTED",
          fromStatus: "PENDING",
          toStatus: "ACCEPTED",
          response: "I can help with this inquiry.",
          actor: "GUIDE",
          createdAt: "2026-11-24T09:00:00.000Z",
        },
      ],
    };
    globalThis.fetch = async () => jsonResponse({ request: accepted });
    const result = await fetchTouristRequest(ids.request);
    assert.deepEqual(result.businessContact, {
      businessPhone: "+254712345678",
      whatsappPhone: "+254712345678",
      whatsappUrl: "https://wa.me/254712345678",
    });
    assert.equal("privateAccountPhone" in result.businessContact!, false);
  });

  it("reads and updates the guide's separate business contact preferences", async () => {
    setAuthSession(guideSession);
    const calls: Array<{ url: string; method: string; body: string }> = [];
    const contact = {
      businessPhone: "+254712345678",
      whatsappPhone: "+254712345678",
      sharingEnabled: true,
      visibility: "AFTER_ACCEPTANCE",
      updatedAt: "2026-11-24T08:00:00.000Z",
    };
    globalThis.fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: String(init?.method ?? "GET"),
        body: String(init?.body ?? ""),
      });
      return jsonResponse({ contact });
    };
    assert.deepEqual(await fetchGuideBusinessContact(), contact);
    const saved = await updateGuideBusinessContact({
      businessPhone: contact.businessPhone,
      whatsappPhone: contact.whatsappPhone,
      sharingEnabled: contact.sharingEnabled,
      visibility: contact.visibility,
    });
    assert.equal(saved.sharingEnabled, true);
    assert.equal(calls[0]?.url, "/api/v1/guide/business-contact");
    assert.equal(calls[1]?.method, "PATCH");
  });

  it("handles duplicate active requests as an explicit non-success", async () => {
    setAuthSession(touristSession);
    globalThis.fetch = async () =>
      jsonResponse(
        {
          error: {
            code: "ACTIVE_REQUEST_EXISTS",
            message: "You already have an active request for this service.",
          },
        },
        409,
      );
    await assert.rejects(
      createTouristRequest({ serviceId: ids.service, message: "Please contact me." }),
      (error: unknown) => {
        assert.ok(error instanceof TouristGuideRequestApiError);
        assert.equal(error.status, 409);
        assert.equal(error.code, "ACTIVE_REQUEST_EXISTS");
        return true;
      },
    );
  });

  it("rejects malformed payloads and validates external WhatsApp targets", async () => {
    setAuthSession(touristSession);
    globalThis.fetch = async () =>
      jsonResponse({
        request: {
          ...requestResponse,
          businessContact: {
            businessPhone: null,
            whatsappPhone: null,
            whatsappUrl: "https://evil.example/",
          },
        },
      });
    await assert.rejects(fetchTouristRequest(ids.request), /unexpected request/i);
  });
});
