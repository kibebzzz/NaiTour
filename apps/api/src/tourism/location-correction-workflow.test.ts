import { describe, expect, it } from "vitest";
import {
  assertLocalDevelopmentDatabaseUrl,
  developmentConfirmationPhrase,
  developmentLocationCorrectionPlan,
  isDevelopmentConfirmationAccepted,
  validateCorrectionPlan,
} from "./location-correction-workflow.ts";

describe("development location correction safeguards", () => {
  it("pins the reviewed development IDs, slugs, category relationships and publication states", () => {
    validateCorrectionPlan(developmentLocationCorrectionPlan);
    expect(developmentLocationCorrectionPlan.databaseName).toBe("naitour_dev");
    expect(developmentLocationCorrectionPlan.requireExactDatabaseContent).toBe(true);
    expect(developmentLocationCorrectionPlan.categories).toHaveLength(7);
    expect(developmentLocationCorrectionPlan.categories.every(({ isActive }) => isActive)).toBe(
      true,
    );
    expect(developmentLocationCorrectionPlan.attractions).toHaveLength(10);
    expect(developmentLocationCorrectionPlan.activities).toHaveLength(9);
    expect(
      developmentLocationCorrectionPlan.attractions.filter(({ status }) => status === "PUBLISHED"),
    ).toHaveLength(9);
    expect(
      developmentLocationCorrectionPlan.activities.filter(({ status }) => status === "PUBLISHED"),
    ).toHaveLength(7);
    expect(
      developmentLocationCorrectionPlan.attractions.find(
        ({ slug }) => slug === "sheldrick-wildlife-trust-nairobi-nursery",
      )?.status,
    ).toBe("DRAFT");
    expect(
      developmentLocationCorrectionPlan.activities
        .filter(({ status }) => status === "DRAFT")
        .map(({ slug }) => slug)
        .sort(),
    ).toEqual([
      "nairobi-arboretum-self-guided-tree-walk",
      "sheldrick-nairobi-nursery-prebooked-visit",
    ]);
    expect(
      developmentLocationCorrectionPlan.activities.every(({ attractionId }) =>
        developmentLocationCorrectionPlan.attractions.some(({ id }) => id === attractionId),
      ),
    ).toBe(true);
  });

  it("accepts only localhost naitour_dev URLs", () => {
    expect(() =>
      assertLocalDevelopmentDatabaseUrl("postgresql://user:pass@localhost:5432/naitour_dev"),
    ).not.toThrow();
    expect(() =>
      assertLocalDevelopmentDatabaseUrl("postgresql://user:pass@localhost:5432/naitour_test"),
    ).toThrow("Development location updates are restricted to local naitour_dev.");
    expect(() =>
      assertLocalDevelopmentDatabaseUrl("postgresql://user:pass@example.invalid:5432/naitour_dev"),
    ).toThrow("Development location updates are restricted to local naitour_dev.");
    expect(() => assertLocalDevelopmentDatabaseUrl("not-a-url")).toThrow(
      "DATABASE_URL is not a valid local development database URL.",
    );
  });

  it("requires the exact interactive confirmation string", () => {
    expect(isDevelopmentConfirmationAccepted(developmentConfirmationPhrase)).toBe(true);
    expect(isDevelopmentConfirmationAccepted("yes")).toBe(false);
    expect(isDevelopmentConfirmationAccepted("APPLY NAITOUR_TEST LOCATION CORRECTIONS")).toBe(
      false,
    );
  });

  it("rejects duplicate or incomplete plans", () => {
    expect(() =>
      validateCorrectionPlan({
        ...developmentLocationCorrectionPlan,
        activities: [
          developmentLocationCorrectionPlan.activities[0]!,
          developmentLocationCorrectionPlan.activities[0]!,
        ],
      }),
    ).toThrow("Correction plan contains duplicate activity slugs.");

    expect(() =>
      validateCorrectionPlan({
        ...developmentLocationCorrectionPlan,
        categories: [],
      }),
    ).toThrow("Correction plan has incomplete category or venue relationships.");
  });
});
