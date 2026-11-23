import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  buildPublicGuideServiceQuery,
  fetchPublicGuideService,
  fetchPublicGuideServices,
  formatPublicServicePrice,
  PublicGuideServiceApiError,
} from "../src/api/public-guide-services.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const guideId = "e12c999a-f1da-4d28-9e5b-0903d01fb855";
const serviceId = "a12c999a-f1da-4d28-9e5b-0903d01fb855";
const service = {
  id: serviceId,
  title: "Nairobi heritage walk",
  description: "A guide-led walk through local history and architecture.",
  serviceArea: "Nairobi CBD",
  durationMinutes: 180,
  price: "2500.00",
  currency: "KES",
  languages: ["English", "Kiswahili"],
  availabilityDescription: "General information only; no live booking slots.",
  attraction: {
    id: "f12c999a-f1da-4d28-9e5b-0903d01fb855",
    slug: "nairobi-national-museum",
    name: "Nairobi National Museum",
  },
  guide: {
    id: guideId,
    displayName: "Nairobi Guide",
    bio: "A public guide biography.",
    languages: ["English", "Kiswahili"],
    guidingSpecializations: ["Heritage"],
    serviceAreas: ["Nairobi CBD"],
    experienceSummary: "Local guiding experience.",
    isVerified: true,
    profilePhotoUrl: `/api/v1/guides/${guideId}/profile-photo`,
  },
};

describe("public guide service discovery client", () => {
  it("builds encoded bounded discovery filters", () => {
    const query = buildPublicGuideServiceQuery({
      q: "  Nairobi & culture ",
      language: "Kiswahili",
      serviceArea: "Karen",
      attraction: "Forest",
      page: 2,
      pageSize: 12,
      sort: "price-asc",
    });
    assert.equal(query.get("q"), "Nairobi & culture");
    assert.equal(query.get("page"), "2");
    assert.equal(query.get("pageSize"), "12");
    assert.equal(query.get("serviceArea"), "Karen");
    assert.equal(query.get("sort"), "price-asc");
    assert.equal(buildPublicGuideServiceQuery({ q: " " }).has("q"), false);
  });

  it("requests public lists without caching and returns only the public allowlist", async () => {
    let requestedUrl = "";
    let requestedCache = "";
    globalThis.fetch = async (input, init) => {
      requestedUrl = String(input);
      requestedCache = init?.cache ?? "";
      return new Response(
        JSON.stringify({
          services: [
            {
              ...service,
              privateReviewNote: "private reviewer note",
              applicantFeedback: "private applicant feedback",
              verificationDocuments: [{ storageKey: "private-storage-key" }],
              history: [{ actorUserId: "private-reviewer-id" }],
              guide: { ...service.guide, email: "guide@example.test", phone: "+254700000000" },
            },
          ],
          pagination: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const result = await fetchPublicGuideServices({ q: "Nairobi", language: "English" });
    assert.match(requestedUrl, /^\/api\/v1\/guide-services\?/);
    assert.equal(new URL(requestedUrl, "http://localhost").searchParams.get("q"), "Nairobi");
    assert.equal(requestedCache, "no-store");
    assert.deepEqual(result.services[0], service);
    assert.equal("privateReviewNote" in result.services[0]!, false);
    assert.equal("email" in result.services[0]!.guide, false);
    assert.equal("history" in result.services[0]!, false);
  });

  it("loads details with no-store and rejects unavailable or non-verified guide data generically", async () => {
    let requestedCache = "";
    globalThis.fetch = async (_input, init) => {
      requestedCache = init?.cache ?? "";
      return new Response(JSON.stringify({ service }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    assert.deepEqual(await fetchPublicGuideService(serviceId), service);
    assert.equal(requestedCache, "no-store");

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ service: { ...service, guide: { ...service.guide, isVerified: false } } }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    await assert.rejects(fetchPublicGuideService(serviceId), /not available/i);

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ error: { code: "SERVICE_NOT_FOUND", reason: "private status" } }),
        {
          status: 404,
          headers: { "Content-Type": "application/json" },
        },
      );
    await assert.rejects(fetchPublicGuideService(serviceId), /not available/i);
  });

  it("distinguishes a missing price from an explicit zero price", () => {
    assert.equal(formatPublicServicePrice(null), "Price not listed");
    assert.equal(formatPublicServicePrice("0.00"), "Free");
    assert.equal(formatPublicServicePrice("2500.00"), "KES 2,500.00");
    assert.equal(formatPublicServicePrice("invalid"), "Price not listed");
  });

  it("reports temporary network errors without exposing response details", async () => {
    globalThis.fetch = async () => {
      throw new Error("private transport detail");
    };
    await assert.rejects(fetchPublicGuideServices(), (error: unknown) => {
      assert.ok(error instanceof PublicGuideServiceApiError);
      assert.equal(error.status, 0);
      assert.equal(error.message.includes("private transport detail"), false);
      return true;
    });
  });
});
