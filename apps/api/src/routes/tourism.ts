import { Router } from "express";
import { prisma } from "../db/prisma.ts";
import {
  publicActivityListSchema,
  publicAttractionListSchema,
  slugParamSchema,
} from "../tourism/schemas.ts";
import { findPublishedContentPage } from "../tourism/search.ts";
import { getOfficialVisitorInformationUrl } from "../tourism/public-source.ts";
import { withEffectiveActivityLocation } from "../tourism/activity-location.ts";

export const tourismRouter = Router();

function sendValidationError(
  response: import("express").Response,
  issues: { path: PropertyKey[]; message: string }[],
) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the submitted fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

tourismRouter.get("/categories", async (_request, response) => {
  const categories = await prisma.category.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, slug: true, name: true, description: true },
  });
  response.status(200).json({ categories });
});

tourismRouter.get("/attractions", async (request, response) => {
  const parsed = publicAttractionListSchema.safeParse(request.query);
  if (!parsed.success) return sendValidationError(response, parsed.error.issues);
  const { items, totalItems } = await findPublishedContentPage("attractions", parsed.data);
  response.status(200).json({
    items,
    pagination: {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / parsed.data.pageSize),
    },
  });
});

tourismRouter.get("/attractions/:slug", async (request, response) => {
  const parsed = slugParamSchema.safeParse(request.params);
  if (!parsed.success) return sendValidationError(response, parsed.error.issues);
  const attraction = await prisma.attraction.findFirst({
    where: {
      slug: parsed.data.slug,
      status: "PUBLISHED",
      category: { isActive: true },
    },
    include: {
      category: { select: { id: true, slug: true, name: true } },
      sources: { orderBy: { verifiedAt: "desc" }, select: { sourceUrl: true } },
    },
  });
  if (!attraction) {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Attraction not found." } });
    return;
  }
  const { sources, ...publicAttraction } = attraction;
  response.status(200).json({
    attraction: {
      ...publicAttraction,
      officialVisitorInformationUrl:
        sources
          .map(({ sourceUrl }) => getOfficialVisitorInformationUrl(sourceUrl))
          .find((sourceUrl) => sourceUrl !== null) ?? null,
    },
  });
});

tourismRouter.get("/activities", async (request, response) => {
  const parsed = publicActivityListSchema.safeParse(request.query);
  if (!parsed.success) return sendValidationError(response, parsed.error.issues);
  const { items, totalItems } = await findPublishedContentPage("activities", parsed.data);
  response.status(200).json({
    items,
    pagination: {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / parsed.data.pageSize),
    },
  });
});

tourismRouter.get("/activities/:slug", async (request, response) => {
  const parsed = slugParamSchema.safeParse(request.params);
  if (!parsed.success) return sendValidationError(response, parsed.error.issues);
  const activity = await prisma.activity.findFirst({
    where: { slug: parsed.data.slug, status: "PUBLISHED", category: { isActive: true } },
    include: {
      category: { select: { id: true, slug: true, name: true } },
      sources: { orderBy: { verifiedAt: "desc" }, select: { sourceUrl: true } },
      attraction: {
        select: {
          id: true,
          slug: true,
          name: true,
          locationName: true,
          address: true,
          visitorAccessInformation: true,
          status: true,
          category: { select: { isActive: true } },
        },
      },
    },
  });
  if (!activity) {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Activity not found." } });
    return;
  }
  const { sources, ...activityWithoutSources } = activity;
  const publicActivity = withEffectiveActivityLocation(activityWithoutSources);
  response.status(200).json({
    activity: {
      ...publicActivity,
      officialVisitorInformationUrl:
        sources
          .map(({ sourceUrl }) => getOfficialVisitorInformationUrl(sourceUrl))
          .find((sourceUrl) => sourceUrl !== null) ?? null,
    },
  });
});
