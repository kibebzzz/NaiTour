import { z } from "zod";
import {
  TouristGuideRequestStatus,
  GuideBusinessContactVisibility,
} from "../generated/prisma/client.ts";

const requestMessage = z.string().trim().min(1).max(2000);
const responseMessage = z.string().trim().min(1).max(1500);

function isValidPreferredDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const maxDate = new Date(today);
  maxDate.setUTCDate(maxDate.getUTCDate() + 365);
  return !Number.isNaN(date.getTime()) && date >= today && date <= maxDate;
}

export const touristGuideRequestCreateSchema = z
  .object({
    serviceId: z.uuid(),
    message: requestMessage,
    preferredDate: z.iso
      .date()
      .refine(isValidPreferredDate, {
        message: "Choose a date from today through the next 365 days.",
      })
      .optional(),
  })
  .strict();

export const touristGuideRequestListSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(TouristGuideRequestStatus).optional(),
  })
  .strict();

export const guideRequestListSchema = touristGuideRequestListSchema;
export const guideRequestIdSchema = z.object({ requestId: z.uuid() }).strict();
export const guideRequestDecisionSchema = z.object({ response: responseMessage }).strict();
export const guideRequestClarificationSchema = z.object({ message: responseMessage }).strict();

const contactPhoneInput = z
  .string()
  .trim()
  .max(40)
  .nullable()
  .optional()
  .transform((value, context) => {
    if (value === undefined || value === null || value.length === 0)
      return value === "" ? null : value;
    const normalized = value.replace(/[\s().-]/g, "");
    if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
      context.addIssue({
        code: "custom",
        message: "Enter an international number with its country code, such as +254712345678.",
      });
      return z.NEVER;
    }
    return normalized;
  });

export const guideBusinessContactPatchSchema = z
  .object({
    businessPhone: contactPhoneInput,
    whatsappPhone: contactPhoneInput,
    sharingEnabled: z.boolean().optional(),
    visibility: z.enum(GuideBusinessContactVisibility).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one contact setting is required");

export const guideBusinessContactViewSchema = z.object({
  businessPhone: z.string().nullable(),
  whatsappPhone: z.string().nullable(),
  sharingEnabled: z.boolean(),
  visibility: z.enum(GuideBusinessContactVisibility),
  updatedAt: z.string().nullable(),
});

export type TouristGuideRequestCreateInput = z.infer<typeof touristGuideRequestCreateSchema>;
export type RequestListInput = z.infer<typeof touristGuideRequestListSchema>;
export type GuideBusinessContactPatchInput = z.infer<typeof guideBusinessContactPatchSchema>;
