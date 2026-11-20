import { z } from "zod";
import { GuideVerificationStatus } from "../generated/prisma/enums.ts";

const privateNoteSchema = z.string().trim().min(3).max(1000);
const applicantFeedbackSchema = z.string().trim().min(10).max(1000);

export const guideReviewListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(GuideVerificationStatus).optional(),
    q: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const guideReviewGuideParamSchema = z.object({ guideUserId: z.uuid() }).strict();
export const guideReviewDocumentParamSchema = z
  .object({ guideUserId: z.uuid(), documentId: z.uuid() })
  .strict();
export const guideReviewPhotoParamSchema = z
  .object({ guideUserId: z.uuid(), photoId: z.uuid() })
  .strict();
export const guideReviewAssetParamSchema = z.object({ assetId: z.uuid() }).strict();

export const guideEvidenceApproveSchema = z.object({ privateNote: privateNoteSchema }).strict();
export const guideEvidenceRejectSchema = z
  .object({ privateNote: privateNoteSchema, applicantFeedback: applicantFeedbackSchema })
  .strict();
export const guideApplicationApproveSchema = z.object({ privateNote: privateNoteSchema }).strict();
export const guideApplicationRejectSchema = z
  .object({ privateNote: privateNoteSchema, applicantFeedback: applicantFeedbackSchema })
  .strict();
export const guideApplicationSuspendSchema = z
  .object({ privateNote: privateNoteSchema, applicantFeedback: applicantFeedbackSchema })
  .strict();
export const guideApplicationReReviewSchema = z
  .object({ privateNote: privateNoteSchema, applicantFeedback: applicantFeedbackSchema })
  .strict();
