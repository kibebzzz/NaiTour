import type { Prisma } from "../generated/prisma/client.ts";

export const guideServiceOwnerSelect = {
  id: true,
  title: true,
  description: true,
  serviceArea: true,
  attractionId: true,
  durationMinutes: true,
  price: true,
  currency: true,
  languages: true,
  availabilityDescription: true,
  status: true,
  revision: true,
  submittedRevision: true,
  submittedAt: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  attraction: { select: { id: true, slug: true, name: true } },
  history: {
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      serviceRevision: true,
      eventType: true,
      fromStatus: true,
      toStatus: true,
      applicantFeedback: true,
      createdAt: true,
    },
  },
} satisfies Prisma.GuideServiceSelect;

export const guideServiceListSelect = {
  ...guideServiceOwnerSelect,
  history: false,
} satisfies Prisma.GuideServiceSelect;

export function toGuideServiceView(
  record: Prisma.GuideServiceGetPayload<{ select: typeof guideServiceOwnerSelect }>,
) {
  return {
    id: record.id,
    title: record.title,
    description: record.description,
    serviceArea: record.serviceArea,
    attractionId: record.attractionId,
    attraction: record.attraction,
    durationMinutes: record.durationMinutes,
    price: record.price?.toFixed(2) ?? null,
    currency: record.currency,
    languages: record.languages,
    availabilityDescription: record.availabilityDescription,
    status: record.status,
    revision: record.revision,
    submittedRevision: record.submittedRevision,
    submittedAt: record.submittedAt?.toISOString() ?? null,
    publishedAt: record.publishedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    history: record.history.map((event) => ({
      serviceRevision: event.serviceRevision,
      eventType: event.eventType,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      feedback: event.applicantFeedback,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}

export function toGuideServiceListItem(
  record: Prisma.GuideServiceGetPayload<{ select: typeof guideServiceListSelect }>,
) {
  return {
    id: record.id,
    title: record.title,
    description: record.description,
    serviceArea: record.serviceArea,
    attractionId: record.attractionId,
    attraction: record.attraction,
    durationMinutes: record.durationMinutes,
    price: record.price?.toFixed(2) ?? null,
    currency: record.currency,
    languages: record.languages,
    availabilityDescription: record.availabilityDescription,
    status: record.status,
    revision: record.revision,
    submittedRevision: record.submittedRevision,
    submittedAt: record.submittedAt?.toISOString() ?? null,
    publishedAt: record.publishedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
