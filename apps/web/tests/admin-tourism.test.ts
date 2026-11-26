import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  AdminTourismApiError,
  createAdminActivity,
  createAdminAttraction,
  createAdminCategory,
  createEntrance,
  createEntranceSource,
  createGeneralLocation,
  entranceAction,
  entranceSourceAction,
  fetchAdminActivities,
  fetchAdminAttractions,
  fetchAdminCategories,
  fetchAdminEntrances,
  fetchEntranceSources,
  fetchGeneralLocation,
  setGeneralLocationActive,
  updateAdminActivity,
  updateAdminAttraction,
  updateAdminCategory,
  updateEntrance,
  updateEntranceSource,
  updateGeneralLocation,
} from "../src/api/admin-tourism.ts";
import { setAuthSession } from "../src/api/session.ts";
import { resolveWorkspaceAccess } from "../src/auth/workspace-access.ts";

const adminSession = {
  accessToken: "synthetic-admin-tourism-access-token",
  user: {
    id: "60000000-0000-4000-8000-000000000001",
    email: "admin@example.test",
    role: "ADMIN" as const,
    profile: null,
  },
};

const category = {
  id: "61000000-0000-4000-8000-000000000001",
  name: "Parks and Nature",
  slug: "parks-nature",
  description: null,
  isActive: true,
};

function attractionItem() {
  return {
    id: "62000000-0000-4000-8000-000000000001",
    slug: "karura-forest",
    name: "Karura Forest",
    description: "A city forest.",
    locationName: "Karura",
    address: null,
    visitorAccessInformation: null,
    operatingHours: null,
    entryFee: "0.00",
    currency: "KES",
    imageReferences: [],
    status: "PUBLISHED",
    publishedAt: "2026-01-01T00:00:00.000Z",
    category: { id: category.id, name: category.name, slug: category.slug },
    sources: [
      {
        id: "63000000-0000-4000-8000-000000000001",
        sourceUrl: "https://example.test/karura",
        publisher: "Example operator",
        verifiedAt: "2026-11-20T00:00:00.000Z",
        supportedFacts: ["ATTRACTION_IDENTITY"],
      },
    ],
  };
}

describe("ADMIN tourism route and navigation", () => {
  it("protects /admin/tourism with the existing ADMIN workspace gate", async () => {
    assert.equal(resolveWorkspaceAccess("ADMIN", "ADMIN", "ready", "idle"), "allowed");
    assert.equal(resolveWorkspaceAccess("ADMIN", "TOURIST", "ready", "idle"), "denied");
    assert.equal(resolveWorkspaceAccess("ADMIN", "GUIDE", "ready", "idle"), "denied");
    assert.equal(resolveWorkspaceAccess("ADMIN", null, "ready", "idle"), "denied");
    assert.equal(resolveWorkspaceAccess("ADMIN", null, "restoring", "idle"), "loading");
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const nav = await readFile(
      new URL("../src/components/AdminWorkspaceNav.tsx", import.meta.url),
      "utf8",
    );
    const view = await readFile(new URL("../src/views/AdminTourism.tsx", import.meta.url), "utf8");
    assert.match(
      app,
      /path === "\/admin\/tourism"[\s\S]*?requiredRole="ADMIN"[\s\S]*?<AdminTourismPage/,
    );
    assert.match(nav, /Tourism Management.*\/admin\/tourism.*available: true/);
    for (const label of [
      "Categories",
      "Attractions",
      "Activities",
      "Entrance Verification",
      "General Map Locations",
      "Add category",
      "Add attraction",
      "Add activity",
      "Approve source",
      "Verify entrance",
      "GENERAL_ATTRACTION_POINT",
    ])
      assert.ok(view.includes(label), `Expected tourism workspace label: ${label}`);
    assert.match(view, /aria-current=\{tab === id \? "page" : undefined\}/);
    assert.match(view, /role="alert"/);
  });
});

describe("ADMIN tourism API contracts", () => {
  it("parses category and paginated attraction/activity payloads, including Decimal and provenance fields", async () => {
    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    setAuthSession(adminSession);
    globalThis.fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/categories")) return Response.json({ categories: [category] });
      if (url.includes("/activities")) {
        return Response.json({
          items: [
            {
              ...attractionItem(),
              attractionId: "62000000-0000-4000-8000-000000000001",
              meetingPoint: "Main gate",
              price: "1250.50",
              durationMinutes: 90,
              attraction: {
                id: "62000000-0000-4000-8000-000000000001",
                slug: "karura-forest",
                name: "Karura Forest",
                locationName: "Karura",
                address: null,
              },
            },
          ],
          pagination: { page: 2, pageSize: 20, totalItems: 21 },
        });
      }
      return Response.json({
        items: [attractionItem()],
        pagination: { page: 1, pageSize: 20, totalItems: 1 },
      });
    };
    try {
      const categories = await fetchAdminCategories();
      const attractions = await fetchAdminAttractions({
        page: 1,
        pageSize: 20,
        q: "Karura",
        category: "parks-nature",
        status: "PUBLISHED",
      });
      const activities = await fetchAdminActivities({ page: 2, pageSize: 20, q: "walk" });
      assert.equal(categories[0]?.isActive, true);
      assert.equal(attractions.items[0]?.entryFee, "0.00");
      assert.equal(attractions.items[0]?.operatingHours, null);
      assert.equal(attractions.items[0]?.sources[0]?.publisher, "Example operator");
      assert.equal(activities.items[0]?.price, "1250.50");
      assert.equal(activities.items[0]?.durationMinutes, 90);
      assert.equal(activities.items[0]?.attraction?.slug, "karura-forest");
      assert.equal(activities.pagination.page, 2);
      assert.match(urls[1] ?? "", /category=parks-nature/);
      assert.match(urls[1] ?? "", /status=PUBLISHED/);
      assert.match(urls[1] ?? "", /q=Karura/);
      assert.match(urls[2] ?? "", /page=2/);
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("uses attraction-scoped entrance and provenance APIs and keeps general points distinct", async () => {
    const originalFetch = globalThis.fetch;
    const urls: string[] = [];
    setAuthSession(adminSession);
    globalThis.fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/sources?")) {
        return Response.json({
          items: [
            {
              id: "64000000-0000-4000-8000-000000000001",
              entranceId: "65000000-0000-4000-8000-000000000001",
              sourceUrl: "https://example.test/gate",
              publisher: "Friends of Karura",
              verifiedAt: "2026-11-20T00:00:00.000Z",
              supportedFacts: ["ENTRANCE_IDENTITY", "COORDINATES"],
              status: "PENDING",
              reviewedAt: null,
              reviewNotes: null,
            },
          ],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        });
      }
      if (url.endsWith("/general-location")) {
        return Response.json({
          generalLocation: {
            id: "66000000-0000-4000-8000-000000000001",
            attractionId: "62000000-0000-4000-8000-000000000001",
            locationType: "GENERAL_ATTRACTION_POINT",
            latitude: -1.25,
            longitude: 36.82,
            accuracyMeters: null,
            sourceUrl: "https://example.test/forest",
            publisher: "Example map publisher",
            sourceCheckedAt: "2026-11-20T00:00:00.000Z",
            supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
            isActive: true,
          },
        });
      }
      return Response.json({
        items: [
          {
            id: "65000000-0000-4000-8000-000000000001",
            attractionId: "62000000-0000-4000-8000-000000000001",
            identifier: "gate-a",
            name: "Gate A",
            latitude: -1.24732,
            longitude: 36.81725,
            visitorAccessNotes: null,
            accuracyMeters: null,
            reviewNotes: null,
            verificationStatus: "PENDING",
            verifiedAt: null,
            reviewedAt: null,
            archivedAt: null,
            _count: { sources: 1 },
          },
        ],
        pagination: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
      });
    };
    try {
      const entrances = await fetchAdminEntrances("62000000-0000-4000-8000-000000000001");
      const sources = await fetchEntranceSources(entrances.items[0]!.id);
      const location = await fetchGeneralLocation("62000000-0000-4000-8000-000000000001");
      assert.equal(entrances.items[0]?.verificationStatus, "PENDING");
      assert.equal(sources[0]?.status, "PENDING");
      assert.equal(location?.locationType, "GENERAL_ATTRACTION_POINT");
      assert.equal(location?.isActive, true);
      assert.match(urls[0] ?? "", /\/attractions\/.*\/entrances\?/);
      assert.match(urls[1] ?? "", /\/entrances\/.*\/sources\?/);
      assert.match(urls[2] ?? "", /\/general-location$/);
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("sends category creation through POST and includes backend field validation in errors", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    let requestBody = "";
    globalThis.fetch = async (_input, init) => {
      requestBody = String(init?.body);
      return Response.json(
        {
          category: { ...category, id: "new-category", slug: "new-category", name: "New category" },
        },
        { status: 201 },
      );
    };
    try {
      const created = await createAdminCategory({
        name: "New category",
        slug: "new-category",
        description: null,
      });
      assert.equal(created.slug, "new-category");
      assert.equal(JSON.parse(requestBody).slug, "new-category");
      globalThis.fetch = async () =>
        Response.json(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Please check the submitted fields.",
              fields: [{ field: "slug", message: "Already exists." }],
            },
          },
          { status: 400 },
        );
      await assert.rejects(
        createAdminCategory({ name: "Duplicate", slug: "duplicate", description: null }),
        (error: unknown) => {
          assert.ok(error instanceof AdminTourismApiError);
          assert.equal(error.status, 400);
          assert.match(error.message, /slug: Already exists/);
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("sends supported catalog and location mutations only to existing ADMIN routes", async () => {
    const originalFetch = globalThis.fetch;
    const requests: Array<{ url: string; method: string; body: unknown }> = [];
    setAuthSession(adminSession);
    globalThis.fetch = async (input, init) => {
      requests.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : {},
      });
      const url = String(input);
      if (url.endsWith("/categories/61000000-0000-4000-8000-000000000001")) {
        return Response.json({ category: { ...category, isActive: false } });
      }
      return Response.json({ status: "ok" });
    };
    const attractionId = "62000000-0000-4000-8000-000000000001";
    const entranceId = "65000000-0000-4000-8000-000000000001";
    const sourceId = "64000000-0000-4000-8000-000000000001";
    const locationId = "66000000-0000-4000-8000-000000000001";
    try {
      await updateAdminCategory(category.id, { isActive: false });
      await createAdminAttraction({
        slug: "synthetic-attraction",
        name: "Synthetic",
        description: "Synthetic description",
        locationName: null,
        categoryId: category.id,
        imageReferences: [],
        currency: "KES",
        status: "DRAFT",
      });
      await updateAdminAttraction(attractionId, { status: "PUBLISHED" });
      await createAdminActivity({
        slug: "synthetic-activity",
        name: "Synthetic activity",
        description: "Synthetic description",
        locationName: null,
        categoryId: category.id,
        imageReferences: [],
        currency: "KES",
        status: "DRAFT",
        attractionId,
        meetingPoint: null,
        price: null,
        durationMinutes: null,
      });
      await updateAdminActivity("67000000-0000-4000-8000-000000000001", { status: "DRAFT" });
      await createEntrance(attractionId, {
        identifier: "synthetic-gate",
        name: "Synthetic gate",
        latitude: -1.2,
        longitude: 36.8,
      });
      await updateEntrance(entranceId, { latitude: -1.21, longitude: 36.81 });
      await createEntranceSource(entranceId, {
        sourceUrl: "https://example.test/source",
        publisher: "Example",
        verifiedAt: "2026-11-20",
        supportedFacts: ["COORDINATES"],
      });
      await updateEntranceSource(entranceId, sourceId, { supportedFacts: ["COORDINATES"] });
      await entranceAction(entranceId, "reject", { reviewNotes: "Synthetic review note" });
      await entranceSourceAction(entranceId, sourceId, "approve", {});
      await createGeneralLocation(attractionId, {
        latitude: -1.2,
        longitude: 36.8,
        sourceUrl: "https://example.test/map",
        publisher: "Example",
        sourceCheckedAt: "2026-11-20",
        supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
      });
      await updateGeneralLocation(locationId, {
        latitude: -1.21,
        longitude: 36.81,
        sourceUrl: "https://example.test/map",
        publisher: "Example",
        sourceCheckedAt: "2026-11-20",
        supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
      });
      await setGeneralLocationActive(locationId, false);
      assert.equal(requests.length, 14);
      assert.equal(requests[0]?.method, "PATCH");
      assert.equal(requests[0]?.url, `/api/v1/admin/categories/${category.id}`);
      assert.equal(requests[1]?.url, "/api/v1/admin/attractions");
      assert.equal(requests[2]?.method, "PATCH");
      assert.equal(requests[3]?.url, "/api/v1/admin/activities");
      assert.ok(
        requests.some((request) => request.url.endsWith(`/entrances/${entranceId}/reject`)),
      );
      assert.ok(
        requests.some((request) =>
          request.url.endsWith(`/entrances/${entranceId}/sources/${sourceId}/approve`),
        ),
      );
      assert.ok(
        requests.some((request) =>
          request.url.endsWith(`/general-locations/${locationId}/deactivate`),
        ),
      );
      assert.ok(requests.every((request) => request.url.startsWith("/api/v1/admin/")));
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });
});
