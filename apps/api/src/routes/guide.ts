import { Router, type Response } from "express";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  GuideApplicationError,
  getGuideApplication,
  saveGuideProfileFields,
  submitGuideApplication,
} from "../guide/application-service.ts";
import { guideApplicationUpdateSchema } from "../guide/application-schemas.ts";
import {
  archiveGuideService,
  createGuideService,
  getOwnedGuideService,
  GuideServiceError,
  listOwnedGuideServices,
  submitGuideService,
  updateGuideService,
} from "../guide/service-service.ts";
import {
  guideServiceCreateSchema,
  guideServiceIdParamSchema,
  guideServiceListQuerySchema,
  guideServiceUpdateSchema,
} from "../guide/service-schemas.ts";

export const guideRouter = Router();
guideRouter.use(authenticate, authorizeRoles("GUIDE"));

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the submitted fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function applicationError(response: Response, error: unknown): boolean {
  if (!(error instanceof GuideApplicationError)) return false;
  response.status(error.status).json({
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    },
  });
  return true;
}

function serviceError(response: Response, error: unknown): boolean {
  if (!(error instanceof GuideServiceError)) return false;
  response.status(error.status).json({
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    },
  });
  return true;
}

guideRouter.get("/application", async (request, response) => {
  try {
    response.status(200).json({ application: await getGuideApplication(request.auth!.id) });
  } catch (error) {
    if (!applicationError(response, error)) throw error;
  }
});

guideRouter.patch("/application", async (request, response) => {
  const parsed = guideApplicationUpdateSchema.safeParse(request.body);
  if (!parsed.success) return validationError(response, parsed.error.issues);

  try {
    const application = await saveGuideProfileFields(request.auth!.id, parsed.data);
    response.status(200).json({ application });
  } catch (error) {
    if (!applicationError(response, error)) throw error;
  }
});

guideRouter.post("/application/submit", async (request, response) => {
  const body = request.body;
  if (
    body !== undefined &&
    (typeof body !== "object" ||
      body === null ||
      Array.isArray(body) ||
      Object.keys(body).length > 0)
  ) {
    return validationError(response, [
      {
        path: [],
        message: "Submission status is managed by the server; no request fields are accepted.",
      },
    ]);
  }

  try {
    const application = await submitGuideApplication(request.auth!.id);
    response.status(200).json({ application });
  } catch (error) {
    if (!applicationError(response, error)) throw error;
  }
});

guideRouter.get("/services", async (request, response) => {
  const parsed = guideServiceListQuerySchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  try {
    response.status(200).json(await listOwnedGuideServices(request.auth!.id, parsed.data));
  } catch (error) {
    if (!serviceError(response, error)) throw error;
  }
});

guideRouter.post("/services", async (request, response) => {
  const parsed = guideServiceCreateSchema.safeParse(request.body);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  try {
    const service = await createGuideService(request.auth!.id, parsed.data);
    response.status(201).json({ service });
  } catch (error) {
    if (!serviceError(response, error)) throw error;
  }
});

guideRouter.get("/services/:serviceId", async (request, response) => {
  const params = guideServiceIdParamSchema.safeParse(request.params);
  if (!params.success) {
    response
      .status(404)
      .json({ error: { code: "SERVICE_NOT_FOUND", message: "Guide service not found." } });
    return;
  }
  try {
    response
      .status(200)
      .json({ service: await getOwnedGuideService(request.auth!.id, params.data.serviceId) });
  } catch (error) {
    if (!serviceError(response, error)) throw error;
  }
});

guideRouter.patch("/services/:serviceId", async (request, response) => {
  const params = guideServiceIdParamSchema.safeParse(request.params);
  const parsed = guideServiceUpdateSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  try {
    response.status(200).json({
      service: await updateGuideService(request.auth!.id, params.data.serviceId, parsed.data),
    });
  } catch (error) {
    if (!serviceError(response, error)) throw error;
  }
});

guideRouter.post("/services/:serviceId/submit", async (request, response) => {
  const params = guideServiceIdParamSchema.safeParse(request.params);
  if (!params.success) {
    response
      .status(404)
      .json({ error: { code: "SERVICE_NOT_FOUND", message: "Guide service not found." } });
    return;
  }
  const body = request.body;
  if (
    body !== undefined &&
    (typeof body !== "object" ||
      body === null ||
      Array.isArray(body) ||
      Object.keys(body).length > 0)
  ) {
    return validationError(response, [
      { path: [], message: "Submission and moderation state are managed by the server." },
    ]);
  }
  try {
    response
      .status(200)
      .json({ service: await submitGuideService(request.auth!.id, params.data.serviceId) });
  } catch (error) {
    if (!serviceError(response, error)) throw error;
  }
});

guideRouter.post("/services/:serviceId/archive", async (request, response) => {
  const params = guideServiceIdParamSchema.safeParse(request.params);
  if (!params.success) {
    response
      .status(404)
      .json({ error: { code: "SERVICE_NOT_FOUND", message: "Guide service not found." } });
    return;
  }
  const body = request.body;
  if (
    body !== undefined &&
    (typeof body !== "object" ||
      body === null ||
      Array.isArray(body) ||
      Object.keys(body).length > 0)
  ) {
    return validationError(response, [
      { path: [], message: "Service archive state is managed by the server." },
    ]);
  }
  try {
    response
      .status(200)
      .json({ service: await archiveGuideService(request.auth!.id, params.data.serviceId) });
  } catch (error) {
    if (!serviceError(response, error)) throw error;
  }
});
