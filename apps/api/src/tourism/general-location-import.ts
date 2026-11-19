import { generalLocationImportManifestSchema } from "./general-location-schemas.ts";

export type GeneralLocationImportRecord = {
  attractionSlug: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  sourceUrl: string;
  publisher: string;
  sourceCheckedAt: string;
  supportedFacts: Array<"ATTRACTION_IDENTITY" | "GENERAL_LOCATION" | "COORDINATES">;
};

export type GeneralLocationImportTarget = "naitour_dev" | "naitour_test";

export type ExistingGeneralLocationAttraction = {
  id: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  categoryIsActive: boolean;
  hasGeneralLocation: boolean;
  hasVerifiedEntrance: boolean;
};

export type GeneralLocationImportItem = {
  record: GeneralLocationImportRecord;
  attractionId: string | null;
  status:
    | "READY_TO_CREATE"
    | "SKIP_ALREADY_EXISTS"
    | "BLOCKED_ATTRACTION_NOT_FOUND"
    | "BLOCKED_ATTRACTION_NOT_PUBLISHED"
    | "BLOCKED_CATEGORY_INACTIVE"
    | "BLOCKED_VERIFIED_ENTRANCE_EXISTS";
};

export type GeneralLocationImportStore = {
  currentDatabase(): Promise<string>;
  findAttractions(slugs: string[]): Promise<ExistingGeneralLocationAttraction[]>;
  createLocation(
    attractionId: string,
    record: GeneralLocationImportRecord,
  ): Promise<{ id: string }>;
  transaction<T>(
    operation: (transactionStore: GeneralLocationImportStore) => Promise<T>,
  ): Promise<T>;
};

export type GeneralLocationImportPlan = {
  target: GeneralLocationImportTarget;
  items: GeneralLocationImportItem[];
  canApply: boolean;
};

function assertDatabaseTarget(target: GeneralLocationImportTarget, current: string): void {
  if (current !== target) {
    throw new Error(
      `Database target mismatch: expected ${target}, connected database is ${current}.`,
    );
  }
}

function validatedRecords(records: unknown): GeneralLocationImportRecord[] {
  const parsed = generalLocationImportManifestSchema.safeParse(records);
  if (!parsed.success) {
    throw new Error("General-location import manifest is invalid; no records were written.");
  }
  return parsed.data as GeneralLocationImportRecord[];
}

async function makePlan(
  target: GeneralLocationImportTarget,
  records: GeneralLocationImportRecord[],
  store: GeneralLocationImportStore,
): Promise<GeneralLocationImportPlan> {
  const existing = await store.findAttractions(records.map(({ attractionSlug }) => attractionSlug));
  const bySlug = new Map(existing.map((attraction) => [attraction.slug, attraction]));
  const items = records.map((record): GeneralLocationImportItem => {
    const attraction = bySlug.get(record.attractionSlug);
    if (!attraction) {
      return { record, attractionId: null, status: "BLOCKED_ATTRACTION_NOT_FOUND" };
    }
    if (attraction.status !== "PUBLISHED") {
      return { record, attractionId: attraction.id, status: "BLOCKED_ATTRACTION_NOT_PUBLISHED" };
    }
    if (!attraction.categoryIsActive) {
      return { record, attractionId: attraction.id, status: "BLOCKED_CATEGORY_INACTIVE" };
    }
    if (attraction.hasGeneralLocation) {
      return { record, attractionId: attraction.id, status: "SKIP_ALREADY_EXISTS" };
    }
    if (attraction.hasVerifiedEntrance) {
      return { record, attractionId: attraction.id, status: "BLOCKED_VERIFIED_ENTRANCE_EXISTS" };
    }
    return { record, attractionId: attraction.id, status: "READY_TO_CREATE" };
  });
  const blockingStatuses = new Set([
    "BLOCKED_ATTRACTION_NOT_FOUND",
    "BLOCKED_ATTRACTION_NOT_PUBLISHED",
    "BLOCKED_CATEGORY_INACTIVE",
    "BLOCKED_VERIFIED_ENTRANCE_EXISTS",
  ]);
  return {
    target,
    items,
    canApply: items.every((item) => !blockingStatuses.has(item.status)),
  };
}

export async function previewGeneralLocationImport(
  records: unknown,
  target: GeneralLocationImportTarget,
  store: GeneralLocationImportStore,
): Promise<GeneralLocationImportPlan> {
  assertDatabaseTarget(target, await store.currentDatabase());
  return makePlan(target, validatedRecords(records), store);
}

export function generalLocationImportConfirmation(target: GeneralLocationImportTarget): string {
  return `IMPORT GENERAL ATTRACTION LOCATIONS INTO ${target.toUpperCase()}`;
}

export async function applyGeneralLocationImport(
  records: unknown,
  target: GeneralLocationImportTarget,
  confirmation: string,
  store: GeneralLocationImportStore,
): Promise<{ created: Array<{ attractionSlug: string; id: string }>; skipped: string[] }> {
  if (confirmation !== generalLocationImportConfirmation(target)) {
    throw new Error("Import confirmation did not match; no records were written.");
  }
  const normalizedRecords = validatedRecords(records);
  const initialPlan = await previewGeneralLocationImport(normalizedRecords, target, store);
  if (!initialPlan.canApply) {
    throw new Error("Import contains ineligible attractions; no records were written.");
  }

  return store.transaction(async (transactionStore) => {
    assertDatabaseTarget(target, await transactionStore.currentDatabase());
    const currentPlan = await makePlan(target, normalizedRecords, transactionStore);
    const originalStatuses = initialPlan.items.map(({ record, attractionId, status }) => ({
      slug: record.attractionSlug,
      attractionId,
      status,
    }));
    const currentStatuses = currentPlan.items.map(({ record, attractionId, status }) => ({
      slug: record.attractionSlug,
      attractionId,
      status,
    }));
    if (JSON.stringify(originalStatuses) !== JSON.stringify(currentStatuses)) {
      throw new Error("Import preflight changed before the transaction; no records were written.");
    }
    if (!currentPlan.canApply) {
      throw new Error("Import contains ineligible attractions; no records were written.");
    }

    const created: Array<{ attractionSlug: string; id: string }> = [];
    const skipped: string[] = [];
    for (const item of currentPlan.items) {
      if (item.status === "SKIP_ALREADY_EXISTS") {
        skipped.push(item.record.attractionSlug);
      } else {
        const result = await transactionStore.createLocation(item.attractionId!, item.record);
        created.push({ attractionSlug: item.record.attractionSlug, id: result.id });
      }
    }
    return { created, skipped };
  });
}
