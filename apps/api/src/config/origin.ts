import { z } from "zod";

export const exactWebOriginSchema = z.url().refine(
  (value) => {
    try {
      const parsed = new URL(value);
      return ["http:", "https:"].includes(parsed.protocol) && parsed.origin === value;
    } catch {
      return false;
    }
  },
  {
    message: "WEB_ORIGIN must be an exact HTTP(S) origin without a path, query, or fragment.",
  },
);
