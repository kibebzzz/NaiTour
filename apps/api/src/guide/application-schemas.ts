import { z } from "zod";

function textList(maxItems: number) {
  return z
    .array(z.string().trim().min(2).max(80))
    .max(maxItems)
    .refine(
      (items) => new Set(items.map((item) => item.toLocaleLowerCase("en"))).size === items.length,
      "Values must be unique",
    );
}

export const guideApplicationUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
    languages: textList(12).optional(),
    guidingSpecializations: textList(12).optional(),
    serviceAreas: textList(20).optional(),
    experienceSummary: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one application field is required");

export const guideApplicationSubmissionSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    bio: z.string().trim().min(30).max(1000),
    languages: textList(12).min(1),
    guidingSpecializations: textList(12).min(1),
    serviceAreas: textList(20).min(1),
    experienceSummary: z.string().trim().min(20).max(1000),
  })
  .strict();

export type GuideApplicationUpdate = z.infer<typeof guideApplicationUpdateSchema>;
export type GuideApplicationSubmission = z.infer<typeof guideApplicationSubmissionSchema>;
