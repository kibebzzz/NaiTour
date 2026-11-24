import { Prisma, type GuideServiceStatus } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { cancelOpenRequestsForService } from "./request-service.ts";
import {
  guideServiceSubmissionSchema,
  type GuideServiceCreateInput,
  type GuideServiceListQuery,
  type GuideServiceUpdateInput,
} from "./service-schemas.ts";
import {
  guideServiceListSelect,
  guideServiceOwnerSelect,
  toGuideServiceListItem,
  toGuideServiceView,
} from "./service-serializers.ts";

export class GuideServiceError extends Error {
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

type Transaction = Prisma.TransactionClient;

function dbData(input: Partial<GuideServiceCreateInput | GuideServiceUpdateInput>) {
  return {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.serviceArea !== undefined ? { serviceArea: input.serviceArea } : {}),
    ...(input.attractionId !== undefined ? { attractionId: input.attractionId } : {}),
    ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
    ...(input.price !== undefined
      ? { price: input.price === null ? null : new Prisma.Decimal(input.price) }
      : {}),
    ...(input.languages !== undefined ? { languages: input.languages } : {}),
    ...(input.availabilityDescription !== undefined
      ? { availabilityDescription: input.availabilityDescription }
      : {}),
  };
}

async function ensureEligibleAttraction(transaction: Transaction, attractionId: string | null) {
  if (attractionId === null) return;
  const attraction = await transaction.attraction.findFirst({
    where: { id: attractionId, status: "PUBLISHED", category: { isActive: true } },
    select: { id: true },
  });
  if (!attraction) {
    throw new GuideServiceError(
      400,
      "ATTRACTION_UNAVAILABLE",
      "Choose a published attraction in an active category, or remove the attraction association.",
      [{ field: "attractionId", message: "The selected attraction is not currently eligible." }],
    );
  }
}

async function readOwnedService(userId: string, serviceId: string) {
  const service = await prisma.guideService.findFirst({
    where: { id: serviceId, guideUserId: userId },
    select: guideServiceOwnerSelect,
  });
  if (!service) throw new GuideServiceError(404, "SERVICE_NOT_FOUND", "Guide service not found.");
  return toGuideServiceView(service);
}

export async function listOwnedGuideServices(userId: string, filters: GuideServiceListQuery) {
  const where = {
    guideUserId: userId,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.q ? { title: { contains: filters.q, mode: "insensitive" as const } } : {}),
  };
  const skip = (filters.page - 1) * filters.pageSize;
  const [records, totalItems] = await Promise.all([
    prisma.guideService.findMany({
      where,
      select: guideServiceListSelect,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      skip,
      take: filters.pageSize,
    }),
    prisma.guideService.count({ where }),
  ]);
  return {
    services: records.map(toGuideServiceListItem),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.pageSize),
    },
  };
}

export async function getOwnedGuideService(userId: string, serviceId: string) {
  return readOwnedService(userId, serviceId);
}

export async function createGuideService(userId: string, input: GuideServiceCreateInput) {
  const serviceId = await prisma.$transaction(
    async (transaction) => {
      const account = await transaction.user.findUnique({
        where: { id: userId },
        select: { role: true, isActive: true, guideProfile: { select: { userId: true } } },
      });
      if (!account?.isActive || account.role !== "GUIDE" || !account.guideProfile) {
        throw new GuideServiceError(
          403,
          "GUIDE_ACCOUNT_REQUIRED",
          "An active guide account is required.",
        );
      }
      await ensureEligibleAttraction(transaction, input.attractionId);
      const service = await transaction.guideService.create({
        data: { guideUserId: userId, ...dbData(input), title: input.title },
        select: { id: true, status: true, revision: true },
      });
      await transaction.guideServiceReviewHistory.create({
        data: {
          serviceId: service.id,
          actorUserId: userId,
          serviceRevision: service.revision,
          eventType: "CREATED",
          toStatus: service.status,
        },
      });
      return service.id;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  return readOwnedService(userId, serviceId);
}

export async function updateGuideService(
  userId: string,
  serviceId: string,
  input: GuideServiceUpdateInput,
) {
  await prisma.$transaction(
    async (transaction) => {
      const current = await transaction.guideService.findFirst({
        where: { id: serviceId, guideUserId: userId },
        select: {
          id: true,
          guideUserId: true,
          status: true,
          revision: true,
          title: true,
          description: true,
          serviceArea: true,
          attractionId: true,
          durationMinutes: true,
          price: true,
          languages: true,
          availabilityDescription: true,
        },
      });
      if (!current)
        throw new GuideServiceError(404, "SERVICE_NOT_FOUND", "Guide service not found.");
      if (!(
        current.status === "DRAFT" ||
        current.status === "REJECTED" ||
        current.status === "PUBLISHED"
      )) {
        throw new GuideServiceError(
          409,
          current.status === "PENDING" ? "SERVICE_UNDER_REVIEW" : "SERVICE_LOCKED",
          current.status === "PENDING"
            ? "This service is locked while administrator review is pending."
            : "This service cannot be edited in its current state.",
        );
      }

      const nextAttractionId =
        input.attractionId === undefined ? current.attractionId : input.attractionId;
      await ensureEligibleAttraction(transaction, nextAttractionId);
      const data = dbData(input);
      const hasChanges = Object.entries(data).some(([key, value]) => {
        const oldValue = current[key as keyof typeof current];
        if (key === "price") {
          if (oldValue === null || value === null) return oldValue !== value;
          return !(oldValue instanceof Prisma.Decimal && value instanceof Prisma.Decimal
            ? oldValue.equals(value)
            : String(oldValue) === String(value));
        }
        if (Array.isArray(value) && Array.isArray(oldValue)) {
          return (
            value.length !== oldValue.length ||
            value.some((item, index) => item !== oldValue[index])
          );
        }
        return value !== oldValue;
      });
      if (!hasChanges) return;

      const nextStatus: GuideServiceStatus = "DRAFT";
      const nextRevision = current.revision + 1;
      const result = await transaction.guideService.updateMany({
        where: {
          id: serviceId,
          guideUserId: userId,
          revision: current.revision,
          status: current.status,
        },
        data: {
          ...data,
          status: nextStatus,
          revision: { increment: 1 },
          submittedRevision: null,
          submittedAt: null,
          publishedAt: null,
          approvedGuideVerifiedAt: null,
          reviewedAt: null,
          reviewedByUserId: null,
          applicantFeedback: null,
          privateReviewNote: null,
        },
      });
      if (result.count !== 1) {
        throw new GuideServiceError(
          409,
          "SERVICE_CHANGED",
          "This service changed during the request. Reload it and try again.",
        );
      }
      await transaction.guideServiceReviewHistory.create({
        data: {
          serviceId,
          actorUserId: userId,
          serviceRevision: nextRevision,
          eventType: "UPDATED",
          fromStatus: current.status,
          toStatus: nextStatus,
        },
      });
      if (current.status === "PUBLISHED")
        await cancelOpenRequestsForService(transaction, serviceId);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  return readOwnedService(userId, serviceId);
}

export async function submitGuideService(userId: string, serviceId: string) {
  await prisma.$transaction(
    async (transaction) => {
      const current = await transaction.guideService.findFirst({
        where: { id: serviceId, guideUserId: userId },
        select: {
          id: true,
          status: true,
          revision: true,
          title: true,
          description: true,
          serviceArea: true,
          attractionId: true,
          durationMinutes: true,
          price: true,
          languages: true,
          availabilityDescription: true,
        },
      });
      if (!current)
        throw new GuideServiceError(404, "SERVICE_NOT_FOUND", "Guide service not found.");
      if (!(current.status === "DRAFT" || current.status === "REJECTED")) {
        throw new GuideServiceError(
          409,
          current.status === "PENDING" ? "SERVICE_UNDER_REVIEW" : "SERVICE_NOT_SUBMITTABLE",
          current.status === "PENDING"
            ? "This service is already awaiting administrator review."
            : "This service cannot be submitted in its current state.",
        );
      }

      const profile = await transaction.guideProfile.findUnique({
        where: { userId },
        select: {
          verificationStatus: true,
          verifiedAt: true,
          user: { select: { role: true, isActive: true } },
        },
      });
      if (!profile?.user.isActive || profile.user.role !== "GUIDE") {
        throw new GuideServiceError(
          403,
          "GUIDE_ACCOUNT_REQUIRED",
          "An active guide account is required.",
        );
      }
      if (profile.verificationStatus !== "VERIFIED" || !profile.verifiedAt) {
        throw new GuideServiceError(
          409,
          "GUIDE_VERIFICATION_REQUIRED",
          "Current guide verification is required before submitting a service for review.",
        );
      }

      const complete = guideServiceSubmissionSchema.safeParse({
        title: current.title,
        description: current.description,
        serviceArea: current.serviceArea,
        durationMinutes: current.durationMinutes,
        price: current.price?.toFixed(2) ?? null,
        languages: current.languages,
        availabilityDescription: current.availabilityDescription,
      });
      if (!complete.success) {
        throw new GuideServiceError(
          400,
          "SERVICE_INCOMPLETE",
          "Complete the required service information before submitting.",
          complete.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        );
      }

      await ensureEligibleAttraction(transaction, current.attractionId);
      const submittedAt = new Date();
      const result = await transaction.guideService.updateMany({
        where: {
          id: serviceId,
          guideUserId: userId,
          revision: current.revision,
          status: current.status,
        },
        data: {
          status: "PENDING",
          submittedRevision: current.revision,
          submittedAt,
          publishedAt: null,
          approvedGuideVerifiedAt: null,
          reviewedAt: null,
          reviewedByUserId: null,
          applicantFeedback: null,
          privateReviewNote: null,
        },
      });
      if (result.count !== 1) {
        throw new GuideServiceError(
          409,
          "SERVICE_CHANGED",
          "This service changed during submission. Reload it and try again.",
        );
      }
      await transaction.guideServiceReviewHistory.create({
        data: {
          serviceId,
          actorUserId: userId,
          serviceRevision: current.revision,
          eventType: "SUBMITTED",
          fromStatus: current.status,
          toStatus: "PENDING",
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  return readOwnedService(userId, serviceId);
}

export async function archiveGuideService(userId: string, serviceId: string) {
  await prisma.$transaction(
    async (transaction) => {
      const current = await transaction.guideService.findFirst({
        where: { id: serviceId, guideUserId: userId },
        select: { id: true, status: true, revision: true },
      });
      if (!current)
        throw new GuideServiceError(404, "SERVICE_NOT_FOUND", "Guide service not found.");
      if (!(
        current.status === "DRAFT" ||
        current.status === "REJECTED" ||
        current.status === "PUBLISHED"
      )) {
        throw new GuideServiceError(
          409,
          current.status === "PENDING" ? "SERVICE_UNDER_REVIEW" : "SERVICE_LOCKED",
          "This service cannot be archived in its current state.",
        );
      }
      const result = await transaction.guideService.updateMany({
        where: {
          id: serviceId,
          guideUserId: userId,
          revision: current.revision,
          status: current.status,
        },
        data: {
          status: "ARCHIVED",
          publishedAt: null,
          approvedGuideVerifiedAt: null,
          updatedAt: new Date(),
        },
      });
      if (result.count !== 1) {
        throw new GuideServiceError(409, "SERVICE_CHANGED", "Reload this service and try again.");
      }
      await transaction.guideServiceReviewHistory.create({
        data: {
          serviceId,
          actorUserId: userId,
          serviceRevision: current.revision,
          eventType: "ARCHIVED",
          fromStatus: current.status,
          toStatus: "ARCHIVED",
        },
      });
      if (current.status === "PUBLISHED")
        await cancelOpenRequestsForService(transaction, serviceId);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  return readOwnedService(userId, serviceId);
}
