import type { RequestHandler } from "express";
import { prisma } from "../db/prisma.ts";
import { verifyAccessToken, type TokenPrincipal } from "../auth/token.ts";
import { SESSION_IDLE_LIFETIME_MS } from "../auth/sessions.ts";

export const authenticate: RequestHandler = async (request, response, next) => {
  const authorization = request.get("authorization");
  const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);

  if (!match) {
    response
      .status(401)
      .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
    return;
  }

  let principal: TokenPrincipal;
  try {
    principal = await verifyAccessToken(match[1]);
  } catch {
    response
      .status(401)
      .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
    return;
  }

  try {
    const session = await prisma.authSession.findUnique({
      where: { id: principal.sessionId },
      select: {
        userId: true,
        roleAtCreation: true,
        lastUsedAt: true,
        absoluteExpiresAt: true,
        revokedAt: true,
        user: { select: { role: true, isActive: true } },
      },
    });

    const now = Date.now();
    const invalidSession =
      !session ||
      session.userId !== principal.id ||
      session.revokedAt !== null ||
      session.absoluteExpiresAt.getTime() <= now ||
      now - session.lastUsedAt.getTime() > SESSION_IDLE_LIFETIME_MS ||
      !session.user.isActive ||
      session.user.role !== principal.role ||
      session.roleAtCreation !== principal.role;
    if (invalidSession) {
      // Permanently revoke a caller's session after inactivity, expiry, idle timeout, or role change.
      // Do not revoke a different user's session if a token's subject and session ID do not match.
      if (session && session.userId === principal.id && session.revokedAt === null) {
        await prisma.authSession.updateMany({
          where: { id: principal.sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      response.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
      });
      return;
    }

    request.auth = {
      id: session.userId,
      role: session.user.role,
      sessionId: principal.sessionId,
    };
    next();
  } catch (error) {
    next(error);
  }
};
