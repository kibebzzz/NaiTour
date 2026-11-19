import { describe, expect, it } from "vitest";
import {
  applyGeneralLocationImport,
  generalLocationImportConfirmation,
  previewGeneralLocationImport,
  type GeneralLocationImportRecord,
  type GeneralLocationImportStore,
  type ExistingGeneralLocationAttraction,
} from "./general-location-import.ts";

const record: GeneralLocationImportRecord = {
  attractionSlug: "karura-forest",
  latitude: -1.24732,
  longitude: 36.81725,
  sourceUrl: "https://example.org/karura-location",
  publisher: "Reliable source",
  sourceCheckedAt: "2026-11-18",
  supportedFacts: ["GENERAL_LOCATION", "COORDINATES"],
};

function createStore(
  options: {
    databaseName?: string;
    existing?: ExistingGeneralLocationAttraction[];
  } = {},
) {
  const state = {
    existing: options.existing ?? [eligibleAttraction("attraction-1", record.attractionSlug)],
    created: [] as Array<{ id: string; attractionId: string; record: GeneralLocationImportRecord }>,
    writes: 0,
  };
  const build = (): GeneralLocationImportStore => ({
    async currentDatabase() {
      return options.databaseName ?? "naitour_test";
    },
    async findAttractions(slugs) {
      return state.existing.filter(({ slug }) => slugs.includes(slug));
    },
    async createLocation(attractionId, value) {
      state.writes += 1;
      const created = { id: `location-${state.writes}`, attractionId, record: value };
      state.created.push(created);
      return { id: created.id };
    },
    async transaction(operation) {
      const createdBefore = state.created.length;
      const writesBefore = state.writes;
      try {
        return await operation(build());
      } catch (error) {
        state.created.length = createdBefore;
        state.writes = writesBefore;
        throw error;
      }
    },
  });
  return { store: build(), state };
}

function eligibleAttraction(
  id: string,
  slug: string,
  overrides: Partial<ExistingGeneralLocationAttraction> = {},
): ExistingGeneralLocationAttraction {
  return {
    id,
    slug,
    status: "PUBLISHED",
    categoryIsActive: true,
    hasGeneralLocation: false,
    hasVerifiedEntrance: false,
    ...overrides,
  };
}

describe("general attraction location import safeguards", () => {
  it("rejects an unexpected connected database before reading attractions", async () => {
    const { store, state } = createStore({ databaseName: "naitour_dev" });
    await expect(previewGeneralLocationImport([record], "naitour_test", store)).rejects.toThrow(
      "Database target mismatch",
    );
    expect(state.writes).toBe(0);
  });

  it("previews new, duplicate and missing attractions without writes", async () => {
    const { store, state } = createStore({
      existing: [
        eligibleAttraction("attraction-1", "karura-forest"),
        eligibleAttraction("attraction-2", "nairobi-arboretum", { hasGeneralLocation: true }),
      ],
    });
    const plan = await previewGeneralLocationImport(
      [
        record,
        { ...record, attractionSlug: "nairobi-arboretum" },
        { ...record, attractionSlug: "missing" },
      ],
      "naitour_test",
      store,
    );
    expect(plan.items.map(({ status }) => status)).toEqual([
      "READY_TO_CREATE",
      "SKIP_ALREADY_EXISTS",
      "BLOCKED_ATTRACTION_NOT_FOUND",
    ]);
    expect(plan.canApply).toBe(false);
    expect(state.writes).toBe(0);
  });

  it("blocks unpublished attractions, inactive categories, and attractions with verified entrances", async () => {
    const { store, state } = createStore({
      existing: [
        eligibleAttraction("draft", "draft-attraction", { status: "DRAFT" }),
        eligibleAttraction("inactive", "inactive-category", { categoryIsActive: false }),
        eligibleAttraction("entrance", "verified-entrance", { hasVerifiedEntrance: true }),
      ],
    });
    const plan = await previewGeneralLocationImport(
      [
        { ...record, attractionSlug: "draft-attraction" },
        { ...record, attractionSlug: "inactive-category" },
        { ...record, attractionSlug: "verified-entrance" },
      ],
      "naitour_test",
      store,
    );

    expect(plan.items.map(({ status }) => status)).toEqual([
      "BLOCKED_ATTRACTION_NOT_PUBLISHED",
      "BLOCKED_CATEGORY_INACTIVE",
      "BLOCKED_VERIFIED_ENTRANCE_EXISTS",
    ]);
    expect(plan.canApply).toBe(false);
    expect(state.writes).toBe(0);
  });

  it("rejects a mixed eligible and ineligible batch before any partial writes", async () => {
    const { store, state } = createStore({
      existing: [
        eligibleAttraction("eligible", "karura-forest"),
        eligibleAttraction("draft", "draft-attraction", { status: "DRAFT" }),
      ],
    });
    await expect(
      applyGeneralLocationImport(
        [record, { ...record, attractionSlug: "draft-attraction" }],
        "naitour_test",
        generalLocationImportConfirmation("naitour_test"),
        store,
      ),
    ).rejects.toThrow("ineligible attractions; no records were written");
    expect(state.writes).toBe(0);
    expect(state.created).toHaveLength(0);
  });

  it("requires the target-specific confirmation and creates only missing locations", async () => {
    const { store, state } = createStore({
      existing: [
        eligibleAttraction("attraction-1", "karura-forest"),
        eligibleAttraction("attraction-2", "nairobi-arboretum", { hasGeneralLocation: true }),
      ],
    });
    const records = [record, { ...record, attractionSlug: "nairobi-arboretum" }];
    await expect(applyGeneralLocationImport(records, "naitour_test", "yes", store)).rejects.toThrow(
      "confirmation did not match",
    );
    const result = await applyGeneralLocationImport(
      records,
      "naitour_test",
      generalLocationImportConfirmation("naitour_test"),
      store,
    );
    expect(result.created).toHaveLength(1);
    expect(result.skipped).toEqual(["nairobi-arboretum"]);
    expect(state.writes).toBe(1);
  });

  it("does not overwrite a record that appears after preview", async () => {
    const { store, state } = createStore();
    const originalTransaction = store.transaction;
    store.transaction = async (operation) => {
      state.existing[0].hasGeneralLocation = true;
      return originalTransaction(operation);
    };
    await expect(
      applyGeneralLocationImport(
        [record],
        "naitour_test",
        generalLocationImportConfirmation("naitour_test"),
        store,
      ),
    ).rejects.toThrow("preflight changed");
    expect(state.writes).toBe(0);
  });
});
