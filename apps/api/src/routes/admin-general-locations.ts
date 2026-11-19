import { Router, type Response } from "express";
import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import { emptyActionSchema } from "../tourism/entrance-schemas.ts";
import {
  generalAttractionLocationCreateSchema,
  generalAttractionLocationUpdateSchema,
  generalLocationAttractionParamSchema,
  generalLocationParamSchema,
} from "../tourism/general-location-schemas.ts";

export const adminGeneralLocationRouter = Router();
adminGeneralLocationRouter.use(authenticate, authorizeRoles("ADMIN"));

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the submitted fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function notFound(response: Response) {
  response.status(404).json({ error: { code: "NOT_FOUND", message: "Location not found." } });
}

function conflict(response: Response) {
  response.status(409).json({
    error: { code: "CONFLICT", message: "A general location already exists for this attraction." },
  });
}

const adminLocationSelect = {
  id: true,
  attractionId: true,
  locationType: true,
  latitude: true,
  longitude: true,
  accuracyMeters: true,
  sourceUrl: true,
  publisher: true,
  sourceCheckedAt: true,
  supportedFacts: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
};

function serializeLocation<
  T extends { latitude: { toNumber(): number }; longitude: { toNumber(): number } },
>(location: T) {
  return {
    ...location,
    latitude: location.latitude.toNumber(),
    longitude: location.longitude.toNumber(),
  };
}

adminGeneralLocationRouter.get(
  "/attractions/:attractionId/general-location",
  async (request, response) => {
    const params = generalLocationAttractionParamSchema.safeParse(request.params);
    if (!params.success) return validationError(response, params.error.issues);
    const attraction = await prisma.attraction.findUnique({
      where: { id: params.data.attractionId },
      select: { id: true },
    });
    if (!attraction) {
      response.status(404).json({ error: { code: "NOT_FOUND", message: "Attraction not found." } });
      return;
    }
    const location = await prisma.attractionGeneralLocation.findUnique({
      where: { attractionId: attraction.id },
      select: adminLocationSelect,
    });
    response.status(200).json({
      generalLocation: location ? serializeLocation(location) : null,
    });
  },
);

adminGeneralLocationRouter.post(
  "/attractions/:attractionId/general-location",
  async (request, response) => {
    const params = generalLocationAttractionParamSchema.safeParse(request.params);
    const parsed = generalAttractionLocationCreateSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!parsed.success) return validationError(response, parsed.error.issues);
    const attraction = await prisma.attraction.findUnique({
      where: { id: params.data.attractionId },
      select: { id: true },
    });
    if (!attraction) {
      response.status(404).json({ error: { code: "NOT_FOUND", message: "Attraction not found." } });
      return;
    }
    if (
      await prisma.attractionGeneralLocation.findUnique({ where: { attractionId: attraction.id } })
    ) {
      return conflict(response);
    }

    try {
      const location = await prisma.attractionGeneralLocation.create({
        data: {
          ...parsed.data,
          sourceCheckedAt: new Date(`${parsed.data.sourceCheckedAt}T00:00:00.000Z`),
          attractionId: attraction.id,
        },
        select: adminLocationSelect,
      });
      response.status(201).json({ generalLocation: serializeLocation(location) });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return conflict(response);
      }
      throw error;
    }
  },
);

adminGeneralLocationRouter.patch("/general-locations/:locationId", async (request, response) => {
  const params = generalLocationParamSchema.safeParse(request.params);
  const parsed = generalAttractionLocationUpdateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const existing = await prisma.attractionGeneralLocation.findUnique({
    where: { id: params.data.locationId },
    select: { id: true },
  });
  if (!existing) return notFound(response);
  const location = await prisma.attractionGeneralLocation.update({
    where: { id: existing.id },
    data: {
      ...parsed.data,
      ...(parsed.data.sourceCheckedAt !== undefined && {
        sourceCheckedAt: new Date(`${parsed.data.sourceCheckedAt}T00:00:00.000Z`),
      }),
    },
    select: adminLocationSelect,
  });
  response.status(200).json({ generalLocation: serializeLocation(location) });
});

async function setLocationActive(
  request: import("express").Request,
  response: Response,
  active: boolean,
) {
  const params = generalLocationParamSchema.safeParse(request.params);
  const parsed = emptyActionSchema.safeParse(request.body ?? {});
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const existing = await prisma.attractionGeneralLocation.findUnique({
    where: { id: params.data.locationId },
    select: { id: true },
  });
  if (!existing) return notFound(response);
  const location = await prisma.attractionGeneralLocation.update({
    where: { id: existing.id },
    data: { isActive: active },
    select: adminLocationSelect,
  });
  response.status(200).json({ generalLocation: serializeLocation(location) });
}

adminGeneralLocationRouter.post("/general-locations/:locationId/deactivate", (request, response) =>
  setLocationActive(request, response, false),
);
adminGeneralLocationRouter.post("/general-locations/:locationId/activate", (request, response) =>
  setLocationActive(request, response, true),
);
