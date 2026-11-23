import type { GuideApplication } from "../api/guide.ts";
import type { GuideServiceFields } from "../api/guide-services.ts";

export const emptyGuideServiceFields: GuideServiceFields = {
  title: "",
  description: "",
  serviceArea: "",
  attractionId: null,
  durationMinutes: null,
  price: null,
  languages: [],
  availabilityDescription: "",
};

export function splitServiceLanguages(value: string) {
  const seen = new Set<string>();
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => {
      const normalized = item.toLocaleLowerCase("en");
      if (!item || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
}

export function getGuideServiceSubmissionBlockers(fields: GuideServiceFields) {
  const missing: string[] = [];
  if (fields.title.trim().length < 5) missing.push("Title (at least 5 characters)");
  if (fields.description.trim().length < 30) missing.push("Description (at least 30 characters)");
  if (!fields.serviceArea?.trim()) missing.push("Service area");
  if (fields.languages.length === 0) missing.push("At least one language");
  if (fields.price !== null && !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(fields.price)) {
    missing.push("Price (KES, up to two decimal places)");
  }
  return missing;
}

export function canSubmitGuideService(
  fields: GuideServiceFields,
  verificationStatus: GuideApplication["verificationStatus"] | null,
) {
  return (
    verificationStatus === "VERIFIED" && getGuideServiceSubmissionBlockers(fields).length === 0
  );
}

export function serviceFieldsFromRecord(service: GuideServiceFields): GuideServiceFields {
  return {
    ...service,
    serviceArea: service.serviceArea ?? "",
    availabilityDescription: service.availabilityDescription ?? "",
  };
}
