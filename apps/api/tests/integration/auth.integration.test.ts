import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import request from "supertest";
import { env } from "../../src/config/env.ts";
import { hashPassword, verifyPassword } from "../../src/auth/password.ts";
import { createAccessToken } from "../../src/auth/token.ts";
import { authRequestHeaders, createTestAccessToken } from "./auth-test-utils.ts";
import { prisma } from "../../src/db/prisma.ts";
import { app } from "../../src/app.ts";

const generatedEmails: string[] = [];
const password = "NaiTour-integration-password-2026";

const configuredDatabase = new URL(env.DATABASE_URL);
if (process.env.NODE_ENV !== "test" || configuredDatabase.pathname !== "/naitour_test") {
  throw new Error("Integration tests require the isolated naitour_test database.");
}

function uniqueEmail(): string {
  const email = `integration-${randomUUID()}@example.test`;
  generatedEmails.push(email);
  return email;
}

async function register(role: "TOURIST" | "GUIDE" = "TOURIST", bio?: string) {
  const email = uniqueEmail();
  return request(app)
    .post("/api/v1/auth/register")
    .set(authRequestHeaders)
    .send({
      email,
      password,
      displayName: role === "GUIDE" ? "Integration Guide" : "Integration Tourist",
      role,
      ...(bio ? { bio } : {}),
    });
}

async function signedToken(
  subject: string,
  claims: { issuer?: string; audience?: string; expiresAt?: number } = {},
): Promise<string> {
  return new SignJWT({ role: "TOURIST", sid: randomUUID() })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(subject)
    .setIssuer(claims.issuer ?? env.JWT_ISSUER)
    .setAudience(claims.audience ?? env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(claims.expiresAt ?? "15m")
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}

beforeAll(async () => {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Could not connect to the isolated integration test database.");
  }
});

afterEach(async () => {
  if (generatedEmails.length > 0) {
    await prisma.user.deleteMany({ where: { email: { in: [...generatedEmails] } } });
    generatedEmails.length = 0;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("database-backed authentication and profile integration", () => {
  it("registers and logs in a tourist, verifies the stored password hash, and serves protected profiles", async () => {
    const registration = await register();
    expect(registration.status).toBe(201);
    expect(registration.body.user.role).toBe("TOURIST");
    expect(registration.body.user.profile.displayName).toBe("Integration Tourist");
    expect(registration.body.user).not.toHaveProperty("passwordHash");

    const email = registration.body.user.email as string;
    const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(stored.passwordHash).not.toBe(password);
    await expect(verifyPassword(password, stored.passwordHash)).resolves.toBe(true);

    const login = await request(app)
      .post("/api/v1/auth/login")
      .set(authRequestHeaders)
      .send({ email: ` ${email.toUpperCase()} `, password });
    expect(login.status).toBe(200);

    const me = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${login.body.accessToken}`);
    const profile = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", `Bearer ${login.body.accessToken}`);

    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(stored.id);
    expect(profile.status).toBe(200);
    expect(profile.body.user.profile.displayName).toBe("Integration Tourist");
  });

  it("registers and authenticates a guide with the guide profile", async () => {
    const registration = await register("GUIDE", "A guide created by an integration test.");
    expect(registration.status).toBe(201);
    expect(registration.body.user.role).toBe("GUIDE");
    expect(registration.body.user.profile.bio).toBe("A guide created by an integration test.");

    const login = await request(app)
      .post("/api/v1/auth/login")
      .set(authRequestHeaders)
      .send({ email: registration.body.user.email, password });
    expect(login.status).toBe(200);

    const profile = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.user.profile.bio).toBe("A guide created by an integration test.");
  });

  it("keeps profile updates isolated to the authenticated tourist", async () => {
    const first = await register();
    const second = await register();
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const firstId = first.body.user.id as string;
    const secondId = second.body.user.id as string;
    const firstToken = first.body.accessToken as string;
    const secondToken = second.body.accessToken as string;

    const update = await request(app)
      .patch("/api/v1/profile")
      .set("Authorization", `Bearer ${firstToken}`)
      .send({ displayName: "Updated First Tourist" });
    expect(update.status).toBe(200);
    expect(update.body.user.id).toBe(firstId);

    const [firstProfile, secondProfile] = await Promise.all([
      prisma.touristProfile.findUniqueOrThrow({ where: { userId: firstId } }),
      prisma.touristProfile.findUniqueOrThrow({ where: { userId: secondId } }),
    ]);
    expect(firstProfile.displayName).toBe("Updated First Tourist");
    expect(secondProfile.displayName).toBe("Integration Tourist");

    const secondView = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", `Bearer ${secondToken}`);
    expect(secondView.body.user.profile.displayName).toBe("Integration Tourist");
  });

  it("rejects missing, malformed, tampered, expired, wrong-issuer and wrong-audience tokens", async () => {
    const missing = await request(app).get("/api/v1/profile");
    const malformed = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", "Bearer not-a-jwt");
    const validToken = await createAccessToken({
      id: randomUUID(),
      role: "TOURIST",
      sessionId: randomUUID(),
    });
    const parts = validToken.split(".");
    parts[2] = `${parts[2][0] === "A" ? "B" : "A"}${parts[2].slice(1)}`;
    const tampered = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", `Bearer ${parts.join(".")}`);

    const expiredToken = await signedToken(randomUUID(), {
      expiresAt: Math.floor(Date.now() / 1000) - 60,
    });
    const wrongIssuerToken = await signedToken(randomUUID(), { issuer: "unexpected-issuer" });
    const wrongAudienceToken = await signedToken(randomUUID(), { audience: "unexpected-audience" });
    const invalidClaims = await Promise.all(
      [expiredToken, wrongIssuerToken, wrongAudienceToken].map((token) =>
        request(app).get("/api/v1/profile").set("Authorization", `Bearer ${token}`),
      ),
    );

    for (const response of [missing, malformed, tampered, ...invalidClaims]) {
      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
      });
    }
  });

  it("rejects inactive users and denies tourist access to administrator routes", async () => {
    const registration = await register();
    expect(registration.status).toBe(201);
    const userId = registration.body.user.id as string;
    const token = registration.body.accessToken as string;

    const deniedAdmin = await request(app)
      .get("/api/v1/admin/status")
      .set("Authorization", `Bearer ${token}`);
    expect(deniedAdmin.status).toBe(403);

    const admin = await prisma.user.create({
      data: {
        email: uniqueEmail(),
        passwordHash: await hashPassword("identity-diagnostic-test-password"),
        role: "ADMIN",
      },
    });
    const adminToken = await createTestAccessToken(admin.id, admin.role);
    const adminStatus = await request(app)
      .get("/api/v1/admin/status")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminStatus.status).toBe(200);
    expect(adminStatus.body).toEqual({ status: "authorized" });

    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    const inactiveAccess = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`);
    expect(inactiveAccess.status).toBe(401);
  });

  it("returns a generic error for invalid login credentials", async () => {
    const email = uniqueEmail();
    const response = await request(app)
      .post("/api/v1/auth/login")
      .set(authRequestHeaders)
      .send({ email, password: "incorrect-integration-password" });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." },
    });
  });

  it("creates and verifies a password hash using the real password helper", async () => {
    const hashed = await hashPassword(password);
    expect(hashed).not.toBe(password);
    await expect(verifyPassword(password, hashed)).resolves.toBe(true);
    await expect(verifyPassword("different-integration-password", hashed)).resolves.toBe(false);
  });
});
