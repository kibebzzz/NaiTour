import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  buildPublicGuideQuery,
  fetchPublicGuide,
  fetchPublicGuides,
  PublicGuideApiError,
} from "../src/api/guides.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const guide = {
  id: "e12c999a-f1da-4d28-9e5b-0903d01fb855",
  displayName: "Nairobi Guide",
  bio: "A guide profile.",
  languages: ["English", "Kiswahili"],
  guidingSpecializations: ["Heritage"],
  serviceAreas: ["Karen"],
  experienceSummary: "Several years of local guiding experience.",
  isVerified: true,
  profilePhotoUrl: "/api/v1/guides/e12c999a-f1da-4d28-9e5b-0903d01fb855/profile-photo",
};

describe("public guide API client", () => {
  it("builds encoded query parameters from public discovery filters", () => {
    const query = buildPublicGuideQuery({
      q: "  Nairobi & culture ",
      language: "Kiswahili",
      specialization: "Heritage",
      serviceArea: "Karen",
      page: 2,
      pageSize: 12,
    });
    assert.equal(query.get("q"), "Nairobi & culture");
    assert.equal(query.get("page"), "2");
    assert.equal(query.get("pageSize"), "12");
    assert.equal(query.get("serviceArea"), "Karen");
    assert.equal(buildPublicGuideQuery({ q: " " }).has("q"), false);
  });

  it("parses only the public allowlist and discards private response properties", async () => {
    let requested = "";
    globalThis.fetch = async (input) => {
      requested = String(input);
      return new Response(
        JSON.stringify({
          guides: [
            {
              ...guide,
              email: "private@example.test",
              phone: "+254700000000",
              storageKey: "secret",
            },
          ],
          pagination: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const result = await fetchPublicGuides({ q: "Nairobi", page: 1 });
    assert.match(requested, /\/api\/v1\/guides\?/);
    assert.deepEqual(result.guides[0], guide);
    assert.equal("email" in result.guides[0], false);
    assert.equal("storageKey" in result.guides[0], false);
  });

  it("rejects an unverified guide and ignores any external photo URL", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          guide: { ...guide, isVerified: false, profilePhotoUrl: "https://example.test/photo" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    await assert.rejects(fetchPublicGuide(guide.id), PublicGuideApiError);
  });

  it("does not turn an unavailable public profile into a private status disclosure", async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { code: "GUIDE_NOT_FOUND" } }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    await assert.rejects(fetchPublicGuide(guide.id), /not available/i);
  });
});
