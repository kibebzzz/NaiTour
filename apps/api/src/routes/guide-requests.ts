import { Router, type Request, type Response } from "express";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  acceptGuideRequest,
  addGuideRequestClarification,
  declineGuideRequest,
  getGuideBusinessContact,
  getGuideRequest,
  listGuideRequests,
  TouristGuideRequestError,
  updateGuideBusinessContact,
} from "../guide/request-service.ts";
import {
  guideBusinessContactPatchSchema,
  guideRequestClarificationSchema,
  guideRequestDecisionSchema,
  guideRequestIdSchema,
  guideRequestListSchema,
} from "../guide/request-schemas.ts";

export const guideRequestRouter = Router();
guideRequestRouter.use(authenticate, authorizeRoles("GUIDE"));
guideRequestRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
  next();
});

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the request fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function requestError(response: Response, error: unknown) {
  if (!(error instanceof TouristGuideRequestError)) return false;
  response.status(error.status).json({ error: { code: error.code, message: error.message } });
  return true;
}

guideRequestRouter.get("/requests", async (request, response) => {
  const parsed = guideRequestListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(await listGuideRequests(request.auth!.id, parsed.data));
});

guideRequestRouter.get("/requests/:requestId", async (request, response) => {
  const params = guideRequestIdSchema.safeParse(request.params);
  if (!params.success) {
    response
      .status(404)
      .json({ error: { code: "REQUEST_NOT_FOUND", message: "Request not found." } });
    return;
  }
  try {
    response
      .status(200)
      .json({ request: await getGuideRequest(request.auth!.id, params.data.requestId) });
  } catch (error) {
    if (!requestError(response, error)) throw error;
  }
});

async function guideDecision(
  request: Request,
  response: Response,
  decision: "ACCEPTED" | "DECLINED",
) {
  const params = guideRequestIdSchema.safeParse(request.params);
  const body = guideRequestDecisionSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!body.success) return validationError(response, body.error.issues);
  try {
    const result =
      decision === "ACCEPTED"
        ? await acceptGuideRequest(request.auth!.id, params.data.requestId, body.data.response)
        : await declineGuideRequest(request.auth!.id, params.data.requestId, body.data.response);
    response.status(200).json({ request: result });
  } catch (error) {
    if (!requestError(response, error)) throw error;
  }
}

guideRequestRouter.post("/requests/:requestId/accept", async (request, response) =>
  guideDecision(request, response, "ACCEPTED"),
);
guideRequestRouter.post("/requests/:requestId/decline", async (request, response) =>
  guideDecision(request, response, "DECLINED"),
);

guideRequestRouter.post("/requests/:requestId/clarification", async (request, response) => {
  const params = guideRequestIdSchema.safeParse(request.params);
  const body = guideRequestClarificationSchema.safeParse(request.body);
  if (!params.success) return validationError(response, params.error.issues);
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response.status(200).json({
      request: await addGuideRequestClarification(
        request.auth!.id,
        params.data.requestId,
        body.data.message,
      ),
    });
  } catch (error) {
    if (!requestError(response, error)) throw error;
  }
});

guideRequestRouter.get("/business-contact", async (request, response) => {
  response.status(200).json({ contact: await getGuideBusinessContact(request.auth!.id) });
});

guideRequestRouter.patch("/business-contact", async (request, response) => {
  const parsed = guideBusinessContactPatchSchema.safeParse(request.body);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  try {
    response
      .status(200)
      .json({ contact: await updateGuideBusinessContact(request.auth!.id, parsed.data) });
  } catch (error) {
    if (!requestError(response, error)) throw error;
  }
});
