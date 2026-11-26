import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BookingStatus, PaymentStatus } from "../generated/prisma/client.ts";
import { env } from "../config/env.ts";

const db = vi.hoisted(() => ({
  authSessionFindUnique: vi.fn(),
  authSessionUpdateMany: vi.fn(),
  guideProfileCount: vi.fn(),
  guideServiceCount: vi.fn(),
  attractionCount: vi.fn(),
  activityCount: vi.fn(),
  userCount: vi.fn(),
  bookingGroupBy: vi.fn(),
  paymentGroupBy: vi.fn(),
}));

vi.mock("../db/prisma.ts", () => ({
  prisma: {
    authSession: {
      findUnique: db.authSessionFindUnique,
      updateMany: db.authSessionUpdateMany,
    },
    guideProfile: { count: db.guideProfileCount },
    guideService: { count: db.guideServiceCount },
    attraction: { count: db.attractionCount },
    activity: { count: db.activityCount },
    user: { count: db.userCount },
    booking: { groupBy: db.bookingGroupBy },
    payment: { groupBy: db.paymentGroupBy },
  },
}));

type TestRole = "ADMIN" | "GUIDE" | "TOURIST";
const principals = new Map<string, { id: string; role: TestRole }>();

async function tokenFor(role: TestRole) {
  const id = randomUUID();
  const sessionId = randomUUID();
  principals.set(sessionId, { id, role });
  return new SignJWT({ role, sid: sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(id)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}

describe("ADMIN overview endpoint", () => {
  beforeEach(() => {
    principals.clear();
    vi.clearAllMocks();
    db.authSessionUpdateMany.mockResolvedValue({ count: 1 });
    db.authSessionFindUnique.mockImplementation(async (args: { where: { id: string } }) => {
      const principal = principals.get(args.where.id);
      if (!principal) return null;
      return {
        userId: principal.id,
        roleAtCreation: principal.role,
        lastUsedAt: new Date(),
        absoluteExpiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        user: { role: principal.role, isActive: true },
      };
    });
    for (const mock of [
      db.guideProfileCount,
      db.guideServiceCount,
      db.attractionCount,
      db.activityCount,
      db.userCount,
    ])
      mock.mockResolvedValue(0);
    db.bookingGroupBy.mockResolvedValue([]);
    db.paymentGroupBy.mockResolvedValue([]);
  });

  it("denies anonymous, TOURIST and GUIDE access before querying overview data", async () => {
    const { app } = await import("../app.ts");
    expect((await request(app).get("/api/v1/admin/overview")).status).toBe(401);
    expect(
      (
        await request(app)
          .get("/api/v1/admin/overview")
          .set("Authorization", `Bearer ${await tokenFor("TOURIST")}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/v1/admin/overview")
          .set("Authorization", `Bearer ${await tokenFor("GUIDE")}`)
      ).status,
    ).toBe(403);
    expect(db.guideProfileCount).not.toHaveBeenCalled();
  });

  it("returns a no-store, typed aggregate response to an authenticated ADMIN", async () => {
    db.guideProfileCount.mockResolvedValueOnce(2).mockResolvedValueOnce(6);
    db.guideServiceCount.mockResolvedValue(3);
    db.attractionCount.mockResolvedValue(9);
    db.activityCount.mockResolvedValue(7);
    db.userCount.mockResolvedValue(31);
    db.bookingGroupBy.mockResolvedValue([
      { status: BookingStatus.CONFIRMED, _count: { _all: 2 } },
      { status: BookingStatus.PENDING_GUIDE, _count: { _all: 4 } },
    ]);
    db.paymentGroupBy.mockResolvedValue([{ status: PaymentStatus.SUCCEEDED, _count: { _all: 2 } }]);
    const { app } = await import("../app.ts");

    const response = await request(app)
      .get("/api/v1/admin/overview")
      .set("Authorization", `Bearer ${await tokenFor("ADMIN")}`);

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.body.metrics).toEqual({
      pendingGuideApplications: 2,
      pendingGuideServices: 3,
      verifiedGuides: 6,
      publishedAttractions: 9,
      publishedActivities: 7,
      activeUsers: 31,
    });
    expect(response.body.bookingsByStatus.PENDING_GUIDE).toBe(4);
    expect(response.body.bookingsByStatus.CONFIRMED).toBe(2);
    expect(response.body.paymentsByStatus.SUCCEEDED).toBe(2);
    expect(JSON.stringify(response.body)).not.toMatch(/email|phone|document|privateNote|amount/i);
  });

  it("returns stable zero values for empty booking and payment groups", async () => {
    const { app } = await import("../app.ts");
    const response = await request(app)
      .get("/api/v1/admin/overview")
      .set("Authorization", `Bearer ${await tokenFor("ADMIN")}`);

    expect(response.status).toBe(200);
    expect(response.body.bookingsByStatus).toEqual(
      Object.fromEntries(Object.values(BookingStatus).map((status) => [status, 0])),
    );
    expect(response.body.paymentsByStatus).toEqual(
      Object.fromEntries(Object.values(PaymentStatus).map((status) => [status, 0])),
    );
  });
});
