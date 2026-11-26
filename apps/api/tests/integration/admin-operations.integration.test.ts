import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { env } from "../../src/config/env.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";
import { authRequestHeaders, createTestAccessToken } from "./auth-test-utils.ts";

const syntheticHash = "phase-9-4-synthetic-admin-operations-fixture";
const ids: string[] = [];
const emails: string[] = [];
function email() {
  const value = `admin-operations-${randomUUID()}@example.test`;
  emails.push(value);
  return value;
}
async function createUser(role: "ADMIN" | "GUIDE" | "TOURIST") {
  const user = await prisma.user.create({
    data: {
      email: email(),
      passwordHash: syntheticHash,
      role,
      ...(role === "GUIDE"
        ? { guideProfile: { create: { displayName: "Synthetic Operations Guide" } } }
        : {}),
    },
  });
  ids.push(user.id);
  return user;
}
async function headers(userId: string, role: "ADMIN" | "GUIDE" | "TOURIST") {
  return {
    ...authRequestHeaders,
    Authorization: `Bearer ${await createTestAccessToken(userId, role)}`,
  };
}

beforeAll(async () => {
  await prisma.$connect();
  const [row] = await prisma.$queryRaw<
    Array<{ database_name: string }>
  >`SELECT current_database() AS database_name`;
  const database = new URL(env.DATABASE_URL);
  if (
    process.env.NODE_ENV !== "test" ||
    database.pathname !== "/naitour_test" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) ||
    row?.database_name !== "naitour_test"
  ) {
    throw new Error(
      "Administrator operations integration tests require isolated local naitour_test.",
    );
  }
});

afterEach(async () => {
  if (ids.length) {
    await prisma.adminAuditEvent.deleteMany({ where: { actorUserId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    ids.length = 0;
  }
  emails.length = 0;
});
afterAll(async () => prisma.$disconnect());

describe("Phase 9.4 account administration and oversight (naitour_test only)", () => {
  it("restricts all new admin endpoints to ADMIN sessions", async () => {
    const guide = await createUser("GUIDE");
    const tourist = await createUser("TOURIST");
    expect((await request(app).get("/api/v1/admin/users")).status).toBe(401);
    for (const user of [guide, tourist]) {
      const auth = await headers(user.id, user.role);
      expect((await request(app).get("/api/v1/admin/users").set(auth)).status).toBe(403);
      expect((await request(app).get("/api/v1/admin/bookings").set(auth)).status).toBe(403);
      expect((await request(app).get("/api/v1/admin/payments").set(auth)).status).toBe(403);
      expect((await request(app).get("/api/v1/admin/audit-events").set(auth)).status).toBe(403);
    }
  });

  it("lists minimal user data and deactivates/reactivates without reviving prior sessions", async () => {
    const admin = await createUser("ADMIN");
    const guide = await createUser("GUIDE");
    const guideSession = await prisma.authSession.create({
      data: {
        userId: guide.id,
        roleAtCreation: "GUIDE",
        absoluteExpiresAt: new Date(Date.now() + 3600000),
      },
    });
    const auth = await headers(admin.id, "ADMIN");
    const listing = await request(app)
      .get("/api/v1/admin/users?page=1&pageSize=10&role=GUIDE")
      .set(auth);
    expect(listing.status).toBe(200);
    expect(listing.headers["cache-control"]).toContain("no-store");
    expect(listing.body.items.find((item: { id: string }) => item.id === guide.id)).toMatchObject({
      emailHint: `${guide.email[0]}***@example.test`,
      role: "GUIDE",
      isActive: true,
      guideVerificationStatus: "DRAFT",
    });
    expect(JSON.stringify(listing.body)).not.toMatch(
      /passwordHash|phone|storageKey|refreshToken|privateReviewNote/,
    );
    const deactivated = await request(app)
      .post(`/api/v1/admin/users/${guide.id}/deactivate`)
      .set(auth)
      .send({ reason: "Synthetic guide test account is retired." });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.account.isActive).toBe(false);
    expect(
      (await prisma.authSession.findUniqueOrThrow({ where: { id: guideSession.id } })).revokedAt,
    ).toBeInstanceOf(Date);
    const activated = await request(app)
      .post(`/api/v1/admin/users/${guide.id}/activate`)
      .set(auth)
      .send({ reason: "Synthetic guide test account is needed again." });
    expect(activated.status).toBe(200);
    expect(activated.body.account.isActive).toBe(true);
    expect(
      (await prisma.authSession.findUniqueOrThrow({ where: { id: guideSession.id } })).revokedAt,
    ).toBeInstanceOf(Date);
    expect(
      await prisma.adminAuditEvent.count({ where: { actorUserId: admin.id, targetId: guide.id } }),
    ).toBe(2);
  });

  it("blocks self-disable and retains an active administrator", async () => {
    const first = await createUser("ADMIN");
    const second = await createUser("ADMIN");
    const syntheticAdminIds = [first.id, second.id];
    const firstAuth = await headers(first.id, "ADMIN");
    const self = await request(app)
      .post(`/api/v1/admin/users/${first.id}/deactivate`)
      .set(firstAuth)
      .send({ reason: "Synthetic self-disable attempt." });
    expect(self.status).toBe(409);
    const disableSecond = await request(app)
      .post(`/api/v1/admin/users/${second.id}/deactivate`)
      .set(firstAuth)
      .send({ reason: "Synthetic administrator retirement." });
    expect(disableSecond.status).toBe(200);
    expect(
      await prisma.user.count({
        where: { id: { in: syntheticAdminIds }, role: "ADMIN", isActive: true },
      }),
    ).toBe(1);
  });

  it("serializes simultaneous administrator deactivations so an active administrator remains", async () => {
    const activeAdminsBefore = await prisma.user.count({
      where: { role: "ADMIN", isActive: true },
    });
    const a = await createUser("ADMIN");
    const b = await createUser("ADMIN");
    const [resultA, resultB] = await Promise.all([
      request(app)
        .post(`/api/v1/admin/users/${b.id}/deactivate`)
        .set(await headers(a.id, "ADMIN"))
        .send({ reason: "Synthetic concurrent admin state test A." }),
      request(app)
        .post(`/api/v1/admin/users/${a.id}/deactivate`)
        .set(await headers(b.id, "ADMIN"))
        .send({ reason: "Synthetic concurrent admin state test B." }),
    ]);
    expect(
      [200, 403, 409],
      JSON.stringify({ status: resultA.status, body: resultA.body }),
    ).toContain(resultA.status);
    expect(
      [200, 403, 409],
      JSON.stringify({ status: resultB.status, body: resultB.body }),
    ).toContain(resultB.status);
    expect(
      await prisma.user.count({ where: { role: "ADMIN", isActive: true } }),
    ).toBeGreaterThanOrEqual(activeAdminsBefore);
  });

  it("provides read-only, bounded booking/payment oversight lists", async () => {
    const admin = await createUser("ADMIN");
    const auth = await headers(admin.id, "ADMIN");
    const bookings = await request(app)
      .get("/api/v1/admin/bookings?page=1&pageSize=10&status=CONFIRMED")
      .set(auth);
    const payments = await request(app)
      .get("/api/v1/admin/payments?page=1&pageSize=10&status=SUCCEEDED")
      .set(auth);
    expect(bookings.status).toBe(200);
    expect(payments.status).toBe(200);
    expect(bookings.body.pagination.pageSize).toBe(10);
    expect(payments.body.pagination.pageSize).toBe(10);
    expect(JSON.stringify([bookings.body, payments.body])).not.toMatch(
      /phone|email|providerPayload|transactionReference|storageKey/i,
    );
    expect((await request(app).get("/api/v1/admin/payments?pageSize=1000").set(auth)).status).toBe(
      400,
    );
  });
});
