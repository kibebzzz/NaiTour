import { z } from "zod";

const slug = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/)
  .default("KES");
const imageReferences = z
  .array(z.url({ protocol: /^https?$/ }).max(2048))
  .max(12)
  .default([]);
const textQuery = z.string().trim().min(1).max(120).optional();

const baseListFields = {
  page: z.coerce.number().int().min(1).max(1_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
  q: textQuery,
  category: z.string().trim().min(1).max(120).optional(),
  location: z.string().trim().min(1).max(160).optional(),
};

const priceRangeFields = {
  minPrice: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
  maxPrice: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
};

const durationRangeFields = {
  minDuration: z.coerce.number().int().min(1).max(100_000).optional(),
  maxDuration: z.coerce.number().int().min(1).max(100_000).optional(),
};

const statusField = { status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional() };

function validatePriceRange(
  value: { minPrice?: number; maxPrice?: number },
  context: z.RefinementCtx,
) {
  if (
    value.minPrice !== undefined &&
    value.maxPrice !== undefined &&
    value.minPrice > value.maxPrice
  ) {
    context.addIssue({ code: "custom", path: ["minPrice"], message: "Minimum exceeds maximum." });
  }
}

function validateActivityRanges(
  value: {
    minPrice?: number;
    maxPrice?: number;
    minDuration?: number;
    maxDuration?: number;
  },
  context: z.RefinementCtx,
) {
  validatePriceRange(value, context);
  if (
    value.minDuration !== undefined &&
    value.maxDuration !== undefined &&
    value.minDuration > value.maxDuration
  ) {
    context.addIssue({
      code: "custom",
      path: ["minDuration"],
      message: "Minimum exceeds maximum.",
    });
  }
}

export const publicAttractionListSchema = z
  .object({ ...baseListFields, ...priceRangeFields })
  .strict()
  .superRefine(validatePriceRange);

export const publicActivityListSchema = z
  .object({ ...baseListFields, ...priceRangeFields, ...durationRangeFields })
  .strict()
  .superRefine(validateActivityRanges);

export const adminAttractionListSchema = z
  .object({ ...baseListFields, ...priceRangeFields, ...statusField })
  .strict()
  .superRefine(validatePriceRange);

export const adminActivityListSchema = z
  .object({ ...baseListFields, ...priceRangeFields, ...durationRangeFields, ...statusField })
  .strict()
  .superRefine(validateActivityRanges);

const categoryFields = {
  name: z.string().trim().min(1).max(100),
  slug: slug.max(120),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean(),
};

export const categoryCreateSchema = z
  .object({
    name: categoryFields.name,
    slug: categoryFields.slug,
    description: categoryFields.description,
  })
  .strict();

export const categoryUpdateSchema = z
  .object(categoryFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required.");

const contentFields = {
  slug,
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(10_000),
  locationName: z.string().trim().max(160).nullable().optional(),
  categoryId: z.uuid(),
  imageReferences,
  currency,
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
};

function decimalPlaces(value: number): number {
  const [coefficient, exponentText] = value.toString().toLowerCase().split("e");
  const fractionDigits = coefficient.split(".")[1]?.length ?? 0;
  return Math.max(0, fractionDigits - Number(exponentText ?? 0));
}

const moneyValue = z
  .number()
  .finite()
  .min(0)
  .max(1_000_000_000)
  .refine(
    (value) => decimalPlaces(value) <= 2,
    "Amount must have no more than two decimal places.",
  );

export const attractionCreateSchema = z
  .object({
    ...contentFields,
    address: z.string().trim().max(300).nullable().optional(),
    visitorAccessInformation: z.string().trim().max(1000).nullable().optional(),
    operatingHours: z.record(z.string(), z.string().max(100)).optional(),
    entryFee: moneyValue.nullable().optional(),
  })
  .strict();

export const attractionUpdateSchema = attractionCreateSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required.");

export const activityCreateSchema = z
  .object({
    ...contentFields,
    attractionId: z.uuid().nullable().optional(),
    meetingPoint: z.string().trim().max(300).nullable().optional(),
    price: moneyValue.nullable().optional(),
    durationMinutes: z.number().int().min(1).max(100_000).nullable().optional(),
  })
  .strict();

export const activityUpdateSchema = activityCreateSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required.");

export const idParamSchema = z.object({ id: z.uuid() });
export const slugParamSchema = z.object({ slug: z.string().min(1).max(160) });
