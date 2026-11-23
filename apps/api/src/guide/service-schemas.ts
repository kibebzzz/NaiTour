import { z } from "zod";

export const guideServiceStatuses = [
  "DRAFT",
  "PENDING",
  "PUBLISHED",
  "REJECTED",
  "SUSPENDED",
  "ARCHIVED",
] as const;

const boundedTextList = z
  .array(z.string().trim().min(2).max(80))
  .max(12)
  .refine(
    (values) =>
      new Set(values.map((value) => value.toLocaleLowerCase("en"))).size === values.length,
    "Values must be unique.",
  );

// Keep prices as decimal strings at the API boundary to avoid binary floating-point rounding.
export const guideServicePriceSchema = z
  .string()
  .regex(
    /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/,
    "Use a non-negative KES amount with at most two decimals.",
  )
  .nullable();

const serviceFields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(5000),
  serviceArea: z.string().trim().min(2).max(160).nullable(),
  attractionId: z.uuid().nullable(),
  durationMinutes: z.number().int().min(1).max(525600).nullable(),
  price: guideServicePriceSchema,
  languages: boundedTextList,
  availabilityDescription: z.string().trim().max(500).nullable(),
};

export const guideServiceCreateSchema = z
  .object({
    title: serviceFields.title,
    description: serviceFields.description.optional().default(""),
    serviceArea: serviceFields.serviceArea.optional().default(null),
    attractionId: serviceFields.attractionId.optional().default(null),
    durationMinutes: serviceFields.durationMinutes.optional().default(null),
    price: guideServicePriceSchema.optional().default(null),
    languages: boundedTextList.optional().default([]),
    availabilityDescription: serviceFields.availabilityDescription.optional().default(null),
  })
  .strict();

export const guideServiceUpdateSchema = z
  .object(serviceFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one service field is required.");

export const guideServiceSubmissionSchema = z
  .object({
    title: z.string().trim().min(5).max(120),
    description: z.string().trim().min(30).max(5000),
    serviceArea: z.string().trim().min(2).max(160),
    durationMinutes: z.number().int().min(1).max(525600).nullable(),
    price: guideServicePriceSchema,
    languages: boundedTextList.min(1),
    availabilityDescription: z.string().trim().max(500).nullable(),
  })
  .strict();

export const guideServiceListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(guideServiceStatuses).optional(),
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const guideServiceIdParamSchema = z.object({ serviceId: z.uuid() }).strict();

export type GuideServiceCreateInput = z.infer<typeof guideServiceCreateSchema>;
export type GuideServiceUpdateInput = z.infer<typeof guideServiceUpdateSchema>;
export type GuideServiceSubmissionInput = z.infer<typeof guideServiceSubmissionSchema>;
export type GuideServiceListQuery = z.infer<typeof guideServiceListQuerySchema>;
