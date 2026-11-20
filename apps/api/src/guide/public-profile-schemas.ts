import { z } from "zod";

const filterText = z.string().trim().min(1).max(80);

export const publicGuideListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(12),
    q: z.string().trim().min(1).max(100).optional(),
    language: filterText.optional(),
    specialization: filterText.optional(),
    serviceArea: filterText.optional(),
  })
  .strict();

export const publicGuideIdParamSchema = z.object({ guideUserId: z.uuid() }).strict();

export type PublicGuideListQuery = z.infer<typeof publicGuideListQuerySchema>;
