import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  buildPublicGuideServiceQuery,
  fetchPublicGuideService,
  fetchPublicGuideServices,
  formatPublicServicePrice,
  parsePublicGuideServiceFilters,
  PublicGuideServiceApiError,
} from "../src/api/public-guide-services.ts";

const originalFetch = globalThis.fetch;
const attractionDetailSource = readFileSync(
  new URL("../src/views/Discovery.tsx", import.meta.url),
  "utf8",
);
const discoverySource = attractionDetailSource;
const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const guideProfileSource = readFileSync(
  new URL("../src/views/Guides.tsx", import.meta.url),
  "utf8",
);
const serviceDiscoverySource = readFileSync(
  new URL("../src/views/GuideServiceDiscovery.tsx", import.meta.url),
  "utf8",
);
const previewSource = readFileSync(
  new URL("../src/components/PublicGuideServicePreview.tsx", import.meta.url),
  "utf8",
);
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const guideId = "e12c999a-f1da-4d28-9e5b-0903d01fb855";
const serviceId = "a12c999a-f1da-4d28-9e5b-0903d01fb855";
const categoryId = "c12c999a-f1da-4d28-9e5b-0903d01fb855";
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
      attractionId: "f12c999a-f1da-4d28-9e5b-0903d01fb855",
      categoryId,
      guideId,
      page: 2,
      pageSize: 12,
      sort: "price-asc",
    });
    assert.equal(query.get("q"), "Nairobi & culture");
    assert.equal(query.get("page"), "2");
    assert.equal(query.get("pageSize"), "12");
    assert.equal(query.get("serviceArea"), "Karen");
    assert.equal(query.get("attractionId"), "f12c999a-f1da-4d28-9e5b-0903d01fb855");
    assert.equal(query.get("categoryId"), categoryId);
    assert.equal(query.get("guideId"), guideId);
    assert.equal(query.get("sort"), "price-asc");
    assert.equal(buildPublicGuideServiceQuery({ q: " " }).has("q"), false);
  });

  it("restores contextual attraction and guide filters from direct URLs", () => {
    const filters = parsePublicGuideServiceFilters(
      `?attractionId=f12c999a-f1da-4d28-9e5b-0903d01fb855&categoryId=${categoryId}&guideId=${guideId}&page=3&pageSize=20&sort=price-asc`,
    );
    assert.equal(filters.attractionId, "f12c999a-f1da-4d28-9e5b-0903d01fb855");
    assert.equal(filters.categoryId, categoryId);
    assert.equal(filters.guideId, guideId);
    assert.equal(filters.page, 3);
    assert.equal(filters.pageSize, 20);
    assert.equal(filters.sort, "price-asc");
    assert.equal(parsePublicGuideServiceFilters("?page=-1").page, 1);
    assert.equal(parsePublicGuideServiceFilters("?categoryId=bad").categoryId, undefined);
    assert.equal(parsePublicGuideServiceFilters("?pageSize=100").pageSize, 12);
  });

  it("wires bounded service previews into attraction and guide detail routes", () => {
    assert.match(
      attractionDetailSource,
      /kind === "attractions"[\s\S]*?<PublicGuideServicePreview[\s\S]*?filters=\{\{ attractionId: content\.id \}\}[\s\S]*?viewAllHref=\{`\/services\?attractionId=\$\{encodeURIComponent\(content\.id\)\}`\}/,
    );
    assert.match(
      guideProfileSource,
      /<PublicGuideServicePreview[\s\S]*?heading="Experiences offered by this guide"[\s\S]*?filters=\{\{ guideId: guide\.id \}\}[\s\S]*?viewAllHref=\{`\/services\?guideId=\$\{encodeURIComponent\(guide\.id\)\}`\}/,
    );
    assert.match(previewSource, /page: 1, pageSize: 3, sort: "title"/);
    assert.match(previewSource, /Retry loading experiences/);
    assert.match(previewSource, /emptyMessage/);
    assert.match(previewSource, /guidePath = `\/guides\//);
    assert.match(previewSource, /service\.attraction &&/);
    assert.match(serviceDiscoverySource, /parsePublicGuideServiceFilters\(search\)/);
    assert.match(serviceDiscoverySource, /\[search\][\s\S]*?setFilters\(next\)/);
    assert.match(serviceDiscoverySource, /<option value="">All categories<\/option>/);
    assert.match(serviceDiscoverySource, /categories\.map\(\(category\)/);
    assert.match(
      serviceDiscoverySource,
      /function clearFilters\(\)[\s\S]*?filters\.attractionId[\s\S]*?filters\.guideId/,
    );
    assert.match(serviceDiscoverySource, /function clearContextFilters\(\)/);
    assert.match(serviceDiscoverySource, /page: 1, pageSize: 12/);
    assert.match(serviceDiscoverySource, /No published services match yet/);
    assert.match(appSource, /window\.addEventListener\("popstate"/);
    assert.match(attractionDetailSource, /onClick=\{\(\) => onNavigate\(`\/\$\{kind\}`\)\}/);
    assert.doesNotMatch(attractionDetailSource, /onClick=\{\(\) => window\.history\.back\(\)\}/);
  });

  it("connects all homepage discovery paths to four independently bounded search sections", () => {
    for (const route of ["/attractions", "/activities", "/guides", "/services"]) {
      assert.ok(discoverySource.includes(`onNavigate("${route}")`), `missing home path ${route}`);
    }
    assert.match(discoverySource, /Search attractions, activities, guides and services/);
    assert.match(discoverySource, /role="search"[\s\S]*?unified-search-query/);
    assert.match(discoverySource, /maxLength=\{100\}/);
    assert.match(discoverySource, /search:attractions:[\s\S]*?pageSize: 3/);
    assert.match(discoverySource, /search:activities:[\s\S]*?pageSize: 3/);
    assert.match(
      discoverySource,
      /fetchPublicGuides\(\{ q: query \|\| undefined, page: 1, pageSize: 3 \}/,
    );
    assert.match(discoverySource, /fetchPublicGuideServices\([\s\S]*?page: 1, pageSize: 3/);
    assert.match(discoverySource, /if \(category\) params\.set\("category", category\)/);
    assert.match(discoverySource, /serviceParams\.set\("categoryId", serviceCategoryId\)/);
    assert.match(discoverySource, /title=\{kindLabel\(kind\) \+ " matching your search"\}/);
    assert.match(discoverySource, /Verified guides matching your search/);
    assert.match(discoverySource, /Guided experiences matching your search/);
    assert.match(discoverySource, /function PublicSearchResultsSection/);
    assert.match(discoverySource, /loading \? \([\s\S]*?error \? \([\s\S]*?items\.length \?/);
    assert.match(discoverySource, /retry=\{attractions\.retry\}/);
    assert.match(discoverySource, /retry=\{activities\.retry\}/);
    assert.match(discoverySource, /onRetry=\{guides\.retry\}/);
    assert.match(discoverySource, /viewAllPath=\{serviceViewAll\}/);
    assert.match(
      discoverySource,
      /onNavigate\("\/guides\/" \+ encodeURIComponent\(service\.guide\.id\)\)/,
    );
    assert.match(
      discoverySource,
      /onNavigate\("\/attractions\/" \+ encodeURIComponent\(service\.attraction/,
    );
    assert.match(appSource, /<SearchPage onNavigate=\{navigate\} search=\{search\} \/>/);
    assert.match(appSource, /<GuideDiscoveryPage onNavigate=\{navigate\} search=\{search\} \/>/);
    assert.match(guideProfileSource, /function parseGuideFilters\(search: string\)/);
    assert.ok(guideProfileSource.includes("/guides?"));
    assert.match(guideProfileSource, /\[search\][\s\S]*?setFilters\(next\)/);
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
