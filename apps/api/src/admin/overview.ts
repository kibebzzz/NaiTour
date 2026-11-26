import { z } from "zod";
import { BookingStatus, PaymentStatus } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";

const countSchema = z.number().int().nonnegative();

const bookingStatuses = Object.values(BookingStatus);
const paymentStatuses = Object.values(PaymentStatus);

const statusCountSchema = (statuses: readonly string[]) =>
  z.object(Object.fromEntries(statuses.map((status) => [status, countSchema]))).strict();

export const adminOverviewResponseSchema = z
  .object({
    generatedAt: z.iso.datetime(),
    metrics: z
      .object({
        pendingGuideApplications: countSchema,
        pendingGuideServices: countSchema,
        verifiedGuides: countSchema,
        publishedAttractions: countSchema,
        publishedActivities: countSchema,
        activeUsers: countSchema,
      })
      .strict(),
    bookingsByStatus: statusCountSchema(bookingStatuses),
    paymentsByStatus: statusCountSchema(paymentStatuses),
  })
  .strict();

export type AdminOverviewResponse = z.infer<typeof adminOverviewResponseSchema>;

type OverviewDataSource = Pick<
  typeof prisma,
  "guideProfile" | "guideService" | "attraction" | "activity" | "user" | "booking" | "payment"
>;

function statusCounts<T extends string>(
  statuses: readonly T[],
  groups: readonly { status: T; _count: { _all: number } }[],
): Record<T, number> {
  const result = Object.fromEntries(statuses.map((status) => [status, 0])) as Record<T, number>;
  for (const group of groups) result[group.status] = group._count._all;
  return result;
}

export async function getAdminOverview(dataSource: OverviewDataSource = prisma) {
  const [
    pendingGuideApplications,
    pendingGuideServices,
    verifiedGuides,
    publishedAttractions,
    publishedActivities,
    activeUsers,
    bookingGroups,
    paymentGroups,
  ] = await Promise.all([
    dataSource.guideProfile.count({ where: { verificationStatus: "PENDING" } }),
    dataSource.guideService.count({ where: { status: "PENDING" } }),
    dataSource.guideProfile.count({
      where: {
        verificationStatus: "VERIFIED",
        verifiedAt: { not: null },
        user: { is: { role: "GUIDE", isActive: true } },
      },
    }),
    dataSource.attraction.count({
      where: { status: "PUBLISHED", category: { is: { isActive: true } } },
    }),
    dataSource.activity.count({
      where: { status: "PUBLISHED", category: { is: { isActive: true } } },
    }),
    dataSource.user.count({ where: { isActive: true } }),
    dataSource.booking.groupBy({ by: ["status"], _count: { _all: true } }),
    dataSource.payment.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);

  return adminOverviewResponseSchema.parse({
    generatedAt: new Date().toISOString(),
    metrics: {
      pendingGuideApplications,
      pendingGuideServices,
      verifiedGuides,
      publishedAttractions,
      publishedActivities,
      activeUsers,
    },
    bookingsByStatus: statusCounts(bookingStatuses, bookingGroups),
    paymentsByStatus: statusCounts(paymentStatuses, paymentGroups),
  });
}
