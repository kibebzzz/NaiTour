import { z } from "zod";

export const generalAttractionLocationFacts = [
  "ATTRACTION_IDENTITY",
  "GENERAL_LOCATION",
  "COORDINATES",
] as const;

function decimalPlaces(value: number): number {
  const [coefficient, exponentText] = value.toString().toLowerCase().split("e");
  return Math.max(0, (coefficient.split(".")[1]?.length ?? 0) - Number(exponentText ?? 0));
}

const coordinate = (minimum: number, maximum: number) =>
  z
    .number()
    .finite()
    .min(minimum)
    .max(maximum)
    .refine((value) => decimalPlaces(value) <= 6, "Coordinates allow at most six decimal places.");

const sourceUrl = z
  .url()
  .max(2048)
  .refine((value) => {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  }, "Source URLs must use HTTPS and must not contain credentials.");

function currentNairobiDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

const sourceCheckedAt = z.iso
  .date()
  .refine((value) => value <= currentNairobiDate(), "Source check date cannot be in the future.");

const supportedFacts = z
  .array(z.enum(generalAttractionLocationFacts))
  .min(2)
  .max(generalAttractionLocationFacts.length)
  .refine((facts) => new Set(facts).size === facts.length, "Supported facts must be unique.")
  .refine(
    (facts) => facts.includes("GENERAL_LOCATION") && facts.includes("COORDINATES"),
    "Evidence must support the general attraction location and its coordinates.",
  );

const generalLocationFields = {
  latitude: coordinate(-90, 90),
  longitude: coordinate(-180, 180),
  accuracyMeters: z.number().int().min(1).max(100_000).nullable().optional(),
  sourceUrl,
  publisher: z.string().trim().min(1).max(160),
  sourceCheckedAt,
  supportedFacts,
};

export const generalAttractionLocationCreateSchema = z.object(generalLocationFields).strict();

export const generalAttractionLocationUpdateSchema = z
  .object(generalLocationFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required.")
  .superRefine((value, context) => {
    if ((value.latitude === undefined) !== (value.longitude === undefined)) {
      context.addIssue({
        code: "custom",
        path: [value.latitude === undefined ? "latitude" : "longitude"],
        message: "Provide latitude and longitude together.",
      });
    }

    if (value.latitude !== undefined) {
      const provenanceFields = [
        "sourceUrl",
        "publisher",
        "sourceCheckedAt",
        "supportedFacts",
      ] as const;
      const missing = provenanceFields.filter((field) => value[field] === undefined);
      if (missing.length) {
        context.addIssue({
          code: "custom",
          path: [missing[0]],
          message: "Coordinate corrections must include refreshed source provenance.",
        });
      }
    }
  });

export const generalLocationAttractionParamSchema = z.object({ attractionId: z.uuid() }).strict();
export const generalLocationParamSchema = z.object({ locationId: z.uuid() }).strict();

export const generalLocationImportRecordSchema = z
  .object({
    attractionSlug: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    ...generalLocationFields,
  })
  .strict();

export const generalLocationImportManifestSchema = z
  .array(generalLocationImportRecordSchema)
  .max(500)
  .superRefine((records, context) => {
    const seen = new Set<string>();
    records.forEach((record, index) => {
      if (seen.has(record.attractionSlug)) {
        context.addIssue({
          code: "custom",
          path: [index, "attractionSlug"],
          message: "An attraction may appear only once in an import batch.",
        });
      }
      seen.add(record.attractionSlug);
    });
  });
