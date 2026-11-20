import { Router, type Response } from "express";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  guideApplicationApproveSchema,
  guideApplicationRejectSchema,
  guideApplicationReReviewSchema,
  guideApplicationSuspendSchema,
  guideEvidenceApproveSchema,
  guideEvidenceRejectSchema,
  guideReviewDocumentParamSchema,
  guideReviewGuideParamSchema,
  guideReviewListQuerySchema,
  guideReviewPhotoParamSchema,
} from "../guide/review-schemas.ts";
import {
  approveGuideApplication,
  getGuideReviewDetail,
  GuideReviewError,
  listGuideApplications,
  rejectGuideApplication,
  reopenSuspendedGuideReview,
  reviewGuideDocument,
  reviewGuidePhoto,
  suspendGuide,
} from "../guide/review-service.ts";

export const adminGuideReviewRouter = Router();
adminGuideReviewRouter.use(authenticate, authorizeRoles("ADMIN"));
adminGuideReviewRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
  next();
});

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the review request.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function reviewError(response: Response, error: unknown): boolean {
  if (!(error instanceof GuideReviewError)) return false;
  response.status(error.status).json({ error: { code: error.code, message: error.message } });
  return true;
}

adminGuideReviewRouter.get("/guide-applications", async (request, response) => {
  const parsed = guideReviewListQuerySchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(await listGuideApplications(parsed.data));
});

adminGuideReviewRouter.get("/guide-applications/:guideUserId", async (request, response) => {
  const parsed = guideReviewGuideParamSchema.safeParse(request.params);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  try {
    response.set("Cache-Control", "private, no-store");
    response.status(200).json(await getGuideReviewDetail(parsed.data.guideUserId));
  } catch (error) {
    if (!reviewError(response, error)) throw error;
  }
});

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/approve",
  async (request, response) => {
    const params = guideReviewGuideParamSchema.safeParse(request.params);
    const body = guideApplicationApproveSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await approveGuideApplication(
          params.data.guideUserId,
          request.auth!.id,
          body.data.privateNote,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/reject",
  async (request, response) => {
    const params = guideReviewGuideParamSchema.safeParse(request.params);
    const body = guideApplicationRejectSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await rejectGuideApplication(
          params.data.guideUserId,
          request.auth!.id,
          body.data.privateNote,
          body.data.applicantFeedback,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/suspend",
  async (request, response) => {
    const params = guideReviewGuideParamSchema.safeParse(request.params);
    const body = guideApplicationSuspendSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await suspendGuide(
          params.data.guideUserId,
          request.auth!.id,
          body.data.privateNote,
          body.data.applicantFeedback,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/re-review",
  async (request, response) => {
    const params = guideReviewGuideParamSchema.safeParse(request.params);
    const body = guideApplicationReReviewSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await reopenSuspendedGuideReview(
          params.data.guideUserId,
          request.auth!.id,
          body.data.privateNote,
          body.data.applicantFeedback,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/documents/:documentId/approve",
  async (request, response) => {
    const params = guideReviewDocumentParamSchema.safeParse(request.params);
    const body = guideEvidenceApproveSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await reviewGuideDocument(
          params.data.guideUserId,
          params.data.documentId,
          request.auth!.id,
          "APPROVED",
          body.data.privateNote,
          null,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/documents/:documentId/reject",
  async (request, response) => {
    const params = guideReviewDocumentParamSchema.safeParse(request.params);
    const body = guideEvidenceRejectSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await reviewGuideDocument(
          params.data.guideUserId,
          params.data.documentId,
          request.auth!.id,
          "REJECTED",
          body.data.privateNote,
          body.data.applicantFeedback,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/photos/:photoId/approve",
  async (request, response) => {
    const params = guideReviewPhotoParamSchema.safeParse(request.params);
    const body = guideEvidenceApproveSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await reviewGuidePhoto(
          params.data.guideUserId,
          params.data.photoId,
          request.auth!.id,
          "APPROVED",
          body.data.privateNote,
          null,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);

adminGuideReviewRouter.post(
  "/guide-applications/:guideUserId/photos/:photoId/reject",
  async (request, response) => {
    const params = guideReviewPhotoParamSchema.safeParse(request.params);
    const body = guideEvidenceRejectSchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      response.status(200).json({
        ...(await reviewGuidePhoto(
          params.data.guideUserId,
          params.data.photoId,
          request.auth!.id,
          "REJECTED",
          body.data.privateNote,
          body.data.applicantFeedback,
        )),
      });
    } catch (error) {
      if (!reviewError(response, error)) throw error;
    }
  },
);
