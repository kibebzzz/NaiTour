import {
  Prisma,
  type GuideServiceEventType,
  type GuideServiceStatus,
} from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { cancelOpenRequestsForService } from "./request-service.ts";
import { guideServiceSubmissionSchema } from "./service-schemas.ts";
import type { GuideServiceReviewQueueQuery } from "./service-review-schemas.ts";

export class GuideServiceReviewError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Array<{ field: string; message: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const queueSelect = {
  id: true,
  guideUserId: true,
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
  guideProfile: {
    select: {
      displayName: true,
      verificationStatus: true,
      verifiedAt: true,
      user: { select: { isActive: true } },
    },
  },
  attraction: {
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      category: { select: { isActive: true } },
    },
  },
} satisfies Prisma.GuideServiceSelect;

const detailSelect = {
  ...queueSelect,
  approvedGuideVerifiedAt: true,
  reviewedAt: true,
  reviewedByUserId: true,
  applicantFeedback: true,
  privateReviewNote: true,
  guideProfile: {
    select: {
      userId: true,
      displayName: true,
      bio: true,
      languages: true,
      guidingSpecializations: true,
      serviceAreas: true,
      experienceSummary: true,
      verificationStatus: true,
      verifiedAt: true,
      user: { select: { role: true, isActive: true } },
    },
  },
  history: {
    orderBy: { createdAt: "desc" as const },
    take: 100,
    select: {
      actorUserId: true,
      serviceRevision: true,
      eventType: true,
      fromStatus: true,
      toStatus: true,
      applicantFeedback: true,
      privateNote: true,
      createdAt: true,
    },
  },
} satisfies Prisma.GuideServiceSelect;

const decisionSelect = {
  id: true,
  guideUserId: true,
  attractionId: true,
  title: true,
  description: true,
  serviceArea: true,
  durationMinutes: true,
  price: true,
  languages: true,
  availabilityDescription: true,
  status: true,
  revision: true,
  submittedRevision: true,
} satisfies Prisma.GuideServiceSelect;

type DecisionRecord = Prisma.GuideServiceGetPayload<{ select: typeof decisionSelect }>;
type Transaction = Prisma.TransactionClient;

function serializeQueueItem(record: Prisma.GuideServiceGetPayload<{ select: typeof queueSelect }>) {
  return {
    id: record.id,
    guideUserId: record.guideUserId,
    title: record.title,
    description: record.description,
    serviceArea: record.serviceArea,
    attractionId: record.attractionId,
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
    guide: {
      displayName: record.guideProfile.displayName,
      verificationStatus: record.guideProfile.verificationStatus,
      verifiedAt: record.guideProfile.verifiedAt?.toISOString() ?? null,
      accountActive: record.guideProfile.user.isActive,
    },
    attraction: record.attraction
      ? {
          id: record.attraction.id,
          slug: record.attraction.slug,
          name: record.attraction.name,
          status: record.attraction.status,
          categoryActive: record.attraction.category.isActive,
        }
      : null,
  };
}

function serializeAdminDetail(
  record: Prisma.GuideServiceGetPayload<{ select: typeof detailSelect }>,
) {
  return {
    ...serializeQueueItem(record),
    approvedGuideVerifiedAt: record.approvedGuideVerifiedAt?.toISOString() ?? null,
    reviewedAt: record.reviewedAt?.toISOString() ?? null,
    reviewedByUserId: record.reviewedByUserId,
    applicantFeedback: record.applicantFeedback,
    privateReviewNote: record.privateReviewNote,
    guide: {
      ...serializeQueueItem(record).guide,
      userId: record.guideProfile.userId,
      role: record.guideProfile.user.role,
      bio: record.guideProfile.bio,
      languages: record.guideProfile.languages,
      specializations: record.guideProfile.guidingSpecializations,
      serviceAreas: record.guideProfile.serviceAreas,
      experienceSummary: record.guideProfile.experienceSummary,
    },
    history: record.history.map((entry) => ({
      actorUserId: entry.actorUserId,
      serviceRevision: entry.serviceRevision,
      eventType: entry.eventType,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      applicantFeedback: entry.applicantFeedback,
      privateNote: entry.privateNote,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

export async function listGuideServiceReviewQueue(
  reviewerUserId: string,
  filters: GuideServiceReviewQueueQuery,
) {
  const where: Prisma.GuideServiceWhereInput = {
    status: filters.status,
    guideUserId: { not: reviewerUserId },
    ...(filters.q
      ? {
          OR: [
            { title: { contains: filters.q, mode: "insensitive" } },
            { description: { contains: filters.q, mode: "insensitive" } },
            { serviceArea: { contains: filters.q, mode: "insensitive" } },
            { guideProfile: { is: { displayName: { contains: filters.q, mode: "insensitive" } } } },
            { attraction: { is: { name: { contains: filters.q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
  const skip = (filters.page - 1) * filters.pageSize;
  const [records, totalItems] = await Promise.all([
    prisma.guideService.findMany({
      where,
      select: queueSelect,
      orderBy: [{ submittedAt: "desc" }, { id: "asc" }],
      skip,
      take: filters.pageSize,
    }),
    prisma.guideService.count({ where }),
  ]);
  return {
    services: records.map(serializeQueueItem),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.pageSize),
    },
  };
}

export async function getGuideServiceReviewDetail(reviewerUserId: string, serviceId: string) {
  const record = await prisma.guideService.findUnique({
    where: { id: serviceId },
    select: detailSelect,
  });
  if (!record || record.guideUserId === reviewerUserId) {
    throw new GuideServiceReviewError(404, "SERVICE_NOT_FOUND", "Guide service not found.");
  }
  return { service: serializeAdminDetail(record) };
}

async function assertReviewer(transaction: Transaction, reviewerUserId: string) {
  const reviewer = await transaction.user.findUnique({
    where: { id: reviewerUserId },
    select: { role: true, isActive: true },
  });
  if (!reviewer?.isActive || reviewer.role !== "ADMIN") {
    throw new GuideServiceReviewError(
      403,
      "ADMIN_REQUIRED",
      "An active administrator is required.",
    );
  }
}

function assertNotSelfReview(record: DecisionRecord, reviewerUserId: string) {
  if (record.guideUserId === reviewerUserId) {
    throw new GuideServiceReviewError(404, "SERVICE_NOT_FOUND", "Guide service not found.");
  }
}

function assertStatus(record: DecisionRecord, expected: GuideServiceStatus) {
  if (record.status !== expected) {
    throw new GuideServiceReviewError(
      409,
      "SERVICE_STATE_CONFLICT",
      `Only a ${expected.toLowerCase()} service can receive this decision.`,
    );
  }
}

function assertSubmittedRevision(record: DecisionRecord) {
  if (record.submittedRevision === null || record.submittedRevision !== record.revision) {
    throw new GuideServiceReviewError(
      409,
      "SERVICE_REVISION_CONFLICT",
      "The current service revision is not the submitted revision.",
    );
  }
}

async function assertGuideAndAttractionEligibility(
  transaction: Transaction,
  record: DecisionRecord,
) {
  const profile = await transaction.guideProfile.findUnique({
    where: { userId: record.guideUserId },
    select: {
      verificationStatus: true,
      verifiedAt: true,
      user: { select: { role: true, isActive: true } },
    },
  });
  if (
    !profile?.user.isActive ||
    profile.user.role !== "GUIDE" ||
    profile.verificationStatus !== "VERIFIED" ||
    !profile.verifiedAt
  ) {
    throw new GuideServiceReviewError(
      409,
      "GUIDE_NOT_ELIGIBLE",
      "The guide must be active and currently verified before this service can be approved.",
    );
  }

  if (record.attractionId) {
    const attraction = await transaction.attraction.findFirst({
      where: { id: record.attractionId, status: "PUBLISHED", category: { isActive: true } },
      select: { id: true },
    });
    if (!attraction) {
      throw new GuideServiceReviewError(
        409,
        "ATTRACTION_NOT_ELIGIBLE",
        "The associated attraction must be published in an active category.",
      );
    }
  }

  return profile.verifiedAt;
}

function assertComplete(record: DecisionRecord) {
  const result = guideServiceSubmissionSchema.safeParse({
    title: record.title,
    description: record.description,
    serviceArea: record.serviceArea,
    durationMinutes: record.durationMinutes,
    price: record.price?.toFixed(2) ?? null,
    languages: record.languages,
    availabilityDescription: record.availabilityDescription,
  });
  if (!result.success) {
    throw new GuideServiceReviewError(
      409,
      "SERVICE_INCOMPLETE",
      "The current service revision is incomplete or invalid.",
      result.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    );
  }
}

async function loadDecisionRecord(
  transaction: Transaction,
  serviceId: string,
  reviewerUserId: string,
) {
  const record = await transaction.guideService.findUnique({
    where: { id: serviceId },
    select: decisionSelect,
  });
  if (!record)
    throw new GuideServiceReviewError(404, "SERVICE_NOT_FOUND", "Guide service not found.");
  assertNotSelfReview(record, reviewerUserId);
  return record;
}

async function transition(
  transaction: Transaction,
  record: DecisionRecord,
  reviewerUserId: string,
  args: {
    expectedStatus: GuideServiceStatus;
    toStatus: GuideServiceStatus;
    eventType: GuideServiceEventType;
    privateNote: string;
    applicantFeedback: string | null;
    data: Prisma.GuideServiceUncheckedUpdateManyInput;
    requireSubmittedRevision?: boolean;
  },
) {
  const where: Prisma.GuideServiceWhereInput = {
    id: record.id,
    guideUserId: { not: reviewerUserId },
    status: args.expectedStatus,
    revision: record.revision,
    ...(args.requireSubmittedRevision ? { submittedRevision: record.revision } : {}),
  };
  const updated = await transaction.guideService.updateMany({ where, data: args.data });
  if (updated.count !== 1) {
    throw new GuideServiceReviewError(
      409,
      "SERVICE_CHANGED",
      "The service changed during review. Reload it and try again.",
    );
  }
  if (args.toStatus !== "PUBLISHED") await cancelOpenRequestsForService(transaction, record.id);
  await transaction.guideServiceReviewHistory.create({
    data: {
      serviceId: record.id,
      actorUserId: reviewerUserId,
      serviceRevision: record.revision,
      eventType: args.eventType,
      fromStatus: args.expectedStatus,
      toStatus: args.toStatus,
      privateNote: args.privateNote,
      applicantFeedback: args.applicantFeedback,
    },
  });
}

async function decide(
  reviewerUserId: string,
  serviceId: string,
  action: (transaction: Transaction, record: DecisionRecord) => Promise<void>,
) {
  try {
    await prisma.$transaction(
      async (transaction) => {
        await assertReviewer(transaction, reviewerUserId);
        const record = await loadDecisionRecord(transaction, serviceId, reviewerUserId);
        await action(transaction, record);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new GuideServiceReviewError(
        409,
        "SERVICE_CHANGED",
        "The service changed during review. Reload it and try again.",
      );
    }
    throw error;
  }
}

export async function approveGuideService(
  reviewerUserId: string,
  serviceId: string,
  privateNote: string,
) {
  await decide(reviewerUserId, serviceId, async (transaction, record) => {
    assertStatus(record, "PENDING");
    assertSubmittedRevision(record);
    assertComplete(record);
    const guideVerifiedAt = await assertGuideAndAttractionEligibility(transaction, record);
    const now = new Date();
    await transition(transaction, record, reviewerUserId, {
      expectedStatus: "PENDING",
      toStatus: "PUBLISHED",
      eventType: "APPROVED",
      privateNote,
      applicantFeedback: null,
      requireSubmittedRevision: true,
      data: {
        status: "PUBLISHED",
        publishedAt: now,
        approvedGuideVerifiedAt: guideVerifiedAt,
        reviewedAt: now,
        reviewedByUserId: reviewerUserId,
        privateReviewNote: privateNote,
        applicantFeedback: null,
      },
    });
  });
  return getGuideServiceReviewDetail(reviewerUserId, serviceId);
}

export async function rejectGuideService(
  reviewerUserId: string,
  serviceId: string,
  privateNote: string,
  applicantFeedback: string,
) {
  await decide(reviewerUserId, serviceId, async (transaction, record) => {
    assertStatus(record, "PENDING");
    assertSubmittedRevision(record);
    const now = new Date();
    await transition(transaction, record, reviewerUserId, {
      expectedStatus: "PENDING",
      toStatus: "REJECTED",
      eventType: "REJECTED",
      privateNote,
      applicantFeedback,
      requireSubmittedRevision: true,
      data: {
        status: "REJECTED",
        publishedAt: null,
        approvedGuideVerifiedAt: null,
        reviewedAt: now,
        reviewedByUserId: reviewerUserId,
        privateReviewNote: privateNote,
        applicantFeedback,
      },
    });
  });
  return getGuideServiceReviewDetail(reviewerUserId, serviceId);
}

export async function suspendGuideService(
  reviewerUserId: string,
  serviceId: string,
  privateNote: string,
  applicantFeedback: string | null,
) {
  await decide(reviewerUserId, serviceId, async (transaction, record) => {
    assertStatus(record, "PUBLISHED");
    const now = new Date();
    await transition(transaction, record, reviewerUserId, {
      expectedStatus: "PUBLISHED",
      toStatus: "SUSPENDED",
      eventType: "SUSPENDED",
      privateNote,
      applicantFeedback,
      data: {
        status: "SUSPENDED",
        publishedAt: null,
        approvedGuideVerifiedAt: null,
        reviewedAt: now,
        reviewedByUserId: reviewerUserId,
        privateReviewNote: privateNote,
        applicantFeedback,
      },
    });
  });
  return getGuideServiceReviewDetail(reviewerUserId, serviceId);
}

export async function reopenSuspendedGuideService(
  reviewerUserId: string,
  serviceId: string,
  privateNote: string,
  applicantFeedback: string | null,
) {
  await decide(reviewerUserId, serviceId, async (transaction, record) => {
    assertStatus(record, "SUSPENDED");
    assertComplete(record);
    await assertGuideAndAttractionEligibility(transaction, record);
    const now = new Date();
    await transition(transaction, record, reviewerUserId, {
      expectedStatus: "SUSPENDED",
      toStatus: "PENDING",
      eventType: "REOPENED",
      privateNote,
      applicantFeedback,
      data: {
        status: "PENDING",
        submittedRevision: record.revision,
        submittedAt: now,
        publishedAt: null,
        approvedGuideVerifiedAt: null,
        reviewedAt: now,
        reviewedByUserId: reviewerUserId,
        privateReviewNote: privateNote,
        applicantFeedback,
      },
    });
  });
  return getGuideServiceReviewDetail(reviewerUserId, serviceId);
}
