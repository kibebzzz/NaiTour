import { Prisma } from "../generated/prisma/client.ts";
import type {
  GuideBusinessContactVisibility,
  TouristGuideRequestCancellationReason,
  TouristGuideRequestStatus,
  UserRole,
} from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import {
  toAcceptedRequestBusinessContact,
  toPublicGuideBusinessContact,
} from "./contact-serializers.ts";
import type {
  GuideBusinessContactPatchInput,
  RequestListInput,
  TouristGuideRequestCreateInput,
} from "./request-schemas.ts";

export class TouristGuideRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type GuideRequestTransaction = Prisma.TransactionClient;
type Transaction = GuideRequestTransaction;

export type EligibleService = {
  id: string;
  guide_user_id: string;
  revision: number;
  title: string;
  service_area: string | null;
  price: string | null;
  currency: string;
  public_eligible: boolean;
  ineligible_reason: "GUIDE_UNAVAILABLE" | "SERVICE_UNAVAILABLE" | "ATTRACTION_UNAVAILABLE" | null;
};

const requestIncludes = {
  tourist: { select: { touristProfile: { select: { displayName: true } } } },
  guide: {
    select: {
      id: true,
      role: true,
      isActive: true,
      guideProfile: {
        select: {
          displayName: true,
          verificationStatus: true,
          verifiedAt: true,
          businessContact: true,
        },
      },
    },
  },
  events: {
    orderBy: { createdAt: "asc" as const },
    select: {
      eventType: true,
      fromStatus: true,
      toStatus: true,
      responseText: true,
      createdAt: true,
      actorUserId: true,
    },
  },
} satisfies Prisma.TouristGuideRequestInclude;

function eligibleServiceSql(serviceId: string) {
  return Prisma.sql`
  SELECT
    service."id"::text AS id,
    service."guide_user_id"::text AS guide_user_id,
    service."revision" AS revision,
    service."title"::text AS title,
    service."service_area"::text AS service_area,
    service."price"::text AS price,
    service."currency"::text AS currency,
    (
      account."role" = 'GUIDE'
      AND account."is_active" = TRUE
      AND profile."verification_status" = 'VERIFIED'
      AND profile."verified_at" IS NOT NULL
      AND service."status" = 'PUBLISHED'
      AND service."published_at" IS NOT NULL
      AND service."submitted_revision" = service."revision"
      AND service."approved_guide_verified_at" = profile."verified_at"
      AND (service."attraction_id" IS NULL OR
        (attraction."status" = 'PUBLISHED' AND category."is_active" = TRUE))
    ) AS public_eligible,
    CASE
      WHEN account."id" IS NULL OR account."role" <> 'GUIDE' OR account."is_active" = FALSE
        OR profile."verification_status" <> 'VERIFIED' OR profile."verified_at" IS NULL
        THEN 'GUIDE_UNAVAILABLE'
      WHEN service."status" <> 'PUBLISHED' OR service."published_at" IS NULL
        OR service."submitted_revision" <> service."revision"
        OR service."approved_guide_verified_at" <> profile."verified_at"
        THEN 'SERVICE_UNAVAILABLE'
      WHEN service."attraction_id" IS NOT NULL AND
        (attraction."status" <> 'PUBLISHED' OR category."is_active" <> TRUE)
        THEN 'ATTRACTION_UNAVAILABLE'
      ELSE NULL
    END AS ineligible_reason
  FROM "guide_services" AS service
  INNER JOIN "guide_profiles" AS profile ON profile."user_id" = service."guide_user_id"
  INNER JOIN "users" AS account ON account."id" = profile."user_id"
  LEFT JOIN "attractions" AS attraction ON attraction."id" = service."attraction_id"
  LEFT JOIN "categories" AS category ON category."id" = attraction."category_id"
  WHERE service."id" = ${serviceId}::uuid
  LIMIT 1
`;
}

export async function loadEligibleService(transaction: GuideRequestTransaction, serviceId: string) {
  const rows = await transaction.$queryRaw<EligibleService[]>(eligibleServiceSql(serviceId));
  return rows[0] ?? null;
}

async function currentRequestUnavailableReason(
  transaction: Transaction,
  record: { serviceId: string; touristUserId: string },
): Promise<TouristGuideRequestCancellationReason | null> {
  const service = await loadEligibleService(transaction, record.serviceId);
  if (!service?.public_eligible) return service?.ineligible_reason ?? "SERVICE_UNAVAILABLE";
  const tourist = await transaction.user.findUnique({
    where: { id: record.touristUserId },
    select: { role: true, isActive: true },
  });
  if (!tourist || tourist.role !== "TOURIST" || !tourist.isActive) return "ACCOUNT_UNAVAILABLE";
  return null;
}

function requestUnavailableError() {
  return new TouristGuideRequestError(
    409,
    "REQUEST_UNAVAILABLE",
    "This request is no longer available because the guide service cannot accept requests.",
  );
}

async function cancelActiveRequest(
  transaction: Transaction,
  requestId: string,
  fromStatus: Extract<TouristGuideRequestStatus, "PENDING" | "ACCEPTED">,
  reason: TouristGuideRequestCancellationReason,
  actorUserId: string | null,
) {
  const now = new Date();
  const updated = await transaction.touristGuideRequest.updateMany({
    where: { id: requestId, status: fromStatus },
    data: { status: "CANCELLED", cancellationReason: reason, cancelledAt: now, updatedAt: now },
  });
  if (updated.count !== 1) return false;
  await transaction.touristGuideRequestEvent.create({
    data: {
      requestId,
      actorUserId,
      eventType: "CANCELLED",
      fromStatus,
      toStatus: "CANCELLED",
      cancellationReason: reason,
    },
  });
  return true;
}

async function cancelMatchingRequests(
  transaction: Transaction,
  where: Prisma.TouristGuideRequestWhereInput,
  reason: TouristGuideRequestCancellationReason,
) {
  const pending = await transaction.touristGuideRequest.findMany({
    where: { ...where, status: "PENDING" },
    select: { id: true },
  });
  const accepted = await transaction.touristGuideRequest.findMany({
    where: { ...where, status: "ACCEPTED" },
    select: { id: true },
  });
  for (const row of pending) {
    await cancelActiveRequest(transaction, row.id, "PENDING", reason, null);
  }
  for (const row of accepted) {
    await cancelActiveRequest(transaction, row.id, "ACCEPTED", reason, null);
  }
}

/** Call inside the transaction that makes the guide ineligible. */
export async function cancelOpenRequestsForGuide(transaction: Transaction, guideUserId: string) {
  await cancelMatchingRequests(
    transaction,
    { guideUserId, status: { in: ["PENDING", "ACCEPTED"] } },
    "GUIDE_UNAVAILABLE",
  );
}

/** Call inside the transaction that withdraws or archives a service. */
export async function cancelOpenRequestsForService(transaction: Transaction, serviceId: string) {
  await cancelMatchingRequests(
    transaction,
    { serviceId, status: { in: ["PENDING", "ACCEPTED"] } },
    "SERVICE_UNAVAILABLE",
  );
}

/** Call inside the transaction that unpublishes an attraction or deactivates its category. */
export async function cancelOpenRequestsForAttraction(
  transaction: Transaction,
  attractionId: string,
) {
  await cancelMatchingRequests(
    transaction,
    { service: { attractionId }, status: { in: ["PENDING", "ACCEPTED"] } },
    "ATTRACTION_UNAVAILABLE",
  );
}

/** Call inside the transaction that deactivates a content category. */
export async function cancelOpenRequestsForCategory(transaction: Transaction, categoryId: string) {
  await cancelMatchingRequests(
    transaction,
    { service: { attraction: { categoryId } }, status: { in: ["PENDING", "ACCEPTED"] } },
    "ATTRACTION_UNAVAILABLE",
  );
}

async function reconcileRequestIfUnavailable(
  transaction: Transaction,
  record: {
    id: string;
    status: TouristGuideRequestStatus;
    serviceId: string;
    touristUserId: string;
  },
) {
  if (record.status !== "PENDING" && record.status !== "ACCEPTED") return false;
  const reason = await currentRequestUnavailableReason(transaction, record);
  if (!reason) return false;
  await cancelActiveRequest(transaction, record.id, record.status, reason, null);
  return true;
}

function acceptedTouristContact(
  record: {
    status: TouristGuideRequestStatus;
    guide: {
      role: UserRole;
      isActive: boolean;
      guideProfile: {
        verificationStatus: string;
        verifiedAt: Date | null;
        businessContact: {
          businessPhone: string | null;
          whatsappPhone: string | null;
          sharingEnabled: boolean;
          visibility: GuideBusinessContactVisibility;
        } | null;
      } | null;
    };
  },
  viewerRole: UserRole,
) {
  if (viewerRole !== "TOURIST" || record.status !== "ACCEPTED") return null;
  const profile = record.guide.guideProfile;
  const contact = profile?.businessContact;
  if (
    record.guide.role !== "GUIDE" ||
    !record.guide.isActive ||
    profile?.verificationStatus !== "VERIFIED" ||
    !profile.verifiedAt ||
    !contact?.sharingEnabled ||
    !(contact.visibility === "AFTER_ACCEPTANCE" || contact.visibility === "PUBLIC")
  )
    return null;
  if (!contact.businessPhone && !contact.whatsappPhone) return null;
  return toAcceptedRequestBusinessContact(contact);
}

function toRequestView(
  record: Prisma.TouristGuideRequestGetPayload<{ include: typeof requestIncludes }>,
  viewerRole: UserRole,
) {
  const guideProfile = record.guide.guideProfile;
  const cancellationMessage =
    record.status === "CANCELLED"
      ? "This request was closed because the guide service is no longer available."
      : null;
  return {
    id: record.id,
    status: record.status,
    message: record.touristMessage,
    preferredDate: record.preferredDate?.toISOString().slice(0, 10) ?? null,
    service: {
      id: record.serviceId,
      title: record.serviceTitleSnapshot,
      revision: record.serviceRevisionSnapshot,
      serviceArea: record.serviceAreaSnapshot,
    },
    guide: {
      id: record.guide.id,
      displayName: guideProfile?.displayName ?? "Guide",
      isVerified:
        record.guide.role === "GUIDE" &&
        record.guide.isActive &&
        guideProfile?.verificationStatus === "VERIFIED" &&
        guideProfile.verifiedAt !== null,
    },
    ...(viewerRole === "GUIDE"
      ? { tourist: { displayName: record.tourist.touristProfile?.displayName ?? "Tourist" } }
      : {}),
    ...(record.acceptedAt ? { acceptedAt: record.acceptedAt.toISOString() } : {}),
    ...(record.declinedAt ? { declinedAt: record.declinedAt.toISOString() } : {}),
    ...(record.cancelledAt ? { cancelledAt: record.cancelledAt.toISOString() } : {}),
    cancellationMessage,
    events: record.events.map((event) => ({
      type: event.eventType,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      response: event.responseText,
      actor:
        event.actorUserId === null
          ? "SYSTEM"
          : event.actorUserId === record.touristUserId
            ? "TOURIST"
            : "GUIDE",
      createdAt: event.createdAt.toISOString(),
    })),
    businessContact: acceptedTouristContact(record, viewerRole),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function mapKnownError(error: unknown): never {
  if (error instanceof TouristGuideRequestError) throw error;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      throw new TouristGuideRequestError(
        409,
        "ACTIVE_REQUEST_EXISTS",
        "You already have an active request for this service.",
      );
    }
    if (error.code === "P2034") {
      throw new TouristGuideRequestError(
        409,
        "REQUEST_CHANGED",
        "The request changed. Reload it and try again.",
      );
    }
  }
  throw error;
}

export async function createTouristGuideRequest(
  touristUserId: string,
  input: TouristGuideRequestCreateInput,
) {
  try {
    const id = await prisma.$transaction(
      async (transaction) => {
        const tourist = await transaction.user.findFirst({
          where: { id: touristUserId, role: "TOURIST", isActive: true },
          select: { id: true },
        });
        if (!tourist)
          throw new TouristGuideRequestError(
            403,
            "TOURIST_ACCOUNT_REQUIRED",
            "An active tourist account is required.",
          );
        const service = await loadEligibleService(transaction, input.serviceId);
        if (!service?.public_eligible)
          throw new TouristGuideRequestError(
            404,
            "SERVICE_NOT_AVAILABLE",
            "This guide service is not available for requests.",
          );
        const created = await transaction.touristGuideRequest.create({
          data: {
            touristUserId,
            guideUserId: service.guide_user_id,
            serviceId: service.id,
            serviceRevisionSnapshot: service.revision,
            serviceTitleSnapshot: service.title,
            serviceAreaSnapshot: service.service_area,
            preferredDate: input.preferredDate
              ? new Date(`${input.preferredDate}T00:00:00.000Z`)
              : null,
            touristMessage: input.message,
          },
          select: { id: true },
        });
        await transaction.touristGuideRequestEvent.create({
          data: {
            requestId: created.id,
            actorUserId: touristUserId,
            eventType: "CREATED",
            toStatus: "PENDING",
          },
        });
        return created.id;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return getTouristRequest(touristUserId, id);
  } catch (error) {
    mapKnownError(error);
  }
}

async function reconcileParticipantPage(
  participantUserId: string,
  participantRole: "TOURIST" | "GUIDE",
  filters: RequestListInput,
) {
  const where: Prisma.TouristGuideRequestWhereInput = {
    [participantRole === "TOURIST" ? "touristUserId" : "guideUserId"]: participantUserId,
    ...(filters.status ? { status: filters.status } : {}),
  };
  const page = await prisma.touristGuideRequest.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (filters.page - 1) * filters.pageSize,
    take: filters.pageSize,
    select: { id: true, serviceId: true, status: true, touristUserId: true },
  });
  await prisma.$transaction(
    async (transaction) => {
      for (const record of page) await reconcileRequestIfUnavailable(transaction, record);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

async function listRequests(
  participantUserId: string,
  participantRole: "TOURIST" | "GUIDE",
  filters: RequestListInput,
) {
  await reconcileParticipantPage(participantUserId, participantRole, filters);
  const where: Prisma.TouristGuideRequestWhereInput = {
    [participantRole === "TOURIST" ? "touristUserId" : "guideUserId"]: participantUserId,
    ...(filters.status ? { status: filters.status } : {}),
  };
  const skip = (filters.page - 1) * filters.pageSize;
  const [records, totalItems] = await Promise.all([
    prisma.touristGuideRequest.findMany({
      where,
      include: requestIncludes,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: filters.pageSize,
    }),
    prisma.touristGuideRequest.count({ where }),
  ]);
  return {
    requests: records.map((record) => toRequestView(record, participantRole)),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.pageSize),
    },
  };
}

export const listTouristRequests = (userId: string, filters: RequestListInput) =>
  listRequests(userId, "TOURIST", filters);
export const listGuideRequests = (userId: string, filters: RequestListInput) =>
  listRequests(userId, "GUIDE", filters);

async function getParticipantRequest(
  participantUserId: string,
  participantRole: "TOURIST" | "GUIDE",
  requestId: string,
) {
  const ownerField = participantRole === "TOURIST" ? "touristUserId" : "guideUserId";
  const record = await prisma.touristGuideRequest.findFirst({
    where: { id: requestId, [ownerField]: participantUserId },
    select: { id: true, serviceId: true, status: true, touristUserId: true },
  });
  if (!record) throw new TouristGuideRequestError(404, "REQUEST_NOT_FOUND", "Request not found.");
  await prisma.$transaction(
    async (transaction) => {
      await reconcileRequestIfUnavailable(transaction, record);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  const fresh = await prisma.touristGuideRequest.findFirst({
    where: { id: requestId, [ownerField]: participantUserId },
    include: requestIncludes,
  });
  if (!fresh) throw new TouristGuideRequestError(404, "REQUEST_NOT_FOUND", "Request not found.");
  return toRequestView(fresh, participantRole);
}

export const getTouristRequest = (userId: string, requestId: string) =>
  getParticipantRequest(userId, "TOURIST", requestId);
export const getGuideRequest = (userId: string, requestId: string) =>
  getParticipantRequest(userId, "GUIDE", requestId);

export async function cancelTouristRequest(touristUserId: string, requestId: string) {
  try {
    await prisma.$transaction(
      async (transaction) => {
        const record = await transaction.touristGuideRequest.findFirst({
          where: { id: requestId, touristUserId },
          select: { id: true, status: true, serviceId: true },
        });
        if (!record)
          throw new TouristGuideRequestError(404, "REQUEST_NOT_FOUND", "Request not found.");
        if (record.status !== "PENDING" && record.status !== "ACCEPTED")
          throw new TouristGuideRequestError(
            409,
            "REQUEST_NOT_CANCELLABLE",
            "This request can no longer be cancelled.",
          );
        await cancelActiveRequest(
          transaction,
          record.id,
          record.status,
          "TOURIST_CANCELLED",
          touristUserId,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return getTouristRequest(touristUserId, requestId);
  } catch (error) {
    mapKnownError(error);
  }
}

async function decideGuideRequest(
  guideUserId: string,
  requestId: string,
  decision: "ACCEPTED" | "DECLINED",
  responseText: string,
) {
  try {
    const eligibilityFailed = await prisma.$transaction(
      async (transaction) => {
        const record = await transaction.touristGuideRequest.findFirst({
          where: { id: requestId, guideUserId },
          select: { id: true, status: true, serviceId: true, touristUserId: true },
        });
        if (!record)
          throw new TouristGuideRequestError(404, "REQUEST_NOT_FOUND", "Request not found.");
        if (record.status !== "PENDING")
          throw new TouristGuideRequestError(
            409,
            "REQUEST_ALREADY_DECIDED",
            "This request is no longer awaiting a response.",
          );
        const unavailableReason = await currentRequestUnavailableReason(transaction, record);
        if (unavailableReason) {
          await cancelActiveRequest(transaction, record.id, "PENDING", unavailableReason, null);
          return true;
        }
        const now = new Date();
        const updated = await transaction.touristGuideRequest.updateMany({
          where: { id: record.id, guideUserId, status: "PENDING" },
          data: {
            status: decision,
            ...(decision === "ACCEPTED" ? { acceptedAt: now } : { declinedAt: now }),
            updatedAt: now,
          },
        });
        if (updated.count !== 1)
          throw new TouristGuideRequestError(
            409,
            "REQUEST_ALREADY_DECIDED",
            "This request is no longer awaiting a response.",
          );
        await transaction.touristGuideRequestEvent.create({
          data: {
            requestId: record.id,
            actorUserId: guideUserId,
            eventType: decision,
            fromStatus: "PENDING",
            toStatus: decision,
            responseText,
          },
        });
        return false;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (eligibilityFailed) throw requestUnavailableError();
    return getGuideRequest(guideUserId, requestId);
  } catch (error) {
    mapKnownError(error);
  }
}

export const acceptGuideRequest = (guideUserId: string, requestId: string, response: string) =>
  decideGuideRequest(guideUserId, requestId, "ACCEPTED", response);
export const declineGuideRequest = (guideUserId: string, requestId: string, response: string) =>
  decideGuideRequest(guideUserId, requestId, "DECLINED", response);

export async function addGuideRequestClarification(
  guideUserId: string,
  requestId: string,
  message: string,
) {
  try {
    const unavailable = await prisma.$transaction(
      async (transaction) => {
        const record = await transaction.touristGuideRequest.findFirst({
          where: { id: requestId, guideUserId },
          select: { id: true, status: true, serviceId: true, touristUserId: true },
        });
        if (!record)
          throw new TouristGuideRequestError(404, "REQUEST_NOT_FOUND", "Request not found.");
        if (record.status !== "ACCEPTED")
          throw new TouristGuideRequestError(
            409,
            "REQUEST_NOT_ACCEPTED",
            "Clarification is available only for accepted requests.",
          );
        const unavailableReason = await currentRequestUnavailableReason(transaction, record);
        if (unavailableReason) {
          await cancelActiveRequest(transaction, record.id, "ACCEPTED", unavailableReason, null);
          return true;
        }
        await transaction.touristGuideRequestEvent.create({
          data: {
            requestId: record.id,
            actorUserId: guideUserId,
            eventType: "CLARIFICATION_ADDED",
            fromStatus: "ACCEPTED",
            toStatus: "ACCEPTED",
            responseText: message,
          },
        });
        return false;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (unavailable) throw requestUnavailableError();
    return getGuideRequest(guideUserId, requestId);
  } catch (error) {
    mapKnownError(error);
  }
}

export async function getGuideBusinessContact(guideUserId: string) {
  const contact = await prisma.guideBusinessContact.findUnique({ where: { guideUserId } });
  return {
    businessPhone: contact?.businessPhone ?? null,
    whatsappPhone: contact?.whatsappPhone ?? null,
    sharingEnabled: contact?.sharingEnabled ?? false,
    visibility: contact?.visibility ?? "AFTER_ACCEPTANCE",
    updatedAt: contact?.updatedAt.toISOString() ?? null,
  };
}

export async function updateGuideBusinessContact(
  guideUserId: string,
  input: GuideBusinessContactPatchInput,
) {
  const current = await prisma.guideBusinessContact.findUnique({ where: { guideUserId } });
  const nextBusinessPhone =
    input.businessPhone === undefined ? (current?.businessPhone ?? null) : input.businessPhone;
  const nextWhatsappPhone =
    input.whatsappPhone === undefined ? (current?.whatsappPhone ?? null) : input.whatsappPhone;
  const nextSharingEnabled = input.sharingEnabled ?? current?.sharingEnabled ?? false;
  if (nextSharingEnabled && !nextBusinessPhone && !nextWhatsappPhone) {
    throw new TouristGuideRequestError(
      400,
      "CONTACT_REQUIRED_FOR_SHARING",
      "Add a business phone or WhatsApp number before enabling contact sharing.",
    );
  }
  const updated = await prisma.guideBusinessContact.upsert({
    where: { guideUserId },
    create: {
      guideUserId,
      businessPhone: nextBusinessPhone,
      whatsappPhone: nextWhatsappPhone,
      sharingEnabled: nextSharingEnabled,
      visibility: input.visibility ?? "AFTER_ACCEPTANCE",
    },
    update: {
      ...(input.businessPhone !== undefined ? { businessPhone: input.businessPhone } : {}),
      ...(input.whatsappPhone !== undefined ? { whatsappPhone: input.whatsappPhone } : {}),
      ...(input.sharingEnabled !== undefined ? { sharingEnabled: input.sharingEnabled } : {}),
      ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
    },
  });
  return {
    businessPhone: updated.businessPhone,
    whatsappPhone: updated.whatsappPhone,
    sharingEnabled: updated.sharingEnabled,
    visibility: updated.visibility,
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export function toPublicBusinessContact(
  contact: {
    businessPhone: string | null;
    whatsappPhone: string | null;
    sharingEnabled: boolean;
    visibility: GuideBusinessContactVisibility;
  } | null,
) {
  return toPublicGuideBusinessContact(contact);
}
