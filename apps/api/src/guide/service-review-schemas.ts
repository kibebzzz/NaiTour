import { z } from "zod";

const noteSchema = z.string().trim().min(3).max(1000);

export const guideServiceReviewQueueStatuses = [
  "PENDING",
  "PUBLISHED",
  "REJECTED",
  "SUSPENDED",
  "ARCHIVED",
] as const;

export const guideServiceReviewQueueQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(guideServiceReviewQueueStatuses).default("PENDING"),
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type GuideServiceReviewQueueQuery = z.infer<typeof guideServiceReviewQueueQuerySchema>;

export const guideServiceApproveSchema = z.object({ privateNote: noteSchema }).strict();

export const guideServiceRejectSchema = z
  .object({
    privateNote: noteSchema,
    applicantFeedback: noteSchema,
  })
  .strict();

export const guideServiceSuspendSchema = z
  .object({
    privateNote: noteSchema,
    applicantFeedback: noteSchema.optional(),
  })
  .strict();

export const guideServiceReopenSchema = z
  .object({
    privateNote: noteSchema,
    applicantFeedback: noteSchema.optional(),
  })
  .strict();
