import { Router, type Response } from "express";
import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  cancelOpenRequestsForAttraction,
  cancelOpenRequestsForCategory,
} from "../guide/request-service.ts";
import {
  adminActivityListSchema,
  adminAttractionListSchema,
  activityCreateSchema,
  activityUpdateSchema,
  attractionCreateSchema,
  attractionUpdateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  idParamSchema,
} from "../tourism/schemas.ts";

export const adminTourismRouter = Router();
adminTourismRouter.use(authenticate, authorizeRoles("ADMIN"));

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the submitted fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

async function requireActiveCategory(categoryId: string, response: Response): Promise<boolean> {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { isActive: true },
  });
  if (!category?.isActive) {
    response.status(400).json({
      error: { code: "INVALID_CATEGORY", message: "Select an active category." },
    });
    return false;
  }
  return true;
}

async function requireAttractionExists(
  attractionId: string | null,
  response: Response,
): Promise<boolean> {
  if (attractionId === null) return true;
  const attraction = await prisma.attraction.findUnique({
    where: { id: attractionId },
    select: { id: true },
  });
  if (!attraction) {
    response.status(400).json({
      error: { code: "INVALID_ATTRACTION", message: "Select an existing attraction." },
    });
    return false;
  }
  return true;
}

async function categoryIsActiveWhenPublishing(
  categoryId: string | undefined,
  status: string | undefined,
  response: Response,
): Promise<boolean> {
  if (status !== "PUBLISHED" || !categoryId) return true;
  return requireActiveCategory(categoryId, response);
}

adminTourismRouter.get("/categories", async (_request, response) => {
  const categories = await prisma.category.findMany({ orderBy: { name: "asc" } });
  response.status(200).json({ categories });
});

adminTourismRouter.post("/categories", async (request, response) => {
  const parsed = categoryCreateSchema.safeParse(request.body);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const category = await prisma.category.create({ data: parsed.data });
  response.status(201).json({ category });
});

adminTourismRouter.patch("/categories/:id", async (request, response) => {
  const params = idParamSchema.safeParse(request.params);
  const parsed = categoryUpdateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const category = await prisma.$transaction(
    async (transaction) => {
      const updated = await transaction.category.update({
        where: { id: params.data.id },
        data: parsed.data,
      });
      if (parsed.data.isActive === false) {
        await cancelOpenRequestsForCategory(transaction, params.data.id);
      }
      return updated;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  response.status(200).json({ category });
});

adminTourismRouter.get("/attractions", async (request, response) => {
  const parsed = adminAttractionListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const { page, pageSize, q, category, location, status, minPrice, maxPrice } = parsed.data;
  const where = {
    ...(status ? { status } : {}),
    ...(category ? { category: { slug: category } } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { description: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
    ...(location
      ? {
          AND: [
            {
              OR: [
                { locationName: { contains: location, mode: "insensitive" as const } },
                { address: { contains: location, mode: "insensitive" as const } },
                {
                  visitorAccessInformation: { contains: location, mode: "insensitive" as const },
                },
              ],
            },
          ],
        }
      : {}),
    ...(minPrice !== undefined || maxPrice !== undefined
      ? {
          entryFee: {
            ...(minPrice !== undefined ? { gte: minPrice } : {}),
            ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
          },
        }
      : {}),
  };
  const [items, totalItems] = await Promise.all([
    prisma.attraction.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include: {
        category: { select: { id: true, slug: true, name: true } },
        sources: {
          orderBy: { verifiedAt: "desc" },
          select: {
            id: true,
            sourceUrl: true,
            publisher: true,
            verifiedAt: true,
            supportedFacts: true,
          },
        },
      },
    }),
    prisma.attraction.count({ where }),
  ]);
  response.status(200).json({ items, pagination: { page, pageSize, totalItems } });
});

adminTourismRouter.post("/attractions", async (request, response) => {
  const parsed = attractionCreateSchema.safeParse(request.body);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  if (!(await requireActiveCategory(parsed.data.categoryId, response))) return;
  const { categoryId, ...data } = parsed.data;
  const attraction = await prisma.attraction.create({
    data: {
      ...data,
      category: { connect: { id: categoryId } },
      publishedAt: parsed.data.status === "PUBLISHED" ? new Date() : null,
    },
  });
  response.status(201).json({ attraction });
});

adminTourismRouter.patch("/attractions/:id", async (request, response) => {
  const params = idParamSchema.safeParse(request.params);
  const parsed = attractionUpdateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const current = await prisma.attraction.findUnique({
    where: { id: params.data.id },
    select: { categoryId: true, status: true },
  });
  if (!current) {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Attraction not found." } });
    return;
  }
  const targetCategoryId = parsed.data.categoryId ?? current.categoryId;
  if (
    !(await categoryIsActiveWhenPublishing(
      targetCategoryId,
      parsed.data.status ?? current.status,
      response,
    ))
  ) {
    return;
  }
  const { categoryId, ...data } = parsed.data;
  const attraction = await prisma.$transaction(
    async (transaction) => {
      const updated = await transaction.attraction.update({
        where: { id: params.data.id },
        data: {
          ...data,
          ...(categoryId ? { category: { connect: { id: categoryId } } } : {}),
          ...(parsed.data.status !== undefined
            ? { publishedAt: parsed.data.status === "PUBLISHED" ? new Date() : null }
            : {}),
        },
      });
      if (parsed.data.status !== undefined && parsed.data.status !== "PUBLISHED") {
        await cancelOpenRequestsForAttraction(transaction, params.data.id);
      }
      return updated;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  response.status(200).json({ attraction });
});

adminTourismRouter.get("/activities", async (request, response) => {
  const parsed = adminActivityListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const {
    page,
    pageSize,
    q,
    category,
    location,
    status,
    minPrice,
    maxPrice,
    minDuration,
    maxDuration,
  } = parsed.data;
  const textConditions = [
    ...(q
      ? [
          {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { description: { contains: q, mode: "insensitive" as const } },
            ],
          },
        ]
      : []),
    ...(location
      ? [
          {
            OR: [
              { locationName: { contains: location, mode: "insensitive" as const } },
              { meetingPoint: { contains: location, mode: "insensitive" as const } },
              {
                attraction: {
                  is: {
                    OR: [
                      { locationName: { contains: location, mode: "insensitive" as const } },
                      { address: { contains: location, mode: "insensitive" as const } },
                      {
                        visitorAccessInformation: {
                          contains: location,
                          mode: "insensitive" as const,
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
        ]
      : []),
  ];
  const where = {
    ...(status ? { status } : {}),
    ...(category ? { category: { slug: category } } : {}),
    ...(textConditions.length ? { AND: textConditions } : {}),
    ...(minPrice !== undefined || maxPrice !== undefined
      ? {
          price: {
            ...(minPrice !== undefined ? { gte: minPrice } : {}),
            ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
          },
        }
      : {}),
    ...(minDuration !== undefined || maxDuration !== undefined
      ? {
          durationMinutes: {
            ...(minDuration !== undefined ? { gte: minDuration } : {}),
            ...(maxDuration !== undefined ? { lte: maxDuration } : {}),
          },
        }
      : {}),
  };
  const [items, totalItems] = await Promise.all([
    prisma.activity.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include: {
        category: { select: { id: true, slug: true, name: true } },
        attraction: {
          select: { id: true, slug: true, name: true, locationName: true, address: true },
        },
        sources: {
          orderBy: { verifiedAt: "desc" },
          select: {
            id: true,
            sourceUrl: true,
            publisher: true,
            verifiedAt: true,
            supportedFacts: true,
          },
        },
      },
    }),
    prisma.activity.count({ where }),
  ]);
  response.status(200).json({ items, pagination: { page, pageSize, totalItems } });
});

adminTourismRouter.post("/activities", async (request, response) => {
  const parsed = activityCreateSchema.safeParse(request.body);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  if (!(await requireActiveCategory(parsed.data.categoryId, response))) return;
  if (
    parsed.data.attractionId !== undefined &&
    !(await requireAttractionExists(parsed.data.attractionId, response))
  )
    return;
  const { categoryId, attractionId, ...data } = parsed.data;
  const activity = await prisma.activity.create({
    data: {
      ...data,
      category: { connect: { id: categoryId } },
      ...(attractionId ? { attraction: { connect: { id: attractionId } } } : {}),
      publishedAt: parsed.data.status === "PUBLISHED" ? new Date() : null,
    },
  });
  response.status(201).json({ activity });
});

adminTourismRouter.patch("/activities/:id", async (request, response) => {
  const params = idParamSchema.safeParse(request.params);
  const parsed = activityUpdateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const current = await prisma.activity.findUnique({
    where: { id: params.data.id },
    select: { categoryId: true, status: true },
  });
  if (!current) {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Activity not found." } });
    return;
  }
  const targetCategoryId = parsed.data.categoryId ?? current.categoryId;
  if (
    !(await categoryIsActiveWhenPublishing(
      targetCategoryId,
      parsed.data.status ?? current.status,
      response,
    ))
  ) {
    return;
  }
  if (
    parsed.data.attractionId !== undefined &&
    !(await requireAttractionExists(parsed.data.attractionId, response))
  )
    return;
  const { categoryId, attractionId, ...data } = parsed.data;
  const activity = await prisma.activity.update({
    where: { id: params.data.id },
    data: {
      ...data,
      ...(categoryId ? { category: { connect: { id: categoryId } } } : {}),
      ...(attractionId !== undefined
        ? attractionId
          ? { attraction: { connect: { id: attractionId } } }
          : { attraction: { disconnect: true } }
        : {}),
      ...(parsed.data.status !== undefined
        ? { publishedAt: parsed.data.status === "PUBLISHED" ? new Date() : null }
        : {}),
    },
  });
  response.status(200).json({ activity });
});
