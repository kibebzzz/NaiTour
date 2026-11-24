import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { cancelOpenRequestsForGuide } from "./request-service.ts";
import {
  guideApplicationSubmissionSchema,
  type GuideApplicationUpdate,
} from "./application-schemas.ts";
import { toPrivateGuideApplicationView } from "./application-serializers.ts";

export class GuideApplicationError extends Error {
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

const applicationSelect = {
  userId: true,
  displayName: true,
  bio: true,
  phone: true,
  languages: true,
  guidingSpecializations: true,
  serviceAreas: true,
  experienceSummary: true,
  verificationStatus: true,
  verificationSubmittedAt: true,
  verifiedAt: true,
  verificationHistory: {
    orderBy: { createdAt: "desc" },
    select: {
      eventType: true,
      fromStatus: true,
      toStatus: true,
      applicantFeedback: true,
      createdAt: true,
    },
  },
} satisfies Prisma.GuideProfileSelect;

type GuideProfileFields = Pick<
  GuideApplicationUpdate,
  | "displayName"
  | "bio"
  | "languages"
  | "guidingSpecializations"
  | "serviceAreas"
  | "experienceSummary"
> & { phone?: string | null };

const profileFieldNames = [
  "displayName",
  "bio",
  "languages",
  "guidingSpecializations",
  "serviceAreas",
  "experienceSummary",
] as const;

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
  }
  return left === right;
}

function hasPublicProfileChanges(
  current: Record<string, unknown>,
  fields: GuideProfileFields,
): boolean {
  return profileFieldNames.some(
    (name) => fields[name] !== undefined && !valuesEqual(current[name], fields[name]),
  );
}

async function readApplication(userId: string) {
  const profile = await prisma.guideProfile.findUnique({
    where: { userId },
    select: applicationSelect,
  });
  if (!profile)
    throw new GuideApplicationError(404, "GUIDE_PROFILE_NOT_FOUND", "Guide profile not found.");
  return toPrivateGuideApplicationView(profile);
}

export async function getGuideApplication(userId: string) {
  return readApplication(userId);
}

export async function saveGuideProfileFields(userId: string, fields: GuideProfileFields) {
  await prisma.$transaction(
    async (transaction) => {
      const current = await transaction.guideProfile.findUnique({
        where: { userId },
        select: {
          verificationStatus: true,
          displayName: true,
          bio: true,
          phone: true,
          languages: true,
          guidingSpecializations: true,
          serviceAreas: true,
          experienceSummary: true,
        },
      });
      if (!current) {
        throw new GuideApplicationError(404, "GUIDE_PROFILE_NOT_FOUND", "Guide profile not found.");
      }

      const publicChanges = hasPublicProfileChanges(current, fields);
      if (current.verificationStatus === "PENDING" && publicChanges) {
        throw new GuideApplicationError(
          409,
          "APPLICATION_UNDER_REVIEW",
          "Public application fields cannot be changed while the application is under review.",
        );
      }
      if (current.verificationStatus === "SUSPENDED" && publicChanges) {
        throw new GuideApplicationError(
          409,
          "APPLICATION_SUSPENDED",
          "Public application fields cannot be changed while verification is suspended.",
        );
      }

      const revokeVerification = current.verificationStatus === "VERIFIED" && publicChanges;
      const update = await transaction.guideProfile.updateMany({
        where: { userId, verificationStatus: current.verificationStatus },
        data: {
          ...fields,
          ...(revokeVerification
            ? {
                verificationStatus: "DRAFT",
                verificationSubmittedAt: null,
                verifiedAt: null,
                verifiedByUserId: null,
              }
            : {}),
        },
      });
      if (update.count !== 1) {
        throw new GuideApplicationError(
          409,
          "APPLICATION_CHANGED",
          "The guide application changed during this request. Reload it and try again.",
        );
      }

      if (revokeVerification) {
        await cancelOpenRequestsForGuide(transaction, userId);
        await transaction.guideVerificationHistory.create({
          data: {
            guideUserId: userId,
            actorUserId: userId,
            eventType: "VERIFIED_PROFILE_EDITED",
            fromStatus: "VERIFIED",
            toStatus: "DRAFT",
          },
        });
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  return readApplication(userId);
}

export async function submitGuideApplication(userId: string) {
  await prisma.$transaction(
    async (transaction) => {
      const current = await transaction.guideProfile.findUnique({
        where: { userId },
        select: {
          displayName: true,
          bio: true,
          languages: true,
          guidingSpecializations: true,
          serviceAreas: true,
          experienceSummary: true,
          verificationStatus: true,
        },
      });
      if (!current) {
        throw new GuideApplicationError(404, "GUIDE_PROFILE_NOT_FOUND", "Guide profile not found.");
      }
      if (current.verificationStatus === "PENDING") {
        throw new GuideApplicationError(
          409,
          "APPLICATION_ALREADY_PENDING",
          "This guide application is already under review.",
        );
      }
      if (current.verificationStatus === "SUSPENDED") {
        throw new GuideApplicationError(
          409,
          "APPLICATION_SUSPENDED",
          "A suspended application cannot be submitted.",
        );
      }
      if (current.verificationStatus === "VERIFIED") {
        throw new GuideApplicationError(
          409,
          "APPLICATION_ALREADY_VERIFIED",
          "Edit and save a public profile field before requesting another review.",
        );
      }

      const complete = guideApplicationSubmissionSchema.safeParse({
        displayName: current.displayName,
        bio: current.bio,
        languages: current.languages,
        guidingSpecializations: current.guidingSpecializations,
        serviceAreas: current.serviceAreas,
        experienceSummary: current.experienceSummary,
      });
      if (!complete.success) {
        throw new GuideApplicationError(
          400,
          "APPLICATION_INCOMPLETE",
          "Complete the required guide profile fields before submitting.",
          complete.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        );
      }

      const identityDocument = await transaction.guideVerificationDocument.findFirst({
        where: {
          guideUserId: userId,
          documentType: "IDENTITY",
          reviewStatus: { in: ["PENDING", "APPROVED"] },
          storageKey: { not: null },
          purgedAt: null,
        },
        select: { id: true },
      });
      if (!identityDocument) {
        throw new GuideApplicationError(
          400,
          "IDENTITY_DOCUMENT_REQUIRED",
          "Upload a pending or approved identity document before submitting your application.",
          [
            {
              field: "identityDocument",
              message: "A pending or approved identity document is required.",
            },
          ],
        );
      }

      const update = await transaction.guideProfile.updateMany({
        where: { userId, verificationStatus: current.verificationStatus },
        data: {
          verificationStatus: "PENDING",
          verificationSubmittedAt: new Date(),
          verifiedAt: null,
          verifiedByUserId: null,
        },
      });
      if (update.count !== 1) {
        throw new GuideApplicationError(
          409,
          "APPLICATION_CHANGED",
          "The guide application changed during this request. Reload it and try again.",
        );
      }

      // A submitted/resubmitted application must keep its identity evidence available until a
      // reviewer reaches a final decision, even if a previous rejection had set a retention date.
      await transaction.guideVerificationDocument.updateMany({
        where: {
          guideUserId: userId,
          documentType: "IDENTITY",
          storageKey: { not: null },
          purgedAt: null,
          retentionHoldReason: null,
        },
        data: {
          retentionDeleteAfter: null,
          retentionHoldReason: "ACTIVE_APPEAL",
          retentionHoldSetAt: new Date(),
        },
      });

      await transaction.guideVerificationHistory.create({
        data: {
          guideUserId: userId,
          actorUserId: userId,
          eventType:
            current.verificationStatus === "REJECTED"
              ? "APPLICATION_RESUBMITTED"
              : "APPLICATION_SUBMITTED",
          fromStatus: current.verificationStatus,
          toStatus: "PENDING",
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  return readApplication(userId);
}
