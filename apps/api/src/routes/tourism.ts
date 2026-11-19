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
import {
  toPublicEntrance,
  toPublicGeneralAttractionLocation,
} from "../tourism/entrance-serialization.ts";
import { publicEntranceMapQuerySchema } from "../tourism/entrance-schemas.ts";
import { findPublicMapLocationPage } from "../tourism/map-locations.ts";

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

tourismRouter.get("/attractions/map", async (request, response) => {
  const parsed = publicEntranceMapQuerySchema.safeParse(request.query);
  if (!parsed.success) return sendValidationError(response, parsed.error.issues);
  const { category, page, pageSize, south, west, north, east } = parsed.data;
  const { items, totalItems } = await findPublicMapLocationPage({
    category,
    page,
    pageSize,
    south,
    west,
    north,
    east,
  });
  response.status(200).json({
    items: items.map((item) => ({
      location:
        item.location_type === "VERIFIED_ENTRANCE"
          ? {
              locationType: "VERIFIED_ENTRANCE" as const,
              id: item.id,
              identifier: item.identifier ?? "",
              name: item.name,
              latitude: item.latitude,
              longitude: item.longitude,
              visitorAccessNotes: item.visitor_access_notes,
              accuracyMeters: item.accuracy_meters,
              verifiedAt: item.verified_at,
            }
          : {
              locationType: "GENERAL_ATTRACTION_POINT" as const,
              id: item.id,
              name: item.name,
              latitude: item.latitude,
              longitude: item.longitude,
              visitorAccessNotes: null,
              accuracyMeters: item.accuracy_meters,
              source: {
                url: item.source_url,
                publisher: item.publisher,
                checkedAt: item.source_checked_at,
              },
            },
      attraction: {
        id: item.attraction_id,
        slug: item.attraction_slug,
        name: item.attraction_name,
        locationName: item.location_name,
        category: { slug: item.category_slug, name: item.category_name },
      },
    })),
    pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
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
      entrances: {
        where: { verificationStatus: "VERIFIED" },
        orderBy: [{ identifier: "asc" }, { id: "asc" }],
        take: 100,
        select: {
          id: true,
          identifier: true,
          name: true,
          latitude: true,
          longitude: true,
          visitorAccessNotes: true,
          accuracyMeters: true,
          verifiedAt: true,
        },
      },
      generalLocation: {
        select: {
          id: true,
          latitude: true,
          longitude: true,
          accuracyMeters: true,
          sourceUrl: true,
          publisher: true,
          sourceCheckedAt: true,
          isActive: true,
        },
      },
    },
  });
  if (!attraction) {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Attraction not found." } });
    return;
  }
  const { sources, entrances, generalLocation, ...publicAttraction } = attraction;
  const publicEntrances = entrances.map(toPublicEntrance);
  const mapLocations = publicEntrances.length
    ? publicEntrances
    : generalLocation?.isActive
      ? [toPublicGeneralAttractionLocation(generalLocation)]
      : [];
  response.status(200).json({
    attraction: {
      ...publicAttraction,
      entrances: publicEntrances,
      mapLocations,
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
