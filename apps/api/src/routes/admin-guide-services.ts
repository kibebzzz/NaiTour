import { Router, type Response } from "express";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import { guideServiceIdParamSchema } from "../guide/service-schemas.ts";
import {
  guideServiceApproveSchema,
  guideServiceRejectSchema,
  guideServiceReviewQueueQuerySchema,
  guideServiceReopenSchema,
  guideServiceSuspendSchema,
} from "../guide/service-review-schemas.ts";
import {
  approveGuideService,
  getGuideServiceReviewDetail,
  GuideServiceReviewError,
  listGuideServiceReviewQueue,
  rejectGuideService,
  reopenSuspendedGuideService,
  suspendGuideService,
} from "../guide/service-review-service.ts";

export const adminGuideServiceRouter = Router();
adminGuideServiceRouter.use(authenticate, authorizeRoles("ADMIN"));
adminGuideServiceRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
  next();
});

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the service review request.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function reviewError(response: Response, error: unknown): boolean {
  if (!(error instanceof GuideServiceReviewError)) return false;
  response.status(error.status).json({
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    },
  });
  return true;
}

function parseServiceId(response: Response, params: unknown): string | null {
  const parsed = guideServiceIdParamSchema.safeParse(params);
  if (!parsed.success) {
    validationError(response, parsed.error.issues);
    return null;
  }
  return parsed.data.serviceId;
}

adminGuideServiceRouter.get("/guide-services", async (request, response) => {
  const parsed = guideServiceReviewQueueQuerySchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(await listGuideServiceReviewQueue(request.auth!.id, parsed.data));
});

adminGuideServiceRouter.get("/guide-services/:serviceId", async (request, response) => {
  const serviceId = parseServiceId(response, request.params);
  if (!serviceId) return;
  try {
    response.status(200).json(await getGuideServiceReviewDetail(request.auth!.id, serviceId));
  } catch (error) {
    if (!reviewError(response, error)) throw error;
  }
});

adminGuideServiceRouter.post("/guide-services/:serviceId/approve", async (request, response) => {
  const serviceId = parseServiceId(response, request.params);
  const body = guideServiceApproveSchema.safeParse(request.body);
  if (!serviceId) return;
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response
      .status(200)
      .json(await approveGuideService(request.auth!.id, serviceId, body.data.privateNote));
  } catch (error) {
    if (!reviewError(response, error)) throw error;
  }
});

adminGuideServiceRouter.post("/guide-services/:serviceId/reject", async (request, response) => {
  const serviceId = parseServiceId(response, request.params);
  const body = guideServiceRejectSchema.safeParse(request.body);
  if (!serviceId) return;
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response
      .status(200)
      .json(
        await rejectGuideService(
          request.auth!.id,
          serviceId,
          body.data.privateNote,
          body.data.applicantFeedback,
        ),
      );
  } catch (error) {
    if (!reviewError(response, error)) throw error;
  }
});

adminGuideServiceRouter.post("/guide-services/:serviceId/suspend", async (request, response) => {
  const serviceId = parseServiceId(response, request.params);
  const body = guideServiceSuspendSchema.safeParse(request.body);
  if (!serviceId) return;
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response
      .status(200)
      .json(
        await suspendGuideService(
          request.auth!.id,
          serviceId,
          body.data.privateNote,
          body.data.applicantFeedback ?? null,
        ),
      );
  } catch (error) {
    if (!reviewError(response, error)) throw error;
  }
});

adminGuideServiceRouter.post("/guide-services/:serviceId/reopen", async (request, response) => {
  const serviceId = parseServiceId(response, request.params);
  const body = guideServiceReopenSchema.safeParse(request.body);
  if (!serviceId) return;
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response
      .status(200)
      .json(
        await reopenSuspendedGuideService(
          request.auth!.id,
          serviceId,
          body.data.privateNote,
          body.data.applicantFeedback ?? null,
        ),
      );
  } catch (error) {
    if (!reviewError(response, error)) throw error;
  }
});
