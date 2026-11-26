import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  AdminOverviewApiError,
  bookingStatusKeys,
  fetchAdminOverview,
  paymentStatusKeys,
  type AdminOverview,
} from "../src/api/admin.ts";
import { setAuthSession } from "../src/api/session.ts";
import { resolveWorkspaceAccess } from "../src/auth/workspace-access.ts";

const adminSession = {
  accessToken: "synthetic-admin-access-token",
  user: {
    id: "60000000-0000-4000-8000-000000000001",
    email: "admin@example.test",
    role: "ADMIN" as const,
    profile: null,
  },
};

function overviewFixture(): AdminOverview {
  return {
    generatedAt: "2026-11-25T12:00:00.000Z",
    metrics: {
      pendingGuideApplications: 2,
      pendingGuideServices: 3,
      verifiedGuides: 6,
      publishedAttractions: 9,
      publishedActivities: 7,
      activeUsers: 31,
    },
    bookingsByStatus: Object.fromEntries(
      bookingStatusKeys.map((status) => [status, 0]),
    ) as AdminOverview["bookingsByStatus"],
    paymentsByStatus: Object.fromEntries(
      paymentStatusKeys.map((status) => [status, 0]),
    ) as AdminOverview["paymentsByStatus"],
  };
}

describe("ADMIN dashboard route access", () => {
  it("waits for session restoration and cross-tab checks before deciding access", () => {
    assert.equal(resolveWorkspaceAccess("ADMIN", null, "restoring", "idle"), "loading");
    assert.equal(resolveWorkspaceAccess("ADMIN", null, "ready", "syncing"), "loading");
    assert.equal(resolveWorkspaceAccess("ADMIN", null, "error", "idle"), "retry");
  });

  it("allows only ADMIN and denies TOURIST, GUIDE and anonymous roles", () => {
    assert.equal(resolveWorkspaceAccess("ADMIN", "ADMIN", "ready", "idle"), "allowed");
    assert.equal(resolveWorkspaceAccess("ADMIN", "TOURIST", "ready", "idle"), "denied");
    assert.equal(resolveWorkspaceAccess("ADMIN", "GUIDE", "ready", "idle"), "denied");
    assert.equal(resolveWorkspaceAccess("ADMIN", null, "ready", "idle"), "denied");
  });

  it("wires /admin through the ADMIN workspace gate and routes ADMIN login to it", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /path === "\/admin"[\s\S]*?requiredRole="ADMIN"[\s\S]*?<AdminDashboardPage/);
    assert.match(app, /authenticatedSession\.user\.role === "ADMIN"\) navigate\("\/admin"\)/);
    assert.match(app, /session\?\.user\.role === "ADMIN"[\s\S]*?onNavigate\("\/admin"\)/);
    assert.match(app, /type Role = "TOURIST" \| "GUIDE" \| "ADMIN"/);
    assert.match(app, /type RegistrationRole = "TOURIST" \| "GUIDE"/);
  });
});

describe("ADMIN overview API client", () => {
  it("loads and validates the real aggregate response without caching", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    let requestedUrl = "";
    let requestInit: RequestInit | undefined;
    globalThis.fetch = async (input, init) => {
      requestedUrl = String(input);
      requestInit = init;
      return Response.json(overviewFixture());
    };
    try {
      const result = await fetchAdminOverview();
      assert.equal(result.metrics.pendingGuideApplications, 2);
      assert.equal(result.metrics.publishedAttractions, 9);
      assert.equal(result.bookingsByStatus.CONFIRMED, 0);
      assert.equal(result.paymentsByStatus.SUCCEEDED, 0);
      assert.equal(requestedUrl, "/api/v1/admin/overview");
      assert.equal(requestInit?.cache, "no-store");
      assert.equal(
        new Headers(requestInit?.headers).get("Authorization"),
        `Bearer ${adminSession.accessToken}`,
      );
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("surfaces API failures and rejects unexpected or sensitive response fields", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    globalThis.fetch = async () =>
      Response.json(
        { error: { code: "OVERVIEW_FAILED", message: "Overview temporarily unavailable." } },
        { status: 503 },
      );
    try {
      await assert.rejects(fetchAdminOverview(), (error: unknown) => {
        assert.ok(error instanceof AdminOverviewApiError);
        assert.equal(error.status, 503);
        assert.equal(error.message, "Overview temporarily unavailable.");
        return true;
      });

      const privatePayload = { ...overviewFixture(), administratorEmail: "private@example.test" };
      globalThis.fetch = async () => Response.json(privatePayload);
      await assert.rejects(fetchAdminOverview(), (error: unknown) => {
        assert.ok(error instanceof AdminOverviewApiError);
        assert.equal(error.status, 502);
        return true;
      });
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });
});

describe("ADMIN dashboard overview presentation", () => {
  it("renders real count labels, booking/payment breakdowns and explicit upcoming sections", async () => {
    const dashboard = await readFile(
      new URL("../src/views/AdminDashboard.tsx", import.meta.url),
      "utf8",
    );
    const navigation = await readFile(
      new URL("../src/components/AdminWorkspaceNav.tsx", import.meta.url),
      "utf8",
    );
    for (const label of [
      "Pending guide applications",
      "Pending guide services",
      "Active verified guides",
      "Published attractions",
      "Published activities",
      "Active accounts",
      "Bookings by status",
      "Payments by status",
      "No booking records yet.",
      "No payment records yet.",
      "Explore NaiTour",
    ])
      assert.ok(dashboard.includes(label), `Expected dashboard label: ${label}`);
    assert.match(dashboard, /aria-busy="true"/);
    assert.match(dashboard, /role="alert"/);
    assert.match(dashboard, /Retry overview/);
    assert.match(dashboard, /no payment amounts or payment details are displayed/i);
    assert.match(navigation, /Guide Applications.*\/admin\/guides.*available: true/);
    assert.match(navigation, /Guide Services.*\/admin\/services.*available: true/);
    assert.match(navigation, /Users.*\/admin\/users.*available: true/);
    assert.match(navigation, /Bookings & Payments.*\/admin\/oversight.*available: true/);
    assert.doesNotMatch(navigation, /Coming soon/);
  });
});
