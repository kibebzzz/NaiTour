import { describe, expect, it } from "vitest";
import {
  guideServiceCreateSchema,
  guideServiceListQuerySchema,
  guideServicePriceSchema,
  guideServiceSubmissionSchema,
  guideServiceUpdateSchema,
} from "./service-schemas.ts";

const completeService = {
  title: "Nairobi heritage walk",
  description: "A guided walk through Nairobi's history, architecture and local stories.",
  serviceArea: "Nairobi CBD",
  durationMinutes: 180,
  price: "2500.00",
  languages: ["English", "Kiswahili"],
  availabilityDescription: "Contact the guide to discuss suitable dates.",
};

describe("guide service schemas", () => {
  it("allows a minimal draft and fills only safe service defaults", () => {
    expect(guideServiceCreateSchema.parse({ title: "Draft walk" })).toMatchObject({
      title: "Draft walk",
      description: "",
      attractionId: null,
      price: null,
      languages: [],
    });
  });

  it("rejects client-controlled owner, status, publication and review fields", () => {
    expect(
      guideServiceCreateSchema.safeParse({ title: "Walk", status: "PUBLISHED", guideUserId: "x" })
        .success,
    ).toBe(false);
  });

  it("accepts only nonnegative two-decimal KES price strings", () => {
    for (const value of ["0", "12.5", "9999999999.99"]) {
      expect(guideServicePriceSchema.safeParse(value).success).toBe(true);
    }
    for (const value of ["-1", "1.001", "10000000000.00", "1e3", "NaN"]) {
      expect(guideServicePriceSchema.safeParse(value).success).toBe(false);
    }
  });

  it("requires meaningful public service details before submission", () => {
    expect(guideServiceSubmissionSchema.safeParse(completeService).success).toBe(true);
    expect(
      guideServiceSubmissionSchema.safeParse({ ...completeService, description: "Short" }).success,
    ).toBe(false);
  });

  it("rejects unsupported update fields and empty updates", () => {
    expect(guideServiceUpdateSchema.safeParse({}).success).toBe(false);
    expect(guideServiceUpdateSchema.safeParse({ reviewerUserId: "not-accepted" }).success).toBe(
      false,
    );
  });

  it("bounds pagination and rejects unsupported list filters", () => {
    expect(guideServiceListQuerySchema.parse({ page: "2", pageSize: "20" })).toMatchObject({
      page: 2,
      pageSize: 20,
    });
    expect(guideServiceListQuerySchema.safeParse({ pageSize: "100" }).success).toBe(false);
    expect(guideServiceListQuerySchema.safeParse({ guideUserId: "someone-else" }).success).toBe(
      false,
    );
  });
});
