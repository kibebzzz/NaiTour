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
