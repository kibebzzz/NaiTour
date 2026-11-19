import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  fetchContentDetail,
  fetchAllMapLocations,
  fetchMapLocations,
  formatTourismPrice,
  isSafeOfficialVisitorInformationUrl,
} from "../src/api/tourism.ts";
import {
  createOsmDirectionsUrl,
  createOsmLocationUrl,
  escapeLeafletHtml,
  groupNearbyAttractions,
  haversineDistanceMeters,
} from "../src/maps/geo.ts";

const originalFetch = globalThis.fetch;
const motionStyles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
function verifiedMapItem(
  id: string,
  latitude: number,
  longitude = 0,
  attractionId = id,
  name = `Gate ${id}`,
) {
  return {
    location: {
      locationType: "VERIFIED_ENTRANCE" as const,
      id,
      identifier: id,
      name,
      latitude,
      longitude,
      visitorAccessNotes: null,
      accuracyMeters: null,
      verifiedAt: null,
    },
    attraction: {
      id: attractionId,
      slug: attractionId,
      name: attractionId,
      locationName: "Nairobi",
      category: { slug: "parks-nature", name: "Parks and nature" },
    },
  };
}
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("discovery motion accessibility", () => {
  it("keeps scroll reveals visible until an observed section enters", () => {
    assert.match(
      motionStyles,
      /\.naitour-reveal\[data-motion-state="entering"\]\s*\{\s*animation:\s*naitour-section-arrive/,
    );
    assert.doesNotMatch(
      motionStyles,
      /\.naitour-reveal\s*\{[^}]*\b(?:opacity|visibility):\s*(?:0|hidden)/,
    );
  });

  it("disables nonessential motion for reduced-motion users", () => {
    assert.match(motionStyles, /@media \(prefers-reduced-motion: no-preference\)/);
    assert.match(
      motionStyles,
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.naitour-reveal\[data-motion-state="entering"\][\s\S]*?animation:\s*none !important/,
    );
  });

  it("limits card hover movement to fine hover pointers", () => {
    assert.match(
      motionStyles,
      /@media \(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\)/,
    );
  });
});

describe("tourism discovery presentation data", () => {
  it("states that an unset or invalid amount is not listed", () => {
    assert.equal(
      formatTourismPrice({ entryFee: null, price: null, currency: "KES" }),
      "Price not listed",
    );
    assert.equal(
      formatTourismPrice({ entryFee: "not-a-price", currency: "KES" }),
      "Price not listed",
    );
  });

  it("formats a listed amount in the record currency", () => {
    assert.match(formatTourismPrice({ entryFee: "550.00", currency: "KES" }), /550\.00/);
    assert.match(formatTourismPrice({ price: "25.00", currency: "USD" }), /25\.00/);
  });

  it("accepts only HTTPS information links without credentials", () => {
    assert.equal(
      isSafeOfficialVisitorInformationUrl("https://kws.go.ke/visitor-information"),
      true,
    );
    assert.equal(isSafeOfficialVisitorInformationUrl("javascript:alert(1)"), false);
    assert.equal(isSafeOfficialVisitorInformationUrl("https://user:pass@kws.go.ke/visitor"), false);
  });

  it("keeps only public detail fields and sanitizes an unsafe source URL", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          attraction: {
            id: "test-id",
            slug: "test-attraction",
            name: "Test attraction",
            description: "Public description",
            locationName: "Nairobi",
            imageReferences: [],
            currency: "KES",
            category: { id: "category-id", slug: "test", name: "Test" },
            officialVisitorInformationUrl: "javascript:alert(1)",
            entrances: [
              {
                locationType: "VERIFIED_ENTRANCE",
                id: "entrance-id",
                identifier: "main-gate",
                name: "Main visitor gate",
                latitude: -1.28,
                longitude: 36.82,
                visitorAccessNotes: "Use the marked public entrance.",
                accuracyMeters: 10,
                verifiedAt: "2026-11-18T00:00:00.000Z",
                reviewNotes: "Internal review note",
                verifiedByUserId: "reviewer-id",
              },
            ],
            sources: [{ publisher: "private metadata", supportedFacts: ["internal fact"] }],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const attraction = await fetchContentDetail("attractions", "test-attraction");
    assert.equal(attraction.officialVisitorInformationUrl, null);
    assert.equal("sources" in attraction, false);
    assert.equal("supportedFacts" in attraction, false);
    assert.equal(attraction.entrances?.[0].name, "Main visitor gate");
    assert.equal("reviewNotes" in (attraction.entrances?.[0] ?? {}), false);
    assert.equal("verifiedByUserId" in (attraction.entrances?.[0] ?? {}), false);
  });

  it("parses a sourced general point without exposing its evidence notes", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          attraction: {
            id: "general-attraction-id",
            slug: "general-attraction",
            name: "General attraction",
            description: "Public description",
            locationName: "Nairobi",
            imageReferences: [],
            currency: "KES",
            category: { id: "category-id", slug: "test", name: "Test" },
            entrances: [],
            mapLocations: [
              {
                locationType: "GENERAL_ATTRACTION_POINT",
                id: "general-location-id",
                name: "Approximate attraction point",
                latitude: -1.24732,
                longitude: 36.81725,
                accuracyMeters: 250,
                source: {
                  url: "https://example.org/location",
                  publisher: "Reliable source",
                  checkedAt: "2026-11-18",
                },
                supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const attraction = await fetchContentDetail("attractions", "general-attraction");
    assert.equal(attraction.mapLocations?.[0].locationType, "GENERAL_ATTRACTION_POINT");
    assert.equal(attraction.mapLocations?.[0].name, "Approximate attraction point");
    assert.equal("supportedFacts" in (attraction.mapLocations?.[0] ?? {}), false);
  });
});

describe("verified map discovery", () => {
  it("validates the public paginated map response and discards invalid coordinates", async () => {
    globalThis.fetch = async (input) => {
      assert.match(String(input), /\/api\/v1\/attractions\/map\?page=2&pageSize=100/);
      return new Response(
        JSON.stringify({
          items: [
            {
              location: {
                locationType: "VERIFIED_ENTRANCE",
                id: "entrance-1",
                identifier: "main-gate",
                name: "Main visitor gate",
                latitude: -1.28,
                longitude: 36.82,
                visitorAccessNotes: "Use the visitor entrance.",
                accuracyMeters: 12,
                verifiedAt: "2026-11-18T00:00:00.000Z",
              },
              attraction: {
                id: "attraction-1",
                slug: "verified-attraction",
                name: "Verified attraction",
                locationName: "Nairobi",
                category: { slug: "parks-nature", name: "Parks and nature" },
              },
            },
            {
              location: {
                locationType: "VERIFIED_ENTRANCE",
                id: "bad-entrance",
                identifier: "bad-point",
                name: "Invalid point",
                latitude: 91,
                longitude: 36.82,
              },
              attraction: {
                id: "attraction-2",
                slug: "bad-attraction",
                name: "Invalid attraction",
                locationName: null,
                category: { slug: "parks-nature", name: "Parks and nature" },
              },
            },
          ],
          pagination: { page: 2, pageSize: 100, totalItems: 101, totalPages: 2 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const result = await fetchMapLocations(2);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].location.id, "entrance-1");
    assert.equal(result.pagination.totalPages, 2);
  });

  it("parses general attraction points as a distinct, sourced location type", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              location: {
                locationType: "GENERAL_ATTRACTION_POINT",
                id: "general-point-id",
                name: "Approximate attraction point",
                latitude: -1.24732,
                longitude: 36.81725,
                visitorAccessNotes: null,
                accuracyMeters: 250,
                source: {
                  url: "https://example.org/location",
                  publisher: "Reliable source",
                  checkedAt: "2026-11-18",
                },
              },
              attraction: {
                id: "general-attraction-id",
                slug: "general-attraction",
                name: "General attraction",
                locationName: "Nairobi",
                category: { slug: "parks-nature", name: "Parks and nature" },
              },
            },
          ],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const result = await fetchMapLocations();
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].location.locationType, "GENERAL_ATTRACTION_POINT");
    assert.equal(result.items[0].location.name, "Approximate attraction point");
  });

  it("loads every map page before nearby filtering so later-page attractions are not omitted", async () => {
    const requests: number[] = [];
    const createItem = (id: string, latitude: number) =>
      verifiedMapItem(`entrance-${id}`, latitude, 0, `attraction-${id}`, `Attraction ${id}`);
    globalThis.fetch = async (input) => {
      const url = new URL(String(input), "http://localhost");
      const page = Number(url.searchParams.get("page"));
      requests.push(page);
      const items =
        page === 1
          ? Array.from({ length: 100 }, (_, index) => createItem(`far-${index}`, 1 + index / 1000))
          : [createItem("near-on-second-page", 0.01)];
      return new Response(
        JSON.stringify({
          items,
          pagination: { page, pageSize: 100, totalItems: 101, totalPages: 2 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const complete = await fetchAllMapLocations();
    const nearby = groupNearbyAttractions(complete.items, { latitude: 0, longitude: 0 }, 5);
    assert.deepEqual(requests, [1, 2]);
    assert.equal(complete.items.length, 101);
    assert.deepEqual(
      nearby.map(({ attraction }) => attraction.id),
      ["attraction-near-on-second-page"],
    );
  });

  it("rejects inconsistent map pagination instead of silently using a partial catalog", async () => {
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      return new Response(
        JSON.stringify({
          items: [],
          pagination: { page: 1, pageSize: 100, totalItems: 101, totalPages: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    await assert.rejects(fetchAllMapLocations(), /inconsistent map pagination/);
    assert.equal(requests, 1);
  });

  it("calculates Haversine distances and sorts each attraction by its nearest entrance", () => {
    const origin = { latitude: 0, longitude: 0 };
    const oneDegreeNorth = { latitude: 1, longitude: 0 };
    const distance = haversineDistanceMeters(origin, oneDegreeNorth);
    assert.ok(distance > 111_000 && distance < 112_000);

    const entries = [
      verifiedMapItem("far-gate", 1, 0, "forest", "Far gate"),
      verifiedMapItem("near-gate", 0.1, 0, "forest", "Near gate"),
      verifiedMapItem("closer-attraction", 0.05, 0, "garden", "Main gate"),
    ];

    const sorted = groupNearbyAttractions(entries, origin);
    assert.deepEqual(
      sorted.map(({ attraction }) => attraction.id),
      ["garden", "forest"],
    );
    assert.equal(sorted[1].locations.length, 2);
    assert.equal(sorted[1].nearestLocation.location.id, "near-gate");
  });

  it("includes an attraction exactly on the selected radius boundary", () => {
    const origin = { latitude: 0, longitude: 0 };
    const boundaryLatitude = (5_000 / 6_371_000) * (180 / Math.PI);
    const boundary = verifiedMapItem(
      "boundary-gate",
      boundaryLatitude,
      0,
      "boundary-attraction",
      "Boundary gate",
    );
    const justOutside = {
      ...boundary,
      location: {
        ...boundary.location,
        id: "outside-gate",
        latitude: boundaryLatitude + 0.000001,
      },
      attraction: {
        ...boundary.attraction,
        id: "outside-attraction",
        slug: "outside-attraction",
      },
    };

    const results = groupNearbyAttractions([boundary, justOutside], origin, 5);
    assert.ok(haversineDistanceMeters(origin, boundary.location) <= 5_000 + 0.000001);
    assert.deepEqual(
      results.map(({ attraction }) => attraction.id),
      ["boundary-attraction"],
    );
  });

  it("uses the nearest of multiple entrances and applies the radius to map/list entrances", () => {
    const origin = { latitude: 0, longitude: 0 };
    const entrance = (id: string, attractionId: string, latitude: number, name: string) =>
      verifiedMapItem(id, latitude, 0, attractionId, name);
    const entries = [
      entrance("forest-far-gate", "forest", 0.07, "Far gate"),
      entrance("forest-near-gate", "forest", 0.02, "Near gate"),
      entrance("other-gate", "other", 0.06, "Other gate"),
    ];

    const results = groupNearbyAttractions(entries, origin, 5);
    assert.deepEqual(
      results.map(({ attraction }) => attraction.id),
      ["forest"],
    );
    assert.equal(results[0].nearestLocation.location.id, "forest-near-gate");
    assert.deepEqual(
      results[0].locations.map(({ location }) => location.id),
      ["forest-near-gate"],
    );
  });

  it("updates results when the radius changes and keeps All distances nearest-first", () => {
    const origin = { latitude: 0, longitude: 0 };
    const entrance = (id: string, latitude: number) =>
      verifiedMapItem(`gate-${id}`, latitude, 0, id, id);
    const entries = [entrance("far", 0.12), entrance("near", 0.01), entrance("middle", 0.06)];
    const fiveKm = groupNearbyAttractions(entries, origin, 5);
    const tenKm = groupNearbyAttractions(entries, origin, 10);
    const allDistances = groupNearbyAttractions(entries, origin, null);

    assert.deepEqual(
      fiveKm.map(({ attraction }) => attraction.id),
      ["near"],
    );
    assert.deepEqual(
      tenKm.map(({ attraction }) => attraction.id),
      ["near", "middle"],
    );
    assert.deepEqual(
      allDistances.map(({ attraction }) => attraction.id),
      ["near", "middle", "far"],
    );
  });

  it("creates external links for verified destinations and directions only from provided origin coordinates", () => {
    const destination = { latitude: -1.29, longitude: 36.82 };
    const place = new URL(createOsmLocationUrl(destination));
    assert.equal(place.origin, "https://www.openstreetmap.org");
    assert.equal(place.searchParams.get("mlat"), String(destination.latitude));
    assert.equal(place.searchParams.has("route"), false);

    const origin = { latitude: -1.28, longitude: 36.81 };
    const directions = new URL(createOsmDirectionsUrl(origin, destination));
    assert.equal(directions.origin, "https://www.openstreetmap.org");
    assert.match(directions.searchParams.get("route") ?? "", /-1\.28,36\.81;-1\.29,36\.82/);
    assert.equal(
      escapeLeafletHtml(`<a title="x">&'</a>`),
      "&lt;a title=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;",
    );
  });
});
