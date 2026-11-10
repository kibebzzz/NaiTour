import { z } from "zod";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(320));
export const passwordSchema = z
  .string()
  .min(12, "Password must contain at least 12 characters")
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "Password must be no more than 72 UTF-8 bytes",
  });

export const registrationSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(80),
    role: z.enum(["TOURIST", "GUIDE"]).default("TOURIST"),
    phone: z.string().trim().max(32).nullable().optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.role === "TOURIST" && value.bio) {
      context.addIssue({
        code: "custom",
        path: ["bio"],
        message: "Bio is only available for guides",
      });
    }
  });

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(1)
      .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
        message: "Password is invalid",
      }),
  })
  .strict();

export const profileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one profile field is required");
