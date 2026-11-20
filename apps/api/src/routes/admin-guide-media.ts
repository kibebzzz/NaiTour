import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  GuidePrivateMediaError,
  openAdminGuideProfilePhoto,
  openAdminVerificationDocument,
} from "../guide/private-media-service.ts";
import { LocalPrivateStorage, type PrivateStorage } from "../storage/private-storage.ts";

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
      next(error);
    }
  });

  return router;
}

export const adminGuideMediaRouter = createAdminGuideMediaRouter();
