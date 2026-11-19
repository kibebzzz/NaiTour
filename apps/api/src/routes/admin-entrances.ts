import { Router, type Response } from "express";
import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  entranceAttractionParamSchema,
  entranceCollectionQuerySchema,
  entranceCreateSchema,
  emptyActionSchema,
  entranceParamSchema,
  entranceReviewSchema,
  entranceSourceCreateSchema,
  entranceSourceParamSchema,
  entranceSourceUpdateSchema,
  entranceUpdateSchema,
} from "../tourism/entrance-schemas.ts";

export const adminEntranceRouter = Router();
adminEntranceRouter.use(authenticate, authorizeRoles("ADMIN"));

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the submitted fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function notFound(response: Response, record: string) {
  response.status(404).json({ error: { code: "NOT_FOUND", message: `${record} not found.` } });
}

function conflict(response: Response, message: string) {
  response.status(409).json({ error: { code: "CONFLICT", message } });
}

function serializeEntrance<
  T extends { latitude: { toNumber(): number }; longitude: { toNumber(): number } },
>(entrance: T) {
  return {
    ...entrance,
    latitude: entrance.latitude.toNumber(),
    longitude: entrance.longitude.toNumber(),
  };
}

const entranceAdminSelect = {
  id: true,
  attractionId: true,
  identifier: true,
  name: true,
  latitude: true,
  longitude: true,
  visitorAccessNotes: true,
  accuracyMeters: true,
  reviewNotes: true,
  verificationStatus: true,
  verifiedAt: true,
  verifiedByUserId: true,
  reviewedAt: true,
  reviewedByUserId: true,
  archivedAt: true,
  archivedByUserId: true,
  createdAt: true,
  updatedAt: true,
  verifiedBy: { select: { id: true, email: true } },
  reviewedBy: { select: { id: true, email: true } },
  archivedBy: { select: { id: true, email: true } },
  _count: { select: { sources: true } },
};

adminEntranceRouter.get("/attractions/:attractionId/entrances", async (request, response) => {
  const params = entranceAttractionParamSchema.safeParse(request.params);
  const query = entranceCollectionQuerySchema.safeParse(request.query);
  if (!params.success) return validationError(response, params.error.issues);
  if (!query.success) return validationError(response, query.error.issues);
  const attraction = await prisma.attraction.findUnique({
    where: { id: params.data.attractionId },
    select: { id: true },
  });
  if (!attraction) return notFound(response, "Attraction");

  const where = { attractionId: attraction.id };
  const [entrances, totalItems] = await Promise.all([
    prisma.attractionEntrance.findMany({
      where,
      skip: (query.data.page - 1) * query.data.pageSize,
      take: query.data.pageSize,
      orderBy: [{ identifier: "asc" }, { id: "asc" }],
      select: entranceAdminSelect,
    }),
    prisma.attractionEntrance.count({ where }),
  ]);
  response.status(200).json({
    items: entrances.map(serializeEntrance),
    pagination: {
      page: query.data.page,
      pageSize: query.data.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / query.data.pageSize),
    },
  });
});

adminEntranceRouter.get("/entrances/:entranceId/sources", async (request, response) => {
  const params = entranceParamSchema.safeParse(request.params);
  const query = entranceCollectionQuerySchema.safeParse(request.query);
  if (!params.success) return validationError(response, params.error.issues);
  if (!query.success) return validationError(response, query.error.issues);
  const entrance = await prisma.attractionEntrance.findUnique({
    where: { id: params.data.entranceId },
    select: { id: true },
  });
  if (!entrance) return notFound(response, "Entrance");
  const where = { entranceId: entrance.id };
  const [items, totalItems] = await Promise.all([
    prisma.attractionEntranceSource.findMany({
      where,
      skip: (query.data.page - 1) * query.data.pageSize,
      take: query.data.pageSize,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.attractionEntranceSource.count({ where }),
  ]);
  response.status(200).json({
    items,
    pagination: {
      page: query.data.page,
      pageSize: query.data.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / query.data.pageSize),
    },
  });
});

adminEntranceRouter.post("/attractions/:attractionId/entrances", async (request, response) => {
  const params = entranceAttractionParamSchema.safeParse(request.params);
  const parsed = entranceCreateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const attraction = await prisma.attraction.findUnique({
    where: { id: params.data.attractionId },
    select: { id: true },
  });
  if (!attraction) return notFound(response, "Attraction");

  const entranceCount = await prisma.attractionEntrance.count({
    where: { attractionId: attraction.id },
  });
  if (entranceCount >= 100)
    return conflict(response, "An attraction can have at most 100 entrance records.");

  const entrance = await prisma.attractionEntrance.create({
    data: { ...parsed.data, attractionId: attraction.id },
    select: entranceAdminSelect,
  });
  response.status(201).json({ entrance: serializeEntrance(entrance) });
});

adminEntranceRouter.patch("/entrances/:entranceId", async (request, response) => {
  const params = entranceParamSchema.safeParse(request.params);
  const parsed = entranceUpdateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);

  const updateResult = await prisma.$transaction(
    async (transaction) => {
      const current = await transaction.attractionEntrance.findUnique({
        where: { id: params.data.entranceId },
        select: { id: true, verificationStatus: true, updatedAt: true },
      });
      if (!current) return { kind: "missing" as const };
      if (current.verificationStatus === "ARCHIVED") return { kind: "archived" as const };

      const changed = await transaction.attractionEntrance.updateMany({
        where: {
          id: current.id,
          updatedAt: current.updatedAt,
          verificationStatus: { not: "ARCHIVED" },
        },
        data: {
          ...parsed.data,
          verificationStatus: "PENDING",
          verifiedAt: null,
          verifiedByUserId: null,
          reviewedAt: null,
          reviewedByUserId: null,
          reviewNotes: null,
          archivedAt: null,
          archivedByUserId: null,
        },
      });
      if (changed.count !== 1) return { kind: "concurrent-change" as const };

      await transaction.attractionEntranceSource.updateMany({
        where: { entranceId: current.id, status: "APPROVED" },
        data: {
          status: "PENDING",
          reviewedAt: null,
          reviewedByUserId: null,
          reviewNotes: null,
        },
      });
      return { kind: "updated" as const, id: current.id };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  if (updateResult.kind === "missing") return notFound(response, "Entrance");
  if (updateResult.kind === "archived")
    return conflict(response, "Archived entrances cannot be edited.");
  if (updateResult.kind === "concurrent-change")
    return conflict(response, "Entrance changed during editing; reload and try again.");

  const entrance = await prisma.attractionEntrance.findUniqueOrThrow({
    where: { id: updateResult.id },
    select: entranceAdminSelect,
  });
  response.status(200).json({ entrance: serializeEntrance(entrance) });
});

adminEntranceRouter.post("/entrances/:entranceId/sources", async (request, response) => {
  const params = entranceParamSchema.safeParse(request.params);
  const parsed = entranceSourceCreateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);

  const entrance = await prisma.attractionEntrance.findUnique({
    where: { id: params.data.entranceId },
    select: { id: true, verificationStatus: true },
  });
  if (!entrance) return notFound(response, "Entrance");
  if (entrance.verificationStatus === "ARCHIVED")
    return conflict(response, "Archived entrances cannot receive sources.");
  const sourceCount = await prisma.attractionEntranceSource.count({
    where: { entranceId: entrance.id },
  });
  if (sourceCount >= 100)
    return conflict(response, "An entrance can have at most 100 source records.");

  const source = await prisma.attractionEntranceSource.create({
    data: {
      ...parsed.data,
      verifiedAt: new Date(`${parsed.data.verifiedAt}T00:00:00.000Z`),
      entranceId: entrance.id,
    },
  });
  response.status(201).json({ source });
});

adminEntranceRouter.patch("/entrances/:entranceId/sources/:sourceId", async (request, response) => {
  const params = entranceSourceParamSchema.safeParse(request.params);
  const parsed = entranceSourceUpdateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);

  const updated = await prisma.$transaction(
    async (transaction) => {
      const entrance = await transaction.attractionEntrance.findUnique({
        where: { id: params.data.entranceId },
        select: { id: true, verificationStatus: true },
      });
      if (!entrance) return { kind: "missing-entrance" as const };
      if (entrance.verificationStatus === "ARCHIVED") return { kind: "archived" as const };
      const source = await transaction.attractionEntranceSource.findFirst({
        where: { id: params.data.sourceId, entranceId: entrance.id },
        select: { id: true, status: true },
      });
      if (!source) return { kind: "missing-source" as const };
      if (source.status === "ARCHIVED") return { kind: "archived-source" as const };

      const { verifiedAt, ...otherFields } = parsed.data;
      await transaction.attractionEntranceSource.update({
        where: { id: source.id },
        data: {
          ...otherFields,
          ...(verifiedAt ? { verifiedAt: new Date(`${verifiedAt}T00:00:00.000Z`) } : {}),
          status: "PENDING",
          reviewedAt: null,
          reviewedByUserId: null,
          reviewNotes: null,
        },
      });
      await transaction.attractionEntrance.update({
        where: { id: entrance.id },
        data: { verificationStatus: "PENDING", verifiedAt: null, verifiedByUserId: null },
      });
      return { kind: "updated" as const };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  if (updated.kind === "missing-entrance") return notFound(response, "Entrance");
  if (updated.kind === "missing-source") return notFound(response, "Entrance source");
  if (updated.kind === "archived-source")
    return conflict(response, "Archived sources cannot be edited.");
  if (updated.kind === "archived")
    return conflict(response, "Archived entrances cannot have source changes.");

  const source = await prisma.attractionEntranceSource.findUniqueOrThrow({
    where: { id: params.data.sourceId },
  });
  response.status(200).json({ source });
});

adminEntranceRouter.post(
  "/entrances/:entranceId/sources/:sourceId/archive",
  async (request, response) => {
    const params = entranceSourceParamSchema.safeParse(request.params);
    const body = emptyActionSchema.safeParse(request.body ?? {});
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);

    const result = await prisma.$transaction(
      async (transaction) => {
        const entrance = await transaction.attractionEntrance.findUnique({
          where: { id: params.data.entranceId },
          select: { id: true, verificationStatus: true },
        });
        if (!entrance) return { kind: "missing-entrance" as const };
        if (entrance.verificationStatus === "ARCHIVED") return { kind: "archived" as const };
        const source = await transaction.attractionEntranceSource.findFirst({
          where: { id: params.data.sourceId, entranceId: entrance.id },
          select: { id: true, status: true },
        });
        if (!source) return { kind: "missing-source" as const };
        if (source.status === "ARCHIVED") return { kind: "already-archived" as const };

        await transaction.attractionEntranceSource.update({
          where: { id: source.id },
          data: { status: "ARCHIVED" },
        });
        await transaction.attractionEntrance.update({
          where: { id: entrance.id },
          data: { verificationStatus: "PENDING", verifiedAt: null, verifiedByUserId: null },
        });
        return { kind: "source-archived" as const };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (result.kind === "missing-entrance") return notFound(response, "Entrance");
    if (result.kind === "missing-source") return notFound(response, "Entrance source");
    if (result.kind === "archived")
      return conflict(response, "Archived entrances cannot have source changes.");
    if (result.kind === "already-archived")
      return conflict(response, "Entrance source is already archived.");
    response.status(200).json({ status: "archived" });
  },
);

adminEntranceRouter.post("/entrances/:entranceId/verify", async (request, response) => {
  const params = entranceParamSchema.safeParse(request.params);
  const body = emptyActionSchema.safeParse(request.body ?? {});
  if (!params.success) return validationError(response, params.error.issues);
  if (!body.success) return validationError(response, body.error.issues);
  const userId = request.auth?.id;
  if (!userId) {
    response
      .status(401)
      .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
    return;
  }

  const result = await prisma.$transaction(
    async (transaction) => {
      const entrance = await transaction.attractionEntrance.findUnique({
        where: { id: params.data.entranceId },
        select: {
          id: true,
          verificationStatus: true,
          visitorAccessNotes: true,
          updatedAt: true,
          sources: {
            where: { status: "APPROVED" },
            select: { supportedFacts: true },
            take: 100,
          },
        },
      });
      if (!entrance) return { kind: "missing" as const };
      if (entrance.verificationStatus === "ARCHIVED") return { kind: "archived" as const };
      if (entrance.verificationStatus === "VERIFIED") return { kind: "already-verified" as const };

      const supported = new Set(entrance.sources.flatMap((source) => source.supportedFacts));
      if (!supported.has("ENTRANCE_IDENTITY") || !supported.has("COORDINATES")) {
        return { kind: "insufficient-evidence" as const };
      }
      if (entrance.visitorAccessNotes && !supported.has("VISITOR_ACCESS")) {
        return { kind: "unsupported-access-notes" as const };
      }

      const now = new Date();
      const changed = await transaction.attractionEntrance.updateMany({
        where: {
          id: entrance.id,
          updatedAt: entrance.updatedAt,
          verificationStatus: { not: "ARCHIVED" },
        },
        data: {
          verificationStatus: "VERIFIED",
          verifiedAt: now,
          verifiedByUserId: userId,
          reviewedAt: now,
          reviewedByUserId: userId,
        },
      });
      if (changed.count !== 1) return { kind: "concurrent-change" as const };
      return { kind: "verified" as const };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  if (result.kind === "missing") return notFound(response, "Entrance");
  if (result.kind === "archived")
    return conflict(response, "Archived entrances cannot be verified.");
  if (result.kind === "already-verified")
    return conflict(response, "Entrance is already verified.");
  if (result.kind === "insufficient-evidence") {
    response.status(400).json({
      error: {
        code: "INSUFFICIENT_EVIDENCE",
        message: "Approved sources must support both the entrance identity and its coordinates.",
      },
    });
    return;
  }
  if (result.kind === "unsupported-access-notes") {
    response.status(400).json({
      error: {
        code: "UNSUPPORTED_ACCESS_INFORMATION",
        message: "Approved sources must support the visitor access notes.",
      },
    });
    return;
  }
  if (result.kind === "concurrent-change")
    return conflict(response, "Entrance changed during review; reload and try again.");

  const entrance = await prisma.attractionEntrance.findUniqueOrThrow({
    where: { id: params.data.entranceId },
    select: entranceAdminSelect,
  });
  response.status(200).json({ entrance: serializeEntrance(entrance) });
});

adminEntranceRouter.post(
  "/entrances/:entranceId/sources/:sourceId/approve",
  async (request, response) => {
    const params = entranceSourceParamSchema.safeParse(request.params);
    const body = emptyActionSchema.safeParse(request.body ?? {});
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    const userId = request.auth?.id;
    if (!userId) {
      response
        .status(401)
        .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
      return;
    }

    const result = await prisma.$transaction(
      async (transaction) => {
        const entrance = await transaction.attractionEntrance.findUnique({
          where: { id: params.data.entranceId },
          select: { id: true, verificationStatus: true },
        });
        if (!entrance) return { kind: "missing-entrance" as const };
        if (entrance.verificationStatus === "ARCHIVED")
          return { kind: "archived-entrance" as const };
        const source = await transaction.attractionEntranceSource.findFirst({
          where: { id: params.data.sourceId, entranceId: entrance.id },
          select: { id: true, status: true },
        });
        if (!source) return { kind: "missing-source" as const };
        if (source.status !== "PENDING") return { kind: "source-not-pending" as const };
        const now = new Date();
        const approved = await transaction.attractionEntranceSource.update({
          where: { id: source.id },
          data: {
            status: "APPROVED",
            reviewedAt: now,
            reviewedByUserId: userId,
            reviewNotes: null,
          },
        });
        return { kind: "approved" as const, source: approved };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (result.kind === "missing-entrance") return notFound(response, "Entrance");
    if (result.kind === "archived-entrance")
      return conflict(response, "Archived entrances cannot receive source approvals.");
    if (result.kind === "missing-source") return notFound(response, "Entrance source");
    if (result.kind === "source-not-pending")
      return conflict(response, "Only pending sources can be approved.");
    response.status(200).json({ source: result.source });
  },
);

adminEntranceRouter.post(
  "/entrances/:entranceId/sources/:sourceId/reject",
  async (request, response) => {
    const params = entranceSourceParamSchema.safeParse(request.params);
    const parsed = entranceReviewSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!parsed.success) return validationError(response, parsed.error.issues);
    if (!parsed.data.reviewNotes) {
      return validationError(response, [
        { path: ["reviewNotes"], message: "A review reason is required." },
      ]);
    }
    const userId = request.auth?.id;
    if (!userId) {
      response
        .status(401)
        .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
      return;
    }

    const result = await prisma.$transaction(
      async (transaction) => {
        const entrance = await transaction.attractionEntrance.findUnique({
          where: { id: params.data.entranceId },
          select: { id: true, verificationStatus: true },
        });
        if (!entrance) return { kind: "missing-entrance" as const };
        if (entrance.verificationStatus === "ARCHIVED")
          return { kind: "archived-entrance" as const };
        const source = await transaction.attractionEntranceSource.findFirst({
          where: { id: params.data.sourceId, entranceId: entrance.id },
          select: { id: true, status: true },
        });
        if (!source) return { kind: "missing-source" as const };
        if (source.status === "ARCHIVED") return { kind: "archived-source" as const };
        const now = new Date();
        const rejected = await transaction.attractionEntranceSource.update({
          where: { id: source.id },
          data: {
            status: "REJECTED",
            reviewedAt: now,
            reviewedByUserId: userId,
            reviewNotes: parsed.data.reviewNotes,
          },
        });
        if (entrance.verificationStatus === "VERIFIED") {
          await transaction.attractionEntrance.update({
            where: { id: entrance.id },
            data: { verificationStatus: "PENDING", verifiedAt: null, verifiedByUserId: null },
          });
        }
        return { kind: "rejected" as const, source: rejected };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (result.kind === "missing-entrance") return notFound(response, "Entrance");
    if (result.kind === "archived-entrance")
      return conflict(response, "Archived entrances cannot receive source reviews.");
    if (result.kind === "missing-source") return notFound(response, "Entrance source");
    if (result.kind === "archived-source")
      return conflict(response, "Archived sources cannot be reviewed.");
    response.status(200).json({ source: result.source });
  },
);

adminEntranceRouter.post("/entrances/:entranceId/reject", async (request, response) => {
  const params = entranceParamSchema.safeParse(request.params);
  const parsed = entranceReviewSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  if (!parsed.data.reviewNotes) {
    return validationError(response, [
      { path: ["reviewNotes"], message: "A review reason is required." },
    ]);
  }
  const userId = request.auth?.id;
  if (!userId) {
    response
      .status(401)
      .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
    return;
  }

  const current = await prisma.attractionEntrance.findUnique({
    where: { id: params.data.entranceId },
    select: { id: true, verificationStatus: true },
  });
  if (!current) return notFound(response, "Entrance");
  if (current.verificationStatus === "ARCHIVED")
    return conflict(response, "Archived entrances cannot be reviewed.");
  const now = new Date();
  const entrance = await prisma.attractionEntrance.update({
    where: { id: current.id },
    data: {
      verificationStatus: "REJECTED",
      reviewNotes: parsed.data.reviewNotes,
      reviewedAt: now,
      reviewedByUserId: userId,
      verifiedAt: null,
      verifiedByUserId: null,
    },
    select: entranceAdminSelect,
  });
  response.status(200).json({ entrance: serializeEntrance(entrance) });
});

adminEntranceRouter.post("/entrances/:entranceId/unverify", async (request, response) => {
  const params = entranceParamSchema.safeParse(request.params);
  const parsed = entranceReviewSchema.safeParse(request.body ?? {});
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const userId = request.auth?.id;
  if (!userId) {
    response
      .status(401)
      .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
    return;
  }
  const current = await prisma.attractionEntrance.findUnique({
    where: { id: params.data.entranceId },
    select: { id: true, verificationStatus: true },
  });
  if (!current) return notFound(response, "Entrance");
  if (current.verificationStatus !== "VERIFIED")
    return conflict(response, "Only verified entrances can be unverified.");
  const now = new Date();
  const entrance = await prisma.attractionEntrance.update({
    where: { id: current.id },
    data: {
      verificationStatus: "PENDING",
      verifiedAt: null,
      verifiedByUserId: null,
      reviewedAt: now,
      reviewedByUserId: userId,
      ...(parsed.data.reviewNotes !== undefined ? { reviewNotes: parsed.data.reviewNotes } : {}),
    },
    select: entranceAdminSelect,
  });
  response.status(200).json({ entrance: serializeEntrance(entrance) });
});

adminEntranceRouter.post("/entrances/:entranceId/archive", async (request, response) => {
  const params = entranceParamSchema.safeParse(request.params);
  if (!params.success) return validationError(response, params.error.issues);
  const userId = request.auth?.id;
  if (!userId) {
    response
      .status(401)
      .json({ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } });
    return;
  }
  const current = await prisma.attractionEntrance.findUnique({
    where: { id: params.data.entranceId },
    select: { id: true, verificationStatus: true },
  });
  if (!current) return notFound(response, "Entrance");
  if (current.verificationStatus === "ARCHIVED")
    return conflict(response, "Entrance is already archived.");
  const now = new Date();
  const entrance = await prisma.attractionEntrance.update({
    where: { id: current.id },
    data: {
      verificationStatus: "ARCHIVED",
      archivedAt: now,
      archivedByUserId: userId,
      verifiedAt: null,
      verifiedByUserId: null,
    },
    select: entranceAdminSelect,
  });
  response.status(200).json({ entrance: serializeEntrance(entrance) });
});
