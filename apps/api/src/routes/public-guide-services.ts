import { Router, type Response } from "express";
import {
  publicGuideServiceIdParamSchema,
  publicGuideServiceListQuerySchema,
} from "../guide/public-service-schemas.ts";
import { getPublicGuideService, listPublicGuideServices } from "../guide/public-service-service.ts";

export const publicGuideServiceRouter = Router();
publicGuideServiceRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "no-store", Pragma: "no-cache" });
  next();
});

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the service search fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function notFound(response: Response) {
  response.status(404).json({
    error: { code: "SERVICE_NOT_FOUND", message: "This service is not available." },
  });
}

publicGuideServiceRouter.get("/", async (request, response) => {
  const parsed = publicGuideServiceListQuerySchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(await listPublicGuideServices(parsed.data));
});

publicGuideServiceRouter.get("/:serviceId", async (request, response) => {
  const parsed = publicGuideServiceIdParamSchema.safeParse(request.params);
  if (!parsed.success) return notFound(response);
  const service = await getPublicGuideService(parsed.data.serviceId);
  if (!service) return notFound(response);
  response.status(200).json({ service });
});
