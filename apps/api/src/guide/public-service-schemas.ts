import { z } from "zod";

const boundedText = z.string().trim().min(1).max(100);

export const publicGuideServiceSorts = [
  "title",
  "price-asc",
  "price-desc",
  "duration-asc",
] as const;

export const publicGuideServiceListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(12),
    q: boundedText.optional(),
    language: boundedText.optional(),
    serviceArea: boundedText.optional(),
    attraction: boundedText.optional(),
    attractionId: z.uuid().optional(),
    categoryId: z.uuid().optional(),
    guideId: z.uuid().optional(),
    sort: z.enum(publicGuideServiceSorts).default("title"),
  })
  .strict();

export const publicGuideServiceIdParamSchema = z.object({ serviceId: z.uuid() }).strict();

export type PublicGuideServiceListQuery = z.infer<typeof publicGuideServiceListQuerySchema>;
