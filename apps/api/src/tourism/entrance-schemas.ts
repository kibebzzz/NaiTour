import { z } from "zod";

const identifier = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use a lowercase, hyphen-separated identifier.");

function decimalPlaces(value: number): number {
  const [coefficient, exponentText] = value.toString().toLowerCase().split("e");
  const fractionDigits = coefficient.split(".")[1]?.length ?? 0;
  return Math.max(0, fractionDigits - Number(exponentText ?? 0));
}

const coordinate = (minimum: number, maximum: number) =>
  z
    .number()
    .finite()
    .min(minimum)
    .max(maximum)
    .refine((value) => decimalPlaces(value) <= 6, "Coordinates allow at most six decimal places.");

const entranceFields = {
  identifier,
  name: z.string().trim().min(1).max(160),
  latitude: coordinate(-90, 90),
  longitude: coordinate(-180, 180),
  visitorAccessNotes: z.string().trim().max(1000).nullable().optional(),
  accuracyMeters: z.number().int().min(1).max(100_000).nullable().optional(),
  reviewNotes: z.string().trim().max(1000).nullable().optional(),
};

export const entranceCreateSchema = z.object(entranceFields).strict();

export const entranceUpdateSchema = z
  .object(entranceFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required.");

export const entranceAttractionParamSchema = z.object({ attractionId: z.uuid() }).strict();
export const entranceParamSchema = z.object({ entranceId: z.uuid() }).strict();
export const entranceSourceParamSchema = z
  .object({ entranceId: z.uuid(), sourceId: z.uuid() })
  .strict();

export const entranceCollectionQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const entranceSourceFacts = ["ENTRANCE_IDENTITY", "COORDINATES", "VISITOR_ACCESS"] as const;

const sourceFields = {
  sourceUrl: z
    .url()
    .max(2048)
    .refine((value) => {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password;
    }, "Source URLs must use HTTPS and must not contain credentials."),
  publisher: z.string().trim().min(1).max(160),
  verifiedAt: z.iso.date(),
  supportedFacts: z
    .array(z.enum(entranceSourceFacts))
    .min(1)
    .max(entranceSourceFacts.length)
    .refine((facts) => new Set(facts).size === facts.length, "Supported facts must be unique."),
};

export const entranceSourceCreateSchema = z.object(sourceFields).strict();

export const entranceSourceUpdateSchema = z
  .object(sourceFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required.");

export const entranceReviewSchema = z
  .object({ reviewNotes: z.string().trim().min(1).max(1000).optional() })
  .strict();

export const emptyActionSchema = z.object({}).strict();

const mapNumber = z.coerce.number().finite();

export const publicEntranceMapQuerySchema = z
  .object({
    category: z.string().trim().min(1).max(120).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(100),
    south: mapNumber.min(-90).max(90).optional(),
    west: mapNumber.min(-180).max(180).optional(),
    north: mapNumber.min(-90).max(90).optional(),
    east: mapNumber.min(-180).max(180).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const bounds = [value.south, value.west, value.north, value.east];
    const provided = bounds.filter((item) => item !== undefined).length;
    if (provided !== 0 && provided !== bounds.length) {
      context.addIssue({
        code: "custom",
        path: ["south"],
        message: "Provide all four map bounds or none.",
      });
    }
    if (provided === bounds.length && value.south! > value.north!) {
      context.addIssue({
        code: "custom",
        path: ["south"],
        message: "The southern bound cannot exceed the northern bound.",
      });
    }
    if (provided === bounds.length && value.west! > value.east!) {
      context.addIssue({
        code: "custom",
        path: ["west"],
        message: "The western bound cannot exceed the eastern bound.",
      });
    }
  });
