import { describe, expect, it } from "vitest";
import { exactWebOriginSchema } from "./origin.ts";

describe("WEB_ORIGIN validation", () => {
  it.each(["http://localhost:5173", "https://naitour.example", "http://127.0.0.1:5173"])(
    "accepts the exact origin %s",
    (origin) => {
      expect(exactWebOriginSchema.safeParse(origin).success).toBe(true);
    },
  );

  it.each([
    "http://localhost:5173/",
    "http://localhost:5173/app",
    "http://localhost:5173?next=/",
    "http://localhost:5173#section",
    "ftp://localhost:5173",
    "http://user@localhost:5173",
  ])("rejects non-origin URL %s", (origin) => {
    expect(exactWebOriginSchema.safeParse(origin).success).toBe(false);
  });
});
