import "dotenv/config";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { exactWebOriginSchema } from "./origin.ts";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  WEB_ORIGIN: exactWebOriginSchema.default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must contain at least 32 characters"),
  JWT_ISSUER: z.string().min(1).default("naitour-api"),
  JWT_AUDIENCE: z.string().min(1).default("naitour-web"),
  PRIVATE_STORAGE_ROOT: z
    .string()
    .trim()
    .min(1)
    .optional()
    .refine((value) => value === undefined || isAbsolute(value), {
      message: "PRIVATE_STORAGE_ROOT must be an absolute path.",
    }),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid API environment configuration:", z.treeifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
