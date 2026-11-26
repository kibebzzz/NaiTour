import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { env } from "../config/env.ts";

const db = vi.hoisted(() => ({
  authSessionFindUnique: vi.fn(),
  auditCreate: vi.fn(),
  openDocument: vi.fn(),
  openPhoto: vi.fn(),
}));
vi.mock("../db/prisma.ts", () => ({
  prisma: {
    authSession: { findUnique: db.authSessionFindUnique },
    adminAuditEvent: { create: db.auditCreate },
  },
}));
vi.mock("../guide/private-media-service.ts", () => ({
  GuidePrivateMediaError: class GuidePrivateMediaError extends Error {
    status = 404;
    code = "NOT_FOUND";
  },
  openAdminVerificationDocument: db.openDocument,
  openAdminGuideProfilePhoto: db.openPhoto,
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

describe("audited private guide evidence endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    principals.clear();
    db.authSessionFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      const principal = principals.get(where.id);
      return principal
        ? {
            userId: principal.id,
            roleAtCreation: principal.role,
            lastUsedAt: new Date(),
            absoluteExpiresAt: new Date(Date.now() + 60_000),
            revokedAt: null,
            user: { role: principal.role, isActive: true },
          }
        : null;
    });
    db.auditCreate.mockResolvedValue({ id: randomUUID() });
    db.openDocument.mockResolvedValue({
      document: { id: "20000000-0000-4000-8000-000000000001", mimeType: "image/png", byteSize: 4 },
      stream: Readable.from([Buffer.from("test")]),
    });
    db.openPhoto.mockResolvedValue({
      photo: { id: "20000000-0000-4000-8000-000000000002", mimeType: "image/webp", byteSize: 4 },
      stream: Readable.from([Buffer.from("test")]),
    });
  });

  it("requires ADMIN and returns no-store evidence only after a successful audit insert", async () => {
    const { app } = await import("../app.ts");
    const response = await request(app)
      .get(
        "/api/v1/admin/guide-verification-documents/20000000-0000-4000-8000-000000000001/content",
      )
      .set("Authorization", `Bearer ${await tokenFor("ADMIN")}`);
    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(db.auditCreate).toHaveBeenCalledWith({
      data: {
        actorUserId: expect.any(String),
        action: "PRIVATE_GUIDE_DOCUMENT_ACCESSED",
        targetType: "GUIDE_VERIFICATION_DOCUMENT",
        targetId: "20000000-0000-4000-8000-000000000001",
        reason: undefined,
      },
    });
    expect(response.body.toString()).toBe("test");
  });

  it("fails closed and does not return bytes if mandatory audit recording fails", async () => {
    db.auditCreate.mockRejectedValue(new Error("synthetic audit outage"));
    const { app } = await import("../app.ts");
    const response = await request(app)
      .get("/api/v1/admin/guide-profile-photos/20000000-0000-4000-8000-000000000002/content")
      .set("Authorization", `Bearer ${await tokenFor("ADMIN")}`);
    expect(response.status).toBe(500);
    expect(response.body.toString()).not.toContain("test");
  });

  it("denies anonymous, GUIDE and TOURIST evidence access before opening files", async () => {
    const { app } = await import("../app.ts");
    expect(
      (
        await request(app).get(
          "/api/v1/admin/guide-profile-photos/20000000-0000-4000-8000-000000000002/content",
        )
      ).status,
    ).toBe(401);
    for (const role of ["GUIDE", "TOURIST"] as const) {
      const response = await request(app)
        .get("/api/v1/admin/guide-profile-photos/20000000-0000-4000-8000-000000000002/content")
        .set("Authorization", `Bearer ${await tokenFor(role)}`);
      expect(response.status).toBe(403);
    }
    expect(db.openPhoto).not.toHaveBeenCalled();
    expect(db.auditCreate).not.toHaveBeenCalled();
  });
});
