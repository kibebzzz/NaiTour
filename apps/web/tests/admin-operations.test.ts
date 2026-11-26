import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  fetchAdminBookings,
  fetchAdminPayments,
  fetchAdminUsers,
  setAdminUserActive,
} from "../src/api/admin-operations.ts";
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

describe("Phase 9.4 ADMIN page access and navigation", () => {
  it("mounts Users and read-only oversight routes behind the ADMIN workspace gate", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const nav = await readFile(
      new URL("../src/components/AdminWorkspaceNav.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      app,
      /path === "\/admin\/users"[\s\S]*?requiredRole="ADMIN"[\s\S]*?<AdminUsersPage/,
    );
    assert.match(
      app,
      /path === "\/admin\/oversight"[\s\S]*?requiredRole="ADMIN"[\s\S]*?<AdminOversightPage/,
    );
    assert.match(nav, /Users.*\/admin\/users.*available: true/);
    assert.match(nav, /Bookings & Payments.*\/admin\/oversight.*available: true/);
    assert.doesNotMatch(nav, /Coming soon/);
  });

  it("provides account rationale, session-revocation disclosure, and read-only payment histories", async () => {
    const users = await readFile(new URL("../src/views/AdminUsers.tsx", import.meta.url), "utf8");
    const oversight = await readFile(
      new URL("../src/views/AdminOversight.tsx", import.meta.url),
      "utf8",
    );
    assert.match(users, /Required rationale/);
    assert.match(users, /Deactivation revokes every\s+active session/);
    assert.match(users, /does not restore revoked sessions/);
    assert.match(users, /Recent administrator audit events/);
    assert.match(oversight, /Read-only operational records/);
    assert.match(oversight, /No actions here can change booking or payment states/);
    assert.match(oversight, /Payment status history/);
    assert.match(oversight, /Local simulation/);
    assert.doesNotMatch(oversight, /setAdminUserActive|initiate.*Payment|mark.*Succeeded/i);
  });
});

describe("ADMIN operations API client", () => {
  it("uses bounded no-store account and financial oversight endpoints", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes("/users?"))
        return Response.json({
          items: [
            {
              id: "user-id",
              emailHint: "t***@example.test",
              role: "TOURIST",
              isActive: true,
              displayName: "Synthetic Tourist",
              guideVerificationStatus: null,
              createdAt: "2026-11-01T10:00:00.000Z",
              updatedAt: "2026-11-01T10:00:00.000Z",
            },
          ],
          pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
        });
      if (url.includes("/bookings?"))
        return Response.json({
          items: [],
          pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
        });
      if (url.includes("/payments?"))
        return Response.json({
          items: [],
          pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
        });
      return Response.json({ account: { id: "user-id", role: "TOURIST", isActive: false } });
    };
    try {
      const users = await fetchAdminUsers({
        page: 1,
        pageSize: 20,
        q: "tourist@example.test",
        role: "TOURIST",
        active: "true",
      });
      await fetchAdminBookings({ page: 1, pageSize: 20, status: "CONFIRMED" });
      await fetchAdminPayments({ page: 1, pageSize: 20, status: "SUCCEEDED" });
      assert.equal(users.items[0]?.emailHint, "t***@example.test");
      assert.equal(calls.length, 3);
      assert.match(calls[0]!.url, /q=tourist%40example\.test/);
      assert.match(calls[1]!.url, /status=CONFIRMED/);
      assert.match(calls[2]!.url, /status=SUCCEEDED/);
      for (const call of calls) {
        assert.equal(call.init?.cache, "no-store");
        assert.equal(
          new Headers(call.init?.headers).get("Authorization"),
          `Bearer ${adminSession.accessToken}`,
        );
      }
      assert.equal(JSON.stringify(users).includes("tourist@example.test"), false);
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("sends only a rationale for explicit account activation decisions", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    let body = "";
    let method = "";
    globalThis.fetch = async (_input, init) => {
      method = init?.method ?? "";
      body = String(init?.body);
      return Response.json({ account: { id: "user-id", role: "GUIDE", isActive: false } });
    };
    try {
      await setAdminUserActive("user-id", false, "Synthetic account no longer in use.");
      assert.equal(method, "POST");
      assert.deepEqual(JSON.parse(body), { reason: "Synthetic account no longer in use." });
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });

  it("rejects malformed page data instead of quietly showing incomplete records", async () => {
    const originalFetch = globalThis.fetch;
    setAuthSession(adminSession);
    globalThis.fetch = async () =>
      Response.json({
        items: [],
        pagination: { page: 0, pageSize: 20, totalItems: 0, totalPages: 0 },
      });
    try {
      await assert.rejects(fetchAdminUsers({ page: 1, pageSize: 20 }), /unexpected pagination/i);
    } finally {
      globalThis.fetch = originalFetch;
      setAuthSession(null);
    }
  });
});
