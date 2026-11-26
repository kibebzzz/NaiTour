import { describe, expect, it, vi } from "vitest";
import { BookingStatus, PaymentStatus } from "../generated/prisma/client.ts";
import { getAdminOverview, type AdminOverviewResponse } from "./overview.ts";

function dataSource(overrides: Record<string, unknown> = {}) {
  const count = vi.fn(async () => 0);
  const groupBy = vi.fn(async () => [] as Array<{ status: string; _count: { _all: number } }>);
  const source = {
    guideProfile: { count },
    guideService: { count },
    attraction: { count },
    activity: { count },
    user: { count },
    booking: { groupBy },
    payment: { groupBy },
    ...overrides,
  };
  return { source, count, groupBy };
}

describe("administrator overview aggregation", () => {
  it("returns a validated zero-count response when the database has no records", async () => {
    const { source } = dataSource();
    const result = await getAdminOverview(source as never);

    expect(result.metrics).toEqual({
      pendingGuideApplications: 0,
      pendingGuideServices: 0,
      verifiedGuides: 0,
      publishedAttractions: 0,
      publishedActivities: 0,
      activeUsers: 0,
    });
    expect(result.bookingsByStatus).toEqual(
      Object.fromEntries(Object.values(BookingStatus).map((status) => [status, 0])),
    );
    expect(result.paymentsByStatus).toEqual(
      Object.fromEntries(Object.values(PaymentStatus).map((status) => [status, 0])),
    );
    expect(Number.isNaN(Date.parse(result.generatedAt))).toBe(false);
  });

  it("uses bounded database counts and grouped statuses without loading records", async () => {
    const { source } = dataSource({
      guideProfile: {
        count: vi.fn().mockResolvedValueOnce(3).mockResolvedValueOnce(8),
      },
      guideService: { count: vi.fn().mockResolvedValue(4) },
      attraction: { count: vi.fn().mockResolvedValue(10) },
      activity: { count: vi.fn().mockResolvedValue(7) },
      user: { count: vi.fn().mockResolvedValue(25) },
      booking: {
        groupBy: vi.fn().mockResolvedValue([
          { status: BookingStatus.CONFIRMED, _count: { _all: 2 } },
          { status: BookingStatus.PENDING_GUIDE, _count: { _all: 5 } },
        ]),
      },
      payment: {
        groupBy: vi
          .fn()
          .mockResolvedValue([{ status: PaymentStatus.SUCCEEDED, _count: { _all: 2 } }]),
      },
    });

    const result: AdminOverviewResponse = await getAdminOverview(source as never);

    expect(result.metrics).toEqual({
      pendingGuideApplications: 3,
      pendingGuideServices: 4,
      verifiedGuides: 8,
      publishedAttractions: 10,
      publishedActivities: 7,
      activeUsers: 25,
    });
    expect(result.bookingsByStatus.PENDING_GUIDE).toBe(5);
    expect(result.bookingsByStatus.CONFIRMED).toBe(2);
    expect(result.bookingsByStatus.CANCELLED).toBe(0);
    expect(result.paymentsByStatus.SUCCEEDED).toBe(2);
    expect(result.paymentsByStatus.FAILED).toBe(0);
    expect(source.guideProfile.count).toHaveBeenNthCalledWith(1, {
      where: { verificationStatus: "PENDING" },
    });
    expect(source.guideProfile.count).toHaveBeenNthCalledWith(2, {
      where: {
        verificationStatus: "VERIFIED",
        verifiedAt: { not: null },
        user: { is: { role: "GUIDE", isActive: true } },
      },
    });
    expect(source.attraction.count).toHaveBeenCalledWith({
      where: { status: "PUBLISHED", category: { is: { isActive: true } } },
    });
    expect(source.activity.count).toHaveBeenCalledWith({
      where: { status: "PUBLISHED", category: { is: { isActive: true } } },
    });
    expect(source.booking.groupBy).toHaveBeenCalledWith({
      by: ["status"],
      _count: { _all: true },
    });
  });

  it("exposes only aggregate status information and no record or payment details", async () => {
    const { source } = dataSource();
    const result = await getAdminOverview(source as never);
    const serialized = JSON.stringify(result);

    expect(Object.keys(result)).toEqual([
      "generatedAt",
      "metrics",
      "bookingsByStatus",
      "paymentsByStatus",
    ]);
    expect(serialized).not.toMatch(/email|phone|document|credential|amount|identity/i);
  });
});
