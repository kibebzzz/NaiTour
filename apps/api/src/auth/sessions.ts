import { createHash, randomBytes } from "node:crypto";
import { Prisma, type UserRole } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { env } from "../config/env.ts";
import { createAccessToken } from "./token.ts";
import { toUserView } from "./user-view.ts";

export const SESSION_ABSOLUTE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
// A short grace handles truly concurrent browser refreshes without issuing credentials twice.
// Reuse outside this window revokes the session as a likely replay.
export const REFRESH_CONCURRENCY_GRACE_MS = 5_000;
export const REFRESH_COOKIE_NAME = "naitour_refresh";
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

const userSessionSelect = {
  id: true,
  role: true,
  isActive: true,
  email: true,
  createdAt: true,
  touristProfile: true,
  guideProfile: true,
} satisfies Prisma.UserSelect;

export function hashRefreshCredential(credential: string): string {
  return createHash("sha256").update(credential, "utf8").digest("hex");
}

export function refreshCookieOptions(
  absoluteExpiresAt: Date,
  secure = env.NODE_ENV === "production",
) {
  const now = Date.now();
  const expiresAt = new Date(Math.min(absoluteExpiresAt.getTime(), now + SESSION_IDLE_LIFETIME_MS));
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: REFRESH_COOKIE_PATH,
    expires: expiresAt,
    maxAge: Math.max(0, expiresAt.getTime() - now),
  };
}

export function readRefreshCredential(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const matches = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (matches.length !== 1) return null;
  const credential = matches[0].slice(REFRESH_COOKIE_NAME.length + 1);
  return /^[A-Za-z0-9_-]{40,}$/.test(credential) ? credential : null;
}

export type SessionTransaction = Pick<Prisma.TransactionClient, "authSession" | "authRefreshToken">;

export async function createSessionInTransaction(
  transaction: SessionTransaction,
  userId: string,
  role: UserRole,
) {
  const now = new Date();
  const absoluteExpiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_LIFETIME_MS);
  const refreshCredential = randomBytes(32).toString("base64url");
  const session = await transaction.authSession.create({
    data: { userId, roleAtCreation: role, lastUsedAt: now, absoluteExpiresAt },
  });
  await transaction.authRefreshToken.create({
    data: {
      sessionId: session.id,
      tokenHash: hashRefreshCredential(refreshCredential),
      expiresAt: absoluteExpiresAt,
    },
  });
  const accessToken = await createAccessToken({ id: userId, role, sessionId: session.id });
  return { accessToken, refreshCredential, sessionId: session.id, absoluteExpiresAt };
}

export async function refreshSession(refreshCredential: string) {
  const tokenHash = hashRefreshCredential(refreshCredential);
  const now = new Date();
  const replacementCredential = randomBytes(32).toString("base64url");

  try {
    return await prisma.$transaction(
      async (transaction) => {
        const token = await transaction.authRefreshToken.findUnique({
          where: { tokenHash },
          include: { session: { include: { user: { select: userSessionSelect } } } },
        });
        if (!token) return null;

        const session = token.session;
        const revokeSession = async () => {
          await transaction.authSession.updateMany({
            where: { id: session.id, revokedAt: null },
            data: { revokedAt: now },
          });
        };

        if (token.consumedAt) {
          if (now.getTime() - token.consumedAt.getTime() <= REFRESH_CONCURRENCY_GRACE_MS) {
            return { kind: "in_progress" as const };
          }
          await revokeSession();
          return null;
        }

        const idleExpired = now.getTime() - session.lastUsedAt.getTime() > SESSION_IDLE_LIFETIME_MS;
        const invalidSession =
          session.revokedAt !== null ||
          session.absoluteExpiresAt <= now ||
          token.expiresAt <= now ||
          idleExpired ||
          !session.user.isActive ||
          session.user.role !== session.roleAtCreation;

        if (invalidSession) {
          await revokeSession();
          return null;
        }

        const consumed = await transaction.authRefreshToken.updateMany({
          where: { id: token.id, consumedAt: null, expiresAt: { gt: now } },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) {
          await revokeSession();
          return null;
        }

        await transaction.authRefreshToken.create({
          data: {
            sessionId: session.id,
            tokenHash: hashRefreshCredential(replacementCredential),
            expiresAt: session.absoluteExpiresAt,
          },
        });
        await transaction.authSession.update({
          where: { id: session.id },
          data: { lastUsedAt: now },
        });

        return {
          kind: "rotated" as const,
          accessToken: await createAccessToken({
            id: session.user.id,
            role: session.user.role,
            sessionId: session.id,
          }),
          refreshCredential: replacementCredential,
          sessionId: session.id,
          absoluteExpiresAt: session.absoluteExpiresAt,
          user: toUserView(session.user),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    // A serialization race on a consumed token is handled as replay after the winner commits.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      const token = await prisma.authRefreshToken.findUnique({ where: { tokenHash } });
      if (token?.consumedAt) {
        if (Date.now() - token.consumedAt.getTime() <= REFRESH_CONCURRENCY_GRACE_MS) {
          return { kind: "in_progress" as const };
        }
        await prisma.authSession.updateMany({
          where: { id: token.sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return null;
    }
    throw error;
  }
}

export async function revokeSessionForCredential(refreshCredential: string | null): Promise<void> {
  if (!refreshCredential) return;
  const token = await prisma.authRefreshToken.findUnique({
    where: { tokenHash: hashRefreshCredential(refreshCredential) },
    select: { sessionId: true },
  });
  if (token) {
    await prisma.authSession.updateMany({
      where: { id: token.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
