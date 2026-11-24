import { Router, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  cancelTouristRequest,
  createTouristGuideRequest,
  getTouristRequest,
  listTouristRequests,
  TouristGuideRequestError,
} from "../guide/request-service.ts";
import {
  guideRequestIdSchema,
  touristGuideRequestCreateSchema,
  touristGuideRequestListSchema,
} from "../guide/request-schemas.ts";

export const touristRequestRouter = Router();
touristRequestRouter.use(authenticate, authorizeRoles("TOURIST"));
touristRequestRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
  next();
});

const touristAccountLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (request) => `account:${request.auth?.id ?? ipKeyGenerator(request.ip ?? "")}`,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } },
});
const touristIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 40,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } },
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

touristRequestRouter.post(
  "/requests",
  touristAccountLimiter,
  touristIpLimiter,
  async (request, response) => {
    const parsed = touristGuideRequestCreateSchema.safeParse(request.body);
    if (!parsed.success) return validationError(response, parsed.error.issues);
    try {
      response
        .status(201)
        .json({ request: await createTouristGuideRequest(request.auth!.id, parsed.data) });
    } catch (error) {
      if (!requestError(response, error)) throw error;
    }
  },
);

touristRequestRouter.get("/requests", async (request, response) => {
  const parsed = touristGuideRequestListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(await listTouristRequests(request.auth!.id, parsed.data));
});

touristRequestRouter.get("/requests/:requestId", async (request, response) => {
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
      .json({ request: await getTouristRequest(request.auth!.id, params.data.requestId) });
  } catch (error) {
    if (!requestError(response, error)) throw error;
  }
});

touristRequestRouter.post("/requests/:requestId/cancel", async (request, response) => {
  const params = guideRequestIdSchema.safeParse(request.params);
  if (!params.success) {
    response
      .status(404)
      .json({ error: { code: "REQUEST_NOT_FOUND", message: "Request not found." } });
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
      { path: [], message: "Cancellation fields are managed by the server." },
    ]);
  }
  try {
    response
      .status(200)
      .json({ request: await cancelTouristRequest(request.auth!.id, params.data.requestId) });
  } catch (error) {
    if (!requestError(response, error)) throw error;
  }
});
