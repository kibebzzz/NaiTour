import { describe, expect, it } from "vitest";
import {
  hashRefreshCredential,
  readRefreshCredential,
  refreshCookieOptions,
  SESSION_ABSOLUTE_LIFETIME_MS,
  SESSION_IDLE_LIFETIME_MS,
} from "./sessions.ts";

describe("refresh session helpers", () => {
  it("hashes opaque credentials and parses only one well-formed refresh cookie", () => {
    const credential = "an-opaque-random-refresh-credential-value-1234567890";
    const hash = hashRefreshCredential(credential);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(credential);
    expect(readRefreshCredential(`other=value; naitour_refresh=${credential}`)).toBe(credential);
    expect(
      readRefreshCredential(`naitour_refresh=${credential}; naitour_refresh=${credential}`),
    ).toBe(null);
    expect(readRefreshCredential("naitour_refresh=short")).toBeNull();
  });

  it("uses an HttpOnly, host-only, Lax cookie with idle and absolute expiry bounds", () => {
    const now = Date.now();
    const cookie = refreshCookieOptions(new Date(now + SESSION_ABSOLUTE_LIFETIME_MS), true);

    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api/v1/auth",
    });
    expect(cookie).not.toHaveProperty("domain");
    expect(cookie.expires.getTime()).toBeLessThanOrEqual(now + SESSION_IDLE_LIFETIME_MS + 50);
    expect(cookie.expires.getTime()).toBeLessThanOrEqual(now + SESSION_ABSOLUTE_LIFETIME_MS);
  });
});
