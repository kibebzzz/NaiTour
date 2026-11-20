import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../config/env.ts";

const dbMocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findUniqueOrThrow: vi.fn(),
  create: vi.fn(),
  touristProfileUpdate: vi.fn(),
  guideProfileUpdate: vi.fn(),
  authSessionFindUnique: vi.fn(),
  authSessionUpdateMany: vi.fn(),
}));

const passwordMocks = vi.hoisted(() => ({
  hashPassword: vi.fn(async () => "$2b$12$test-hash-not-a-real-account-password"),
  verifyPassword: vi.fn(async () => false),
}));

vi.mock("../db/prisma.ts", () => ({
  prisma: {
    user: {
      findUnique: dbMocks.findUnique,
      findUniqueOrThrow: dbMocks.findUniqueOrThrow,
      create: dbMocks.create,
    },
    touristProfile: { update: dbMocks.touristProfileUpdate },
    guideProfile: { update: dbMocks.guideProfileUpdate },
    authSession: {
      findUnique: dbMocks.authSessionFindUnique,
      updateMany: dbMocks.authSessionUpdateMany,
    },
  },
}));

vi.mock("../auth/password.ts", () => passwordMocks);

type FixtureRole = "TOURIST" | "GUIDE" | "ADMIN";
type FixtureProfile = {
  userId: string;
  displayName: string;
  phone: string | null;
  bio?: string | null;
  createdAt: Date;
  updatedAt: Date;
};
type FixtureUser = {
  id: string;
  email: string;
  passwordHash: string;
  role: FixtureRole;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  touristProfile: FixtureProfile | null;
  guideProfile: FixtureProfile | null;
};

const users = new Map<string, FixtureUser>();
const sessions = new Map<string, { userId: string; roleAtCreation: FixtureRole }>();
const password = "NaiTour-test-password-2026";
const authHeaders = {
  Origin: env.WEB_ORIGIN,
  "X-NaiTour-Request": "1",
  "Content-Type": "application/json",
};

function fixtureUser(
  role: FixtureRole = "TOURIST",
  options: { id?: string; email?: string; isActive?: boolean; displayName?: string } = {},
): FixtureUser {
  const id = options.id ?? randomUUID();
  const now = new Date("2026-01-01T00:00:00.000Z");
  const profile =
    role === "ADMIN"
      ? null
      : {
          userId: id,
          displayName: options.displayName ?? "Test Account",
          phone: null,
          ...(role === "GUIDE" ? { bio: "Test guide profile" } : {}),
          createdAt: now,
          updatedAt: now,
        };

  return {
    id,
    email: options.email ?? `test-${id}@example.test`,
    passwordHash: "$2b$12$fixture-hash-not-a-real-account-password",
    role,
    isActive: options.isActive ?? true,
    createdAt: now,
    updatedAt: now,
    touristProfile: role === "TOURIST" ? profile : null,
    guideProfile: role === "GUIDE" ? profile : null,
  };
}

function findFixture(args: unknown): FixtureUser | null {
  const where = (args as { where: { id?: string; email?: string } }).where;
  if (where.id) return users.get(where.id) ?? null;
  return [...users.values()].find((user) => user.email === where.email) ?? null;
}

async function signedToken(
  subject: string,
  claims: { issuer?: string; audience?: string; expiresAt?: number } = {},
  role: FixtureRole = "TOURIST",
): Promise<string> {
  const sessionId = randomUUID();
  sessions.set(sessionId, { userId: subject, roleAtCreation: role });
  return new SignJWT({ role, sid: sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(subject)
    .setIssuer(claims.issuer ?? env.JWT_ISSUER)
    .setAudience(claims.audience ?? env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(claims.expiresAt ?? "15m")
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}

async function requestWithToken(token: string) {
  const { app } = await import("../app.ts");
  return request(app).get("/api/v1/profile").set("Authorization", `Bearer ${token}`);
}

describe("authentication API with isolated persistence fixtures", () => {
  beforeEach(() => {
    users.clear();
    sessions.clear();
    vi.clearAllMocks();
    dbMocks.authSessionUpdateMany.mockResolvedValue({ count: 1 });

    dbMocks.findUnique.mockImplementation(async (args: unknown) => findFixture(args));
    dbMocks.findUniqueOrThrow.mockImplementation(async (args: unknown) => {
      const user = findFixture(args);
      if (!user) throw new Error("Fixture user not found");
      return user;
    });
    dbMocks.authSessionFindUnique.mockImplementation(async (args: unknown) => {
      const sessionId = (args as { where: { id: string } }).where.id;
      const session = sessions.get(sessionId);
      const user = session ? users.get(session.userId) : null;
      if (!session || !user) return null;
      return {
        userId: session.userId,
        roleAtCreation: session.roleAtCreation,
        lastUsedAt: new Date(),
        absoluteExpiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        user: { role: user.role, isActive: user.isActive },
      };
    });
    dbMocks.create.mockImplementation(async (args: unknown) => {
      const data = (
        args as {
          data: {
            email: string;
            passwordHash: string;
            role: FixtureRole;
            touristProfile?: { create: { displayName: string; phone?: string | null } };
            guideProfile?: {
              create: { displayName: string; phone?: string | null; bio?: string | null };
            };
          };
        }
      ).data;
      const user = fixtureUser(data.role, { email: data.email });
      user.passwordHash = data.passwordHash;
      const profileData = data.touristProfile?.create ?? data.guideProfile?.create;
      if (profileData) {
        const target = data.role === "TOURIST" ? user.touristProfile : user.guideProfile;
        if (target) {
          target.displayName = profileData.displayName;
          target.phone = profileData.phone ?? null;
          if (
            data.role === "GUIDE" &&
            "bio" in profileData &&
            (typeof profileData.bio === "string" || profileData.bio === null)
          ) {
            target.bio = profileData.bio;
          }
        }
      }
      users.set(user.id, user);
      return user;
    });
    dbMocks.touristProfileUpdate.mockImplementation(async (args: unknown) => {
      const { where, data } = args as {
        where: { userId: string };
        data: Partial<FixtureProfile>;
      };
      const profile = users.get(where.userId)?.touristProfile;
      if (!profile) throw new Error("Fixture tourist profile not found");
      Object.assign(profile, data);
      return profile;
    });
    dbMocks.guideProfileUpdate.mockImplementation(async (args: unknown) => {
      const { where, data } = args as {
        where: { userId: string };
        data: Partial<FixtureProfile>;
      };
      const profile = users.get(where.userId)?.guideProfile;
      if (!profile) throw new Error("Fixture guide profile not found");
      Object.assign(profile, data);
      return profile;
    });
    passwordMocks.verifyPassword.mockResolvedValue(false);
    passwordMocks.hashPassword.mockResolvedValue("$2b$12$test-fixture-password-hash");
  });

  it("rejects a missing bearer token", async () => {
    const { app } = await import("../app.ts");
    const response = await request(app).get("/api/v1/profile");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
    });
  });

  it.each(["malformed", "tampered"])("rejects a %s token with a generic 401", async (kind) => {
    const token =
      kind === "malformed"
        ? "not-a-jwt"
        : await signedToken(randomUUID()).then((signed) => {
            const parts = signed.split(".");
            const signature = parts[2];
            parts[2] = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
            return parts.join(".");
          });

    const response = await requestWithToken(token);
    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
    });
  });

  it("rejects expired tokens", async () => {
    const token = await signedToken(randomUUID(), {
      expiresAt: Math.floor(Date.now() / 1000) - 60,
    });

    const response = await requestWithToken(token);
    expect(response.status).toBe(401);
    expect(response.body.error.message).toBe("Authentication is required.");
  });

  it.each([
    ["issuer", { issuer: "unexpected-issuer" }],
    ["audience", { audience: "unexpected-audience" }],
  ])("rejects a token with an incorrect %s", async (_claim, claims) => {
    const token = await signedToken(randomUUID(), claims);

    const response = await requestWithToken(token);
    expect(response.status).toBe(401);
    expect(response.body.error.message).toBe("Authentication is required.");
  });

  it("rejects tokens for inactive accounts", async () => {
    const user = fixtureUser("TOURIST", { isActive: false });
    users.set(user.id, user);
    const token = await signedToken(user.id);

    expect((await requestWithToken(token)).status).toBe(401);
  });

  it("denies a tourist access to the administrator route", async () => {
    const user = fixtureUser();
    users.set(user.id, user);
    const token = await signedToken(user.id);
    const { app } = await import("../app.ts");

    const response = await request(app)
      .get("/api/v1/admin/status")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(403);
  });

  it("keeps profile reads and updates isolated to the authenticated account", async () => {
    const first = fixtureUser("TOURIST", { displayName: "First Tourist" });
    const second = fixtureUser("TOURIST", { displayName: "Second Tourist" });
    users.set(first.id, first);
    users.set(second.id, second);
    const token = await signedToken(first.id);
    const { app } = await import("../app.ts");

    const update = await request(app)
      .patch("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ displayName: "Updated First Tourist" });

    expect(update.status).toBe(200);
    expect(update.body.user.profile.displayName).toBe("Updated First Tourist");
    expect(second.touristProfile?.displayName).toBe("Second Tourist");

    const secondProfile = await request(app)
      .get("/api/v1/profile")
      .set("Authorization", `Bearer ${await signedToken(second.id)}`);
    expect(secondProfile.body.user.profile.displayName).toBe("Second Tourist");
  });

  it("returns a generic 500 when the database lookup fails", async () => {
    const user = fixtureUser();
    users.set(user.id, user);
    const token = await signedToken(user.id);
    dbMocks.findUnique.mockRejectedValueOnce(new Error("sensitive database detail"));
    const response = await requestWithToken(token);

    expect(response.status).toBe(500);
    expect(response.body.error.message).toBe("An unexpected server error occurred.");
    expect(JSON.stringify(response.body)).not.toContain("sensitive database detail");
  });

  it("compares a password hash for nonexistent accounts and returns generic login errors", async () => {
    const { app } = await import("../app.ts");
    const missingAccount = await request(app)
      .post("/api/v1/auth/login")
      .set(authHeaders)
      .send({ email: "missing@example.test", password });

    expect(missingAccount.status).toBe(401);
    expect(passwordMocks.verifyPassword).toHaveBeenCalledWith(
      password,
      expect.stringMatching(/^\$2b\$12\$/),
    );

    const inactive = fixtureUser("TOURIST", { email: "inactive@example.test", isActive: false });
    users.set(inactive.id, inactive);
    const inactiveAccount = await request(app)
      .post("/api/v1/auth/login")
      .set(authHeaders)
      .send({ email: inactive.email, password });

    expect(inactiveAccount.status).toBe(401);
    expect(inactiveAccount.body.error).toEqual(missingAccount.body.error);
    expect(passwordMocks.verifyPassword).toHaveBeenCalledTimes(2);
  });
});
