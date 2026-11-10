import type { RequestHandler } from "express";
import { prisma } from "../db/prisma.ts";
import { verifyAccessToken, type TokenPrincipal } from "../auth/token.ts";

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
    const user = await prisma.user.findUnique({
      where: { id: principal.id },
      select: { id: true, role: true, isActive: true },
    });

    if (!user || !user.isActive || user.role !== principal.role) {
      response.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
      });
      return;
    }

    request.auth = { id: user.id, role: user.role };
    next();
  } catch (error) {
    next(error);
  }
};
