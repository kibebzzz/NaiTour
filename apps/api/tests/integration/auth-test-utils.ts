import { randomUUID } from "node:crypto";
import type { UserRole } from "../../src/generated/prisma/client.ts";
import { createAccessToken } from "../../src/auth/token.ts";
import { prisma } from "../../src/db/prisma.ts";
import { env } from "../../src/config/env.ts";

export const authRequestHeaders = {
  Origin: env.WEB_ORIGIN,
  "X-NaiTour-Request": "1",
};

export async function createTestAccessToken(userId: string, role: UserRole) {
  const now = new Date();
  const session = await prisma.authSession.create({
    data: {
      id: randomUUID(),
      userId,
      roleAtCreation: role,
      lastUsedAt: now,
      absoluteExpiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    },
  });
  return createAccessToken({ id: userId, role, sessionId: session.id });
}
