import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  archiveGuideService,
  buildGuideServiceQuery,
  createGuideService,
  fetchGuideService,
  fetchGuideServices,
  submitGuideService,
  updateGuideService,
} from "../src/api/guide-services.ts";
import { setAuthSession, type AuthSession } from "../src/api/session.ts";
import {
  canSubmitGuideService,
  emptyGuideServiceFields,
  getGuideServiceSubmissionBlockers,
  splitServiceLanguages,
} from "../src/views/guide-services-ux.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  setAuthSession(null);
});

const session: AuthSession = {
  accessToken: "memory-only-guide-token",
  user: {
    id: "guide-id",
    email: "guide@example.test",
    role: "GUIDE",
    profile: { displayName: "Nairobi Guide" },
  },
};

const service = {
  id: "e12c999a-f1da-4d28-9e5b-0903d01fb855",
  title: "Nairobi heritage walk",
  description: "A guided walk through Nairobi's history, architecture and local stories.",
  serviceArea: "Nairobi CBD",
  attractionId: null,
  attraction: null,
  durationMinutes: 180,
  price: "2500.00",
  currency: "KES",
  languages: ["English", "Kiswahili"],
  availabilityDescription: null,
  status: "DRAFT",
  revision: 1,
  submittedRevision: null,
  submittedAt: null,
  publishedAt: null,
  createdAt: "2026-11-21T09:00:00.000Z",
  updatedAt: "2026-11-21T09:00:00.000Z",
  history: [],
};

const completeFields = {
  title: service.title,
  description: service.description,
  serviceArea: service.serviceArea,
  attractionId: null,
  durationMinutes: 180,
  price: "2500.00",
  languages: ["English", "Kiswahili"],
  availabilityDescription: null,
};

const listItem = Object.fromEntries(Object.entries(service).filter(([key]) => key !== "history"));

describe("guide service frontend", () => {
  it("requires complete service details and current guide verification before submission", () => {
    assert.deepEqual(getGuideServiceSubmissionBlockers(emptyGuideServiceFields), [
      "Title (at least 5 characters)",
      "Description (at least 30 characters)",
      "Service area",
      "At least one language",
    ]);
    assert.equal(canSubmitGuideService(completeFields, "DRAFT"), false);
    assert.equal(canSubmitGuideService(completeFields, "VERIFIED"), true);
  });

  it("parses comma-separated languages without duplicates", () => {
    assert.deepEqual(splitServiceLanguages("English, Kiswahili, english, ,"), [
      "English",
      "Kiswahili",
    ]);
  });

  it("builds bounded private list query parameters", () => {
    const query = buildGuideServiceQuery({
      page: 2,
      pageSize: 10,
      status: "DRAFT",
      q: " City walk ",
    });
    assert.equal(query.get("page"), "2");
    assert.equal(query.get("status"), "DRAFT");
    assert.equal(query.get("q"), " City walk ");
  });

  it("uses authenticated private endpoints and strips review internals from responses", async () => {
    const requests: Array<{ url: string; method: string; authorization: string }> = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      requests.push({
        url,
        method,
        authorization: new Headers(init?.headers).get("Authorization") ?? "",
      });
      let responseService = service;
      if (url.includes("/submit")) responseService = { ...service, status: "PENDING" };
      else if (url.includes("/archive")) responseService = { ...service, status: "ARCHIVED" };
      else if (method === "PATCH")
        responseService = { ...service, title: "Updated title", revision: 2 };
      return new Response(
        JSON.stringify({
          service: {
            ...responseService,
            privateReviewNote: "never expose this",
            reviewedByUserId: "admin-id",
          },
          services: [{ ...listItem, privateReviewNote: "never expose this" }],
          pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    setAuthSession(session);

    const listed = await fetchGuideServices({ status: "DRAFT" });
    const created = await createGuideService(completeFields);
    const opened = await fetchGuideService(service.id);
    const updated = await updateGuideService(service.id, { title: "Updated title" });
    const submitted = await submitGuideService(service.id);
    const archived = await archiveGuideService(service.id);

    assert.equal(listed.services[0].title, service.title);
    assert.equal(listed.services[0].attractionId, null);
    assert.equal("history" in listed.services[0], false);
    assert.equal(created.title, service.title);
    assert.equal(opened.attractionId, null);
    assert.equal(updated.revision, 2);
    assert.equal("privateReviewNote" in created, false);
    assert.equal("reviewedByUserId" in updated, false);
    assert.equal(submitted.status, "PENDING");
    assert.equal(archived.status, "ARCHIVED");
    assert.equal(requests.length, 6);
    assert.ok(requests.every((item) => item.authorization === "Bearer memory-only-guide-token"));
    assert.deepEqual(
      requests.map((item) => item.method),
      ["GET", "POST", "GET", "PATCH", "POST", "POST"],
    );
    assert.ok(requests.every((item) => item.url.startsWith("/api/v1/guide/services")));
  });

  it("rejects malformed service API payloads", async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ service: { id: "unexpected" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    setAuthSession(session);
    await assert.rejects(createGuideService(completeFields), /unexpected service response/);
  });

  it("surfaces failed saves as errors instead of accepting them as successful drafts", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          error: { code: "VALIDATION_ERROR", message: "Check the service title." },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    setAuthSession(session);
    await assert.rejects(
      createGuideService(completeFields),
      (error: unknown) =>
        error instanceof Error &&
        error.message === "Check the service title." &&
        "status" in error &&
        error.status === 400,
    );
  });
});
