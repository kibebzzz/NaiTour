import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../config/env.ts";
import { Prisma } from "../generated/prisma/client.ts";

const db = vi.hoisted(() => ({
  authSessionFindUnique: vi.fn(),
  authSessionUpdateMany: vi.fn(),
  userCount: vi.fn(),
  userFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdateMany: vi.fn(),
  bookingCount: vi.fn(),
  bookingFindMany: vi.fn(),
  bookingFindUnique: vi.fn(),
  paymentCount: vi.fn(),
  paymentFindMany: vi.fn(),
  paymentFindUnique: vi.fn(),
  auditCount: vi.fn(),
  auditFindMany: vi.fn(),
  auditCreate: vi.fn(),
  queryRaw: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("../db/prisma.ts", () => ({
  prisma: {
    authSession: { findUnique: db.authSessionFindUnique, updateMany: db.authSessionUpdateMany },
    user: {
      count: db.userCount,
      findMany: db.userFindMany,
      findUnique: db.userFindUnique,
      updateMany: db.userUpdateMany,
    },
    booking: {
      count: db.bookingCount,
      findMany: db.bookingFindMany,
      findUnique: db.bookingFindUnique,
    },
    payment: {
      count: db.paymentCount,
      findMany: db.paymentFindMany,
      findUnique: db.paymentFindUnique,
    },
    adminAuditEvent: { count: db.auditCount, findMany: db.auditFindMany, create: db.auditCreate },
    $transaction: db.transaction,
  },
}));

type Role = "ADMIN" | "GUIDE" | "TOURIST";
const principals = new Map<string, { id: string; role: Role }>();
async function tokenFor(role: Role) {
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

describe("Phase 9.4 ADMIN operations routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    principals.clear();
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
    for (const fn of [db.authSessionUpdateMany, db.userUpdateMany])
      fn.mockResolvedValue({ count: 1 });
    db.userCount.mockResolvedValue(0);
    db.userFindMany.mockResolvedValue([]);
    db.bookingCount.mockResolvedValue(0);
    db.bookingFindMany.mockResolvedValue([]);
    db.bookingFindUnique.mockResolvedValue(null);
    db.paymentCount.mockResolvedValue(0);
    db.paymentFindMany.mockResolvedValue([]);
    db.paymentFindUnique.mockResolvedValue(null);
    db.auditCount.mockResolvedValue(0);
    db.auditFindMany.mockResolvedValue([]);
    db.auditCreate.mockResolvedValue({ id: randomUUID() });
    db.queryRaw.mockResolvedValue([{ id: randomUUID() }, { id: randomUUID() }]);
    const transaction = {
      $queryRaw: db.queryRaw,
      user: { findUnique: db.userFindUnique, count: db.userCount, updateMany: db.userUpdateMany },
      authSession: { updateMany: db.authSessionUpdateMany },
      adminAuditEvent: { create: db.auditCreate },
    };
    db.transaction.mockImplementation(
      async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction),
    );
  });

  it("denies anonymous, TOURIST and GUIDE sessions across account, booking and payment oversight", async () => {
    const { app } = await import("../app.ts");
    expect((await request(app).get("/api/v1/admin/users")).status).toBe(401);
    for (const role of ["TOURIST", "GUIDE"] as const) {
      const auth = `Bearer ${await tokenFor(role)}`;
      expect(
        (await request(app).get("/api/v1/admin/users").set("Authorization", auth)).status,
      ).toBe(403);
      expect(
        (await request(app).get("/api/v1/admin/bookings").set("Authorization", auth)).status,
      ).toBe(403);
      expect(
        (await request(app).get("/api/v1/admin/payments").set("Authorization", auth)).status,
      ).toBe(403);
    }
    expect(db.userFindMany).not.toHaveBeenCalled();
    expect(db.bookingFindMany).not.toHaveBeenCalled();
  });

  it("returns bounded minimal user fields and rejects excessive page sizes", async () => {
    db.userCount.mockResolvedValue(1);
    db.userFindMany.mockResolvedValue([
      {
        id: randomUUID(),
        email: "tourist@example.test",
        role: "TOURIST",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        guideProfile: null,
        touristProfile: { displayName: "Synthetic Tourist" },
        passwordHash: "never-selected",
      },
    ]);
    const { app } = await import("../app.ts");
    const auth = `Bearer ${await tokenFor("ADMIN")}`;
    const ok = await request(app)
      .get("/api/v1/admin/users?page=1&pageSize=20&active=true")
      .set("Authorization", auth);
    expect(ok.status).toBe(200);
    expect(ok.headers["cache-control"]).toContain("no-store");
    expect(ok.body.items[0]).toMatchObject({
      role: "TOURIST",
      emailHint: "t***@example.test",
      displayName: "Synthetic Tourist",
      isActive: true,
    });
    expect(ok.body.items[0]).not.toHaveProperty("email");
    expect(JSON.stringify(ok.body)).not.toMatch(
      /passwordHash|password_hash|phone|refreshToken|storageKey/,
    );
    expect(
      (await request(app).get("/api/v1/admin/users?pageSize=51").set("Authorization", auth)).status,
    ).toBe(400);
    expect(db.userFindMany).toHaveBeenCalledTimes(1);
  });

  it("revokes sessions and audits deactivation transactionally; reactivation does not revive sessions", async () => {
    const actorId = randomUUID();
    const targetId = randomUUID();
    const sessionId = randomUUID();
    principals.clear();
    principals.set(sessionId, { id: actorId, role: "ADMIN" });
    db.userFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === actorId
        ? { id: actorId, role: "ADMIN", isActive: true }
        : { id: targetId, role: "GUIDE", isActive: true },
    );
    const { app } = await import("../app.ts");
    const auth = `Bearer ${await tokenForExisting(sessionId, actorId, "ADMIN")}`;
    const response = await request(app)
      .post(`/api/v1/admin/users/${targetId}/deactivate`)
      .set("Authorization", auth)
      .send({ reason: "Synthetic testing account is no longer in use." });
    expect(response.status).toBe(200);
    expect(db.authSessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: targetId, revokedAt: null } }),
    );
    expect(db.auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "ACCOUNT_DEACTIVATED",
          targetId,
          actorUserId: actorId,
        }),
      }),
    );
    db.userFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === actorId
        ? { id: actorId, role: "ADMIN", isActive: true }
        : { id: targetId, role: "GUIDE", isActive: false },
    );
    db.authSessionUpdateMany.mockClear();
    const activated = await request(app)
      .post(`/api/v1/admin/users/${targetId}/activate`)
      .set("Authorization", auth)
      .send({ reason: "The synthetic testing account is needed again." });
    expect(activated.status).toBe(200);
    expect(db.authSessionUpdateMany).not.toHaveBeenCalled();
  });

  it("prevents self-deactivation and removal of the last active administrator", async () => {
    const actorId = randomUUID();
    const sessionId = randomUUID();
    principals.set(sessionId, { id: actorId, role: "ADMIN" });
    db.userFindUnique.mockResolvedValue({ id: actorId, role: "ADMIN", isActive: true });
    db.userCount.mockResolvedValue(1);
    const { app } = await import("../app.ts");
    const auth = `Bearer ${await tokenForExisting(sessionId, actorId, "ADMIN")}`;
    const self = await request(app)
      .post(`/api/v1/admin/users/${actorId}/deactivate`)
      .set("Authorization", auth)
      .send({ reason: "Attempting a self deactivation." });
    expect(self.status).toBe(409);
    expect(db.userUpdateMany).not.toHaveBeenCalled();
    const targetId = randomUUID();
    db.userFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === actorId
        ? { id: actorId, role: "ADMIN", isActive: true }
        : { id: targetId, role: "ADMIN", isActive: true },
    );
    const last = await request(app)
      .post(`/api/v1/admin/users/${targetId}/deactivate`)
      .set("Authorization", auth)
      .send({ reason: "Deactivate remaining administrator." });
    expect(last.status).toBe(409);
    expect(last.body.error.code).toBe("LAST_ADMIN_REQUIRED");
    expect(db.userUpdateMany).not.toHaveBeenCalled();
  });

  it("returns a safe conflict for PostgreSQL serialization failures from the adapter", async () => {
    db.transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Synthetic transaction conflict", {
        code: "P2010",
        clientVersion: "test",
        meta: {
          driverAdapterError: {
            cause: { kind: "TransactionWriteConflict", originalCode: "40001" },
          },
        },
      }),
    );
    const { app } = await import("../app.ts");
    const auth = `Bearer ${await tokenFor("ADMIN")}`;
    const response = await request(app)
      .post(`/api/v1/admin/users/${randomUUID()}/deactivate`)
      .set("Authorization", auth)
      .send({ reason: "Synthetic serialization failure regression." });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("CONCURRENT_ACCOUNT_CHANGE");
    expect(JSON.stringify(response.body)).not.toMatch(/40001|query|database/i);
  });

  it("returns read-only booking and payment views without private contact or provider payload data", async () => {
    db.bookingCount.mockResolvedValue(1);
    db.bookingFindMany.mockResolvedValue([
      {
        id: randomUUID(),
        touristUserId: randomUUID(),
        guideUserId: randomUUID(),
        serviceId: randomUUID(),
        status: "CONFIRMED",
        serviceTitleSnapshot: "Synthetic walk",
        servicePriceSnapshot: new Prisma.Decimal("25.00"),
        serviceCurrencySnapshot: "KES",
        requestedStartAt: new Date(),
        requestedParticipantCount: 2,
        proposedTotalAmount: new Prisma.Decimal("50.00"),
        createdAt: new Date(),
        updatedAt: new Date(),
        confirmedAt: new Date(),
        payment: null,
        service: { id: randomUUID(), title: "Current title", status: "PUBLISHED" },
        privatePhone: "+254700000000",
      },
    ]);
    db.paymentCount.mockResolvedValue(1);
    db.paymentFindMany.mockResolvedValue([
      {
        id: randomUUID(),
        bookingId: randomUUID(),
        status: "SUCCEEDED",
        provider: "LOCAL_MOCK",
        amount: new Prisma.Decimal("50.00"),
        currency: "KES",
        termsVersion: 1,
        currentAttemptNumber: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        booking: {
          id: randomUUID(),
          status: "CONFIRMED",
          serviceTitleSnapshot: "Synthetic walk",
          serviceId: randomUUID(),
        },
        providerPayload: { phone: "+254700000000" },
      },
    ]);
    const { app } = await import("../app.ts");
    const auth = `Bearer ${await tokenFor("ADMIN")}`;
    const bookings = await request(app).get("/api/v1/admin/bookings").set("Authorization", auth);
    const payments = await request(app).get("/api/v1/admin/payments").set("Authorization", auth);
    expect(bookings.status).toBe(200);
    expect(payments.status).toBe(200);
    expect(JSON.stringify([bookings.body, payments.body])).not.toMatch(
      /phone|email|providerPayload|providerTransaction|rawPayload/i,
    );
    expect(payments.body.items[0]).toMatchObject({
      status: "SUCCEEDED",
      provider: "LOCAL_MOCK",
      amount: "50.00",
    });
  });

  it("bounds audit listing and exposes no metadata or evidence paths", async () => {
    const { app } = await import("../app.ts");
    const auth = `Bearer ${await tokenFor("ADMIN")}`;
    const response = await request(app)
      .get("/api/v1/admin/audit-events?page=1&pageSize=10")
      .set("Authorization", auth);
    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.body.items).toEqual([]);
    expect(
      (await request(app).get("/api/v1/admin/audit-events?pageSize=500").set("Authorization", auth))
        .status,
    ).toBe(400);
  });
});

async function tokenForExisting(sessionId: string, id: string, role: Role) {
  return new SignJWT({ role, sid: sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(id)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}
