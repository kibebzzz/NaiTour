import { SignJWT, jwtVerify } from "jose";
import { env } from "../config/env.ts";

export const USER_ROLES = ["TOURIST", "GUIDE", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export type TokenPrincipal = {
  id: string;
  role: UserRole;
  sessionId: string;
};

const key = new TextEncoder().encode(env.JWT_SECRET);

export function createAccessToken(principal: TokenPrincipal): Promise<string> {
  return new SignJWT({ role: principal.role, sid: principal.sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(principal.id)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(key);
}

export async function verifyAccessToken(token: string): Promise<TokenPrincipal> {
  const { payload } = await jwtVerify(token, key, {
    algorithms: ["HS256"],
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });

  if (
    typeof payload.sub !== "string" ||
    typeof payload.sid !== "string" ||
    typeof payload.role !== "string" ||
    !USER_ROLES.includes(payload.role as UserRole)
  ) {
    throw new Error("Invalid access token claims");
  }

  return { id: payload.sub, role: payload.role as UserRole, sessionId: payload.sid };
}
