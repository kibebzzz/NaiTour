import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  GuidePrivateMediaError,
  openAdminGuideProfilePhoto,
  openAdminVerificationDocument,
} from "../guide/private-media-service.ts";
import {
  isPrivateStorageFailure,
  LocalPrivateStorage,
  type PrivateStorage,
} from "../storage/private-storage.ts";
import { writeAdminAuditEvent } from "../admin/audit.ts";
import { prisma } from "../db/prisma.ts";

const uuidSchema = z.uuid();

export function createAdminGuideMediaRouter(storage: PrivateStorage = new LocalPrivateStorage()) {
  const router = Router();
  router.use(authenticate, authorizeRoles("ADMIN"));

  router.get(
    "/guide-verification-documents/:documentId/content",
    async (request, response, next) => {
      const parsedId = uuidSchema.safeParse(request.params.documentId);
      if (!parsedId.success) {
        response.status(404).json({
          error: { code: "DOCUMENT_NOT_FOUND", message: "Verification document not found." },
        });
        return;
      }
      try {
        const { document, stream } = await openAdminVerificationDocument(parsedId.data, storage);
        try {
          await writeAdminAuditEvent(prisma, {
            actorUserId: request.auth!.id,
            action: "PRIVATE_GUIDE_DOCUMENT_ACCESSED",
            targetType: "GUIDE_VERIFICATION_DOCUMENT",
            targetId: document.id,
          });
        } catch (error) {
          stream.destroy();
          next(error);
          return;
        }
        const extension = document.mimeType === "application/pdf" ? "pdf" : "png";
        response.set({
          "Cache-Control": "private, no-store, max-age=0",
          Pragma: "no-cache",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Content-Disposition": `attachment; filename="verification-document.${extension}"`,
          "Content-Type": document.mimeType,
          "Content-Length": String(document.byteSize),
        });
        stream.once("error", () => {
          if (response.headersSent) response.destroy();
          else {
            response.status(404).json({
              error: { code: "DOCUMENT_NOT_FOUND", message: "Verification document not found." },
            });
          }
        });
        stream.pipe(response);
      } catch (error) {
        if (error instanceof GuidePrivateMediaError) {
          response.status(error.status).json({
            error: { code: error.code, message: error.message },
          });
          return;
        }
        if (isPrivateStorageFailure(error)) {
          response.status(503).json({
            error: {
              code: "PRIVATE_STORAGE_UNAVAILABLE",
              message:
                "Private media storage is unavailable. Check the local storage configuration and permissions, then retry.",
            },
          });
          return;
        }
        next(error);
      }
    },
  );

  router.get("/guide-profile-photos/:photoId/content", async (request, response, next) => {
    const parsedId = uuidSchema.safeParse(request.params.photoId);
    if (!parsedId.success) {
      response.status(404).json({
        error: { code: "PHOTO_NOT_FOUND", message: "Profile photograph not found." },
      });
      return;
    }
    try {
      const { photo, stream } = await openAdminGuideProfilePhoto(parsedId.data, storage);
      try {
        await writeAdminAuditEvent(prisma, {
          actorUserId: request.auth!.id,
          action: "PRIVATE_GUIDE_PHOTO_ACCESSED",
          targetType: "GUIDE_PROFILE_PHOTO",
          targetId: photo.id,
        });
      } catch (error) {
        stream.destroy();
        next(error);
        return;
      }
      response.set({
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "Content-Disposition": 'inline; filename="guide-profile-photo.webp"',
        "Content-Type": photo.mimeType,
        "Content-Length": String(photo.byteSize),
      });
      stream.once("error", () => {
        if (response.headersSent) response.destroy();
        else {
          response.status(404).json({
            error: { code: "PHOTO_NOT_FOUND", message: "Profile photograph not found." },
          });
        }
      });
      stream.pipe(response);
    } catch (error) {
      if (error instanceof GuidePrivateMediaError) {
        response.status(error.status).json({
          error: { code: error.code, message: error.message },
        });
        return;
      }
      if (isPrivateStorageFailure(error)) {
        response.status(503).json({
          error: {
            code: "PRIVATE_STORAGE_UNAVAILABLE",
            message:
              "Private media storage is unavailable. Check the local storage configuration and permissions, then retry.",
          },
        });
        return;
      }
      next(error);
    }
  });

  return router;
}

export const adminGuideMediaRouter = createAdminGuideMediaRouter();
