import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import {
  hashRefreshCredential,
  REFRESH_CONCURRENCY_GRACE_MS,
  SESSION_ABSOLUTE_LIFETIME_MS,
} from "../../src/auth/sessions.ts";
import { hashPassword } from "../../src/auth/password.ts";
import { env } from "../../src/config/env.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";
import { authRequestHeaders } from "./auth-test-utils.ts";

const generatedEmails: string[] = [];
const password = "NaiTour-session-integration-2026";
const configuredDatabase = new URL(env.DATABASE_URL);
if (
  process.env.NODE_ENV !== "test" ||
  configuredDatabase.pathname !== "/naitour_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(configuredDatabase.hostname)
) {
  throw new Error("Session integration tests require the isolated local naitour_test database.");
}

function uniqueEmail() {
  const email = `auth-session-${randomUUID()}@example.test`;
  generatedEmails.push(email);
  return email;
}

function cookieHeader(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers["set-cookie"] as string[] | undefined;
  const cookie = setCookie?.find((value) => value.startsWith("naitour_refresh="));
  if (!cookie) throw new Error("Expected an authentication refresh cookie.");
  return cookie.split(";", 1)[0];
}

function cookieValue(cookie: string) {
  return cookie.slice("naitour_refresh=".length);
}

function authPost(path: string, cookie?: string) {
  const call = request(app).post(path).set(authRequestHeaders);
  if (cookie) call.set("Cookie", cookie);
  return call.send({});
}

async function registerGuide() {
  const response = await request(app).post("/api/v1/auth/register").set(authRequestHeaders).send({
    email: uniqueEmail(),
    password,
    displayName: "Session Test Guide",
    role: "GUIDE",
  });
  expect(response.status).toBe(201);
  return response;
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated session test database.");
  }
});

afterEach(async () => {
  if (generatedEmails.length) {
    await prisma.user.deleteMany({ where: { email: { in: [...generatedEmails] } } });
    generatedEmails.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("server-controlled authentication sessions", () => {
  it("creates hash-only sessions and sets a restricted HttpOnly cookie for registration and ADMIN login", async () => {
    const guide = await registerGuide();
    const guideCookie = cookieHeader(guide);
    expect(guideCookie).toMatch(/^naitour_refresh=[A-Za-z0-9_-]{40,}$/);
    expect(guide.headers["set-cookie"][0]).toContain("HttpOnly");
    expect(guide.headers["set-cookie"][0]).toContain("SameSite=Lax");
    expect(guide.headers["set-cookie"][0]).toContain("Path=/api/v1/auth");
    expect(guide.headers["set-cookie"][0]).not.toContain("; Secure");
    expect(guide.body).not.toHaveProperty("refreshToken");
    expect(JSON.stringify(guide.body)).not.toContain(cookieValue(guideCookie));

    const session = await prisma.authSession.findFirstOrThrow({
      where: { userId: guide.body.user.id },
      include: { refreshTokens: true },
    });
    expect(session.roleAtCreation).toBe("GUIDE");
    expect(session.absoluteExpiresAt.getTime() - session.createdAt.getTime()).toBeCloseTo(
      SESSION_ABSOLUTE_LIFETIME_MS,
      -3,
    );
    expect(session.refreshTokens[0].tokenHash).toBe(
      hashRefreshCredential(cookieValue(guideCookie)),
    );
    expect(session.refreshTokens[0].tokenHash).not.toBe(cookieValue(guideCookie));

    const admin = await prisma.user.create({
      data: {
        email: uniqueEmail(),
        passwordHash: await hashPassword(password),
        role: "ADMIN",
      },
    });
    const adminLogin = await request(app)
      .post("/api/v1/auth/login")
      .set(authRequestHeaders)
      .send({ email: admin.email, password });
    expect(adminLogin.status).toBe(200);
    expect(cookieHeader(adminLogin)).toMatch(/^naitour_refresh=/);
    expect(adminLogin.body.user.role).toBe("ADMIN");
  });

  it("rotates refresh credentials and revokes a session when a consumed credential is replayed", async () => {
    const registration = await registerGuide();
    const oldCookie = cookieHeader(registration);
    const oldValue = cookieValue(oldCookie);
    const refreshed = await authPost("/api/v1/auth/refresh", oldCookie);

    expect(refreshed.status).toBe(200);
    const newCookie = cookieHeader(refreshed);
    expect(cookieValue(newCookie)).not.toBe(oldValue);
    expect(refreshed.body.user.role).toBe("GUIDE");

    const oldRow = await prisma.authRefreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshCredential(oldValue) },
    });
    expect(oldRow.consumedAt).not.toBeNull();

    await prisma.authRefreshToken.update({
      where: { tokenHash: hashRefreshCredential(oldValue) },
      data: { consumedAt: new Date(Date.now() - REFRESH_CONCURRENCY_GRACE_MS - 1) },
    });
    const replay = await authPost("/api/v1/auth/refresh", oldCookie);
    expect(replay.status).toBe(401);
    const session = await prisma.authSession.findUniqueOrThrow({ where: { id: oldRow.sessionId } });
    expect(session.revokedAt).not.toBeNull();

    const protectedAfterReplay = await request(app)
      .get("/api/v1/guide/application")
      .set("Authorization", `Bearer ${refreshed.body.accessToken}`);
    expect(protectedAfterReplay.status).toBe(401);
  });

  it("does not revoke a session when two refresh requests race with the same cookie", async () => {
    const registration = await registerGuide();
    const cookie = cookieHeader(registration);
    const results = await Promise.all([
      authPost("/api/v1/auth/refresh", cookie),
      authPost("/api/v1/auth/refresh", cookie),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(results.find((result) => result.status === 409)?.headers["set-cookie"]).toBeUndefined();

    const token = await prisma.authRefreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshCredential(cookieValue(cookie)) },
    });
    const session = await prisma.authSession.findUniqueOrThrow({ where: { id: token.sessionId } });
    expect(token.consumedAt).not.toBeNull();
    expect(session.revokedAt).toBeNull();
  });

  it("revokes on idle expiry, deactivation, and role changes", async () => {
    const idle = await registerGuide();
    const idleCookie = cookieHeader(idle);
    const idleSession = await prisma.authSession.findFirstOrThrow({
      where: { userId: idle.body.user.id },
    });
    await prisma.authSession.update({
      where: { id: idleSession.id },
      data: { lastUsedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    });
    expect((await authPost("/api/v1/auth/refresh", idleCookie)).status).toBe(401);

    const inactive = await registerGuide();
    const inactiveCookie = cookieHeader(inactive);
    await prisma.user.update({ where: { id: inactive.body.user.id }, data: { isActive: false } });
    expect((await authPost("/api/v1/auth/refresh", inactiveCookie)).status).toBe(401);
    expect(
      (
        await request(app)
          .get("/api/v1/guide/application")
          .set("Authorization", `Bearer ${inactive.body.accessToken}`)
      ).status,
    ).toBe(401);
    await prisma.user.update({ where: { id: inactive.body.user.id }, data: { isActive: true } });
    expect(
      (
        await request(app)
          .get("/api/v1/guide/application")
          .set("Authorization", `Bearer ${inactive.body.accessToken}`)
      ).status,
    ).toBe(401);

    const changedRole = await registerGuide();
    const changedRoleCookie = cookieHeader(changedRole);
    await prisma.user.update({
      where: { id: changedRole.body.user.id },
      data: { role: "TOURIST" },
    });
    expect((await authPost("/api/v1/auth/refresh", changedRoleCookie)).status).toBe(401);
    await prisma.user.update({ where: { id: changedRole.body.user.id }, data: { role: "GUIDE" } });
    expect(
      (
        await request(app)
          .get("/api/v1/guide/application")
          .set("Authorization", `Bearer ${changedRole.body.accessToken}`)
      ).status,
    ).toBe(401);

    const absolute = await registerGuide();
    const absoluteCookie = cookieHeader(absolute);
    const absoluteSession = await prisma.authSession.findFirstOrThrow({
      where: { userId: absolute.body.user.id },
    });
    await prisma.authSession.update({
      where: { id: absoluteSession.id },
      data: { absoluteExpiresAt: new Date(Date.now() - 1) },
    });
    expect((await authPost("/api/v1/auth/refresh", absoluteCookie)).status).toBe(401);
  });

  it("logs out one session without revoking another concurrent session for the same account", async () => {
    const registration = await registerGuide();
    const firstCookie = cookieHeader(registration);
    const login = await request(app)
      .post("/api/v1/auth/login")
      .set(authRequestHeaders)
      .send({ email: registration.body.user.email, password });
    expect(login.status).toBe(200);
    const secondCookie = cookieHeader(login);

    const logout = await authPost("/api/v1/auth/logout", firstCookie);
    expect(logout.status).toBe(204);
    expect(logout.headers["set-cookie"]?.[0]).toContain("naitour_refresh=;");
    expect(logout.headers["set-cookie"]?.[0]).toContain("HttpOnly");
    expect(
      (
        await request(app)
          .get("/api/v1/guide/application")
          .set("Authorization", `Bearer ${registration.body.accessToken}`)
      ).status,
    ).toBe(401);

    const secondAccess = await request(app)
      .get("/api/v1/guide/application")
      .set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(secondAccess.status).toBe(200);
    expect((await authPost("/api/v1/auth/refresh", secondCookie)).status).toBe(200);
  });

  it("rejects missing or foreign Origin and missing custom request headers", async () => {
    const missingOrigin = await request(app)
      .post("/api/v1/auth/register")
      .send({ email: uniqueEmail(), password, displayName: "Rejected", role: "TOURIST" });
    expect(missingOrigin.status).toBe(403);
    expect(missingOrigin.body.error.code).toBe("CSRF_REJECTED");

    const foreignOrigin = await request(app)
      .post("/api/v1/auth/login")
      .set("Origin", "https://attacker.example")
      .set("Content-Type", "application/json")
      .set("X-NaiTour-Request", "1")
      .send({ email: "nobody@example.test", password });
    expect(foreignOrigin.status).toBe(403);

    const missingMarker = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Origin", env.WEB_ORIGIN)
      .set("Content-Type", "application/json")
      .send({});
    expect(missingMarker.status).toBe(403);
  });

  it("allows credentialed CORS only for the configured web origin", async () => {
    const allowed = await request(app).get("/health").set("Origin", env.WEB_ORIGIN);
    expect(allowed.headers["access-control-allow-origin"]).toBe(env.WEB_ORIGIN);
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const foreign = await request(app).get("/health").set("Origin", "https://attacker.example");
    expect(foreign.headers["access-control-allow-origin"]).not.toBe("*");
    expect(foreign.headers["access-control-allow-origin"]).not.toBe("https://attacker.example");
  });

  it("rejects invalid login without creating a session and permits refresh for an ADMIN login", async () => {
    const email = uniqueEmail();
    const invalidLogin = await request(app)
      .post("/api/v1/auth/login")
      .set(authRequestHeaders)
      .send({ email, password });
    expect(invalidLogin.status).toBe(401);
    expect(invalidLogin.headers["set-cookie"]).toBeUndefined();

    const admin = await prisma.user.create({
      data: {
        email: uniqueEmail(),
        passwordHash: await hashPassword(password),
        role: "ADMIN",
      },
    });
    const login = await request(app)
      .post("/api/v1/auth/login")
      .set(authRequestHeaders)
      .send({ email: admin.email, password });
    const refresh = await authPost("/api/v1/auth/refresh", cookieHeader(login));
    expect(login.status).toBe(200);
    expect(refresh.status).toBe(200);
    expect(refresh.body.user.role).toBe("ADMIN");
  });
});
