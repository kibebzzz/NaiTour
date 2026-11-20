import { Router, type Response } from "express";
import {
  publicGuideIdParamSchema,
  publicGuideListQuerySchema,
} from "../guide/public-profile-schemas.ts";
import { getPublicGuide, listPublicGuides } from "../guide/public-profile-service.ts";

export const publicGuideRouter = Router();

function sendValidationError(
  response: Response,
  issues: { path: PropertyKey[]; message: string }[],
) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the guide search fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

publicGuideRouter.get("/", async (request, response) => {
  const parsed = publicGuideListQuerySchema.safeParse(request.query);
  if (!parsed.success) return sendValidationError(response, parsed.error.issues);
  response.set("Cache-Control", "no-store");
  response.status(200).json(await listPublicGuides(parsed.data));
});

publicGuideRouter.get("/:guideUserId", async (request, response) => {
  const parsed = publicGuideIdParamSchema.safeParse(request.params);
  if (!parsed.success) {
    response.status(404).json({ error: { code: "GUIDE_NOT_FOUND", message: "Guide not found." } });
    return;
  }
  const guide = await getPublicGuide(parsed.data.guideUserId);
  response.set("Cache-Control", "no-store");
  if (!guide) {
    response.status(404).json({ error: { code: "GUIDE_NOT_FOUND", message: "Guide not found." } });
    return;
  }
  response.status(200).json({ guide });
});
