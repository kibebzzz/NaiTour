import { Router, type RequestHandler, type Response } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import { guideVerificationDocumentTypes } from "../storage/private-media.ts";
import {
  isPrivateStorageFailure,
  LocalPrivateStorage,
  type PrivateStorage,
} from "../storage/private-storage.ts";
import {
  GuidePrivateMediaError,
  isPrivateMediaValidationError,
  listGuideProfilePhotos,
  listGuideVerificationDocuments,
  openOwnedVerificationDocument,
  openPublicGuideProfilePhoto,
  replaceGuideVerificationDocument,
  uploadGuideProfilePhoto,
  uploadGuideVerificationDocument,
  deleteGuideVerificationDocument,
} from "../guide/private-media-service.ts";

const profilePhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1, fieldNameSize: 64 },
}).single("file");
const verificationDocumentUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
    fields: 1,
    parts: 2,
    fieldNameSize: 64,
    fieldSize: 64,
    headerPairs: 100,
  },
}).single("file");
const verificationDocumentReplacementUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1,
    fieldNameSize: 64,
  },
}).single("file");

const documentTypeSchema = z
  .object({ documentType: z.enum(guideVerificationDocumentTypes) })
  .strict();
const documentPageSchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
const uuidSchema = z.uuid();
const MAX_CONCURRENT_UPLOADS = 3;
let activeUploads = 0;

function errorResponse(response: Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

function handleGuideMediaError(response: Response, error: unknown): boolean {
  if (error instanceof GuidePrivateMediaError || isPrivateMediaValidationError(error)) {
    errorResponse(response, error.status, error.code, error.message);
    return true;
  }
  if (isPrivateStorageFailure(error)) {
    errorResponse(
      response,
      503,
      "PRIVATE_STORAGE_UNAVAILABLE",
      "Private media storage is unavailable. Check the local storage configuration and permissions, then retry.",
    );
    return true;
  }
  return false;
}

function parseMultipart(middleware: RequestHandler): RequestHandler {
  return (request, response, next) => {
    middleware(request, response, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      if (error instanceof multer.MulterError) {
        const tooLarge = error.code === "LIMIT_FILE_SIZE";
        errorResponse(
          response,
          tooLarge ? 413 : 400,
          tooLarge ? "FILE_TOO_LARGE" : "INVALID_MULTIPART_REQUEST",
          tooLarge
            ? "The uploaded file exceeds the supported size limit."
            : "Upload one file using the supported form fields.",
        );
        return;
      }
      next(error);
    });
  };
}

const uploadRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: { code: "UPLOAD_RATE_LIMITED", message: "Too many uploads. Try again later." },
  },
});

const limitConcurrentUploads: RequestHandler = (_request, response, next) => {
  if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
    errorResponse(
      response,
      503,
      "UPLOAD_CAPACITY_REACHED",
      "Uploads are temporarily busy. Try again shortly.",
    );
    return;
  }
  activeUploads += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeUploads = Math.max(0, activeUploads - 1);
  };
  response.once("finish", release);
  response.once("close", release);
  next();
};

function requiredFile(request: Parameters<RequestHandler>[0], response: Response) {
  const file = request.file;
  if (!file || !Buffer.isBuffer(file.buffer)) {
    errorResponse(response, 400, "FILE_REQUIRED", "Upload one file in the file field.");
    return null;
  }
  return file;
}

function setPrivateDownloadHeaders(response: Response, mimeType: string, byteSize: number) {
  const extension = mimeType === "application/pdf" ? "pdf" : "png";
  response.set({
    "Cache-Control": "private, no-store, max-age=0",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Content-Disposition": `attachment; filename="verification-document.${extension}"`,
    "Content-Type": mimeType,
    "Content-Length": String(byteSize),
  });
}

function streamPrivateDocument(
  response: Response,
  result: Awaited<ReturnType<typeof openOwnedVerificationDocument>>,
) {
  setPrivateDownloadHeaders(response, result.document.mimeType, result.document.byteSize);
  result.stream.once("error", () => {
    if (response.headersSent) response.destroy();
    else errorResponse(response, 404, "DOCUMENT_NOT_FOUND", "Verification document not found.");
  });
  result.stream.pipe(response);
}

function streamPublicPhoto(
  response: Response,
  result: Awaited<ReturnType<typeof openPublicGuideProfilePhoto>>,
) {
  response.set({
    // Revalidate every image request so suspension or verification invalidation takes effect at once.
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Content-Disposition": 'inline; filename="guide-profile-photo.webp"',
    "Content-Type": result.photo.mimeType,
    "Content-Length": String(result.photo.byteSize),
  });
  result.stream.once("error", () => {
    if (response.headersSent) response.destroy();
    else errorResponse(response, 404, "PHOTO_NOT_FOUND", "Profile photograph not found.");
  });
  result.stream.pipe(response);
}

export function createGuidePrivateMediaRouter(storage: PrivateStorage = new LocalPrivateStorage()) {
  const router = Router();
  router.use(authenticate, authorizeRoles("GUIDE"));

  router.get("/profile-photo", async (request, response, next) => {
    try {
      response.set("Cache-Control", "private, no-store");
      response.status(200).json(await listGuideProfilePhotos(request.auth!.id));
    } catch (error) {
      if (!handleGuideMediaError(response, error)) next(error);
    }
  });

  router.post(
    "/profile-photo",
    uploadRateLimit,
    limitConcurrentUploads,
    parseMultipart(profilePhotoUpload),
    async (request, response, next) => {
      const file = requiredFile(request, response);
      if (!file) return;
      try {
        const result = await uploadGuideProfilePhoto(
          request.auth!.id,
          file.buffer,
          file.mimetype,
          storage,
        );
        response.set("Cache-Control", "private, no-store");
        response
          .status(201)
          .json({ photo: result.photos.photos.find((photo) => photo.id === result.photoId) });
      } catch (error) {
        if (!handleGuideMediaError(response, error)) next(error);
      }
    },
  );

  router.get("/verification-documents", async (request, response) => {
    const parsedPage = documentPageSchema.safeParse(request.query);
    if (!parsedPage.success) {
      response.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Please check the pagination values.",
          fields: parsedPage.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
      });
      return;
    }
    try {
      response.set("Cache-Control", "private, no-store");
      response
        .status(200)
        .json(
          await listGuideVerificationDocuments(
            request.auth!.id,
            parsedPage.data.page,
            parsedPage.data.pageSize,
          ),
        );
    } catch (error) {
      if (!handleGuideMediaError(response, error)) throw error;
    }
  });

  router.post(
    "/verification-documents",
    uploadRateLimit,
    limitConcurrentUploads,
    parseMultipart(verificationDocumentUpload),
    async (request, response, next) => {
      const parsedBody = documentTypeSchema.safeParse(request.body);
      if (!parsedBody.success) {
        response.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Choose a supported verification document type.",
            fields: parsedBody.error.issues.map((issue) => ({
              field: issue.path.join("."),
              message: issue.message,
            })),
          },
        });
        return;
      }
      const file = requiredFile(request, response);
      if (!file) return;
      try {
        const document = await uploadGuideVerificationDocument(
          request.auth!.id,
          parsedBody.data.documentType,
          file.buffer,
          file.mimetype,
          storage,
        );
        response.set("Cache-Control", "private, no-store");
        response.status(201).json({ document });
      } catch (error) {
        if (!handleGuideMediaError(response, error)) next(error);
      }
    },
  );

  router.put(
    "/verification-documents/:documentId",
    uploadRateLimit,
    limitConcurrentUploads,
    parseMultipart(verificationDocumentReplacementUpload),
    async (request, response, next) => {
      const parsedId = uuidSchema.safeParse(request.params.documentId);
      if (!parsedId.success) {
        errorResponse(response, 404, "DOCUMENT_NOT_FOUND", "Verification document not found.");
        return;
      }
      const file = requiredFile(request, response);
      if (!file) return;
      try {
        const document = await replaceGuideVerificationDocument(
          request.auth!.id,
          parsedId.data,
          file.buffer,
          file.mimetype,
          storage,
        );
        response.set("Cache-Control", "private, no-store");
        response.status(200).json({ document });
      } catch (error) {
        if (!handleGuideMediaError(response, error)) next(error);
      }
    },
  );

  router.delete("/verification-documents/:documentId", async (request, response, next) => {
    const parsedId = uuidSchema.safeParse(request.params.documentId);
    if (!parsedId.success) {
      errorResponse(response, 404, "DOCUMENT_NOT_FOUND", "Verification document not found.");
      return;
    }
    try {
      const result = await deleteGuideVerificationDocument(
        request.auth!.id,
        parsedId.data,
        storage,
      );
      response.set("Cache-Control", "private, no-store");
      response.status(200).json(result);
    } catch (error) {
      if (!handleGuideMediaError(response, error)) next(error);
    }
  });

  router.get("/verification-documents/:documentId/content", async (request, response, next) => {
    const parsedId = uuidSchema.safeParse(request.params.documentId);
    if (!parsedId.success) {
      errorResponse(response, 404, "DOCUMENT_NOT_FOUND", "Verification document not found.");
      return;
    }
    try {
      streamPrivateDocument(
        response,
        await openOwnedVerificationDocument(request.auth!.id, parsedId.data, storage),
      );
    } catch (error) {
      if (!handleGuideMediaError(response, error)) next(error);
    }
  });

  return router;
}

export const guidePrivateMediaRouter = createGuidePrivateMediaRouter();

export function createPublicGuidePhotoRouter(storage: PrivateStorage = new LocalPrivateStorage()) {
  const router = Router();
  // Public read-only access exists only for the profile-selected approved photo of a VERIFIED guide.
  router.get("/:guideUserId/profile-photo", async (request, response, next) => {
    const parsedId = uuidSchema.safeParse(request.params.guideUserId);
    if (!parsedId.success) {
      errorResponse(response, 404, "PHOTO_NOT_FOUND", "Profile photograph not found.");
      return;
    }
    try {
      streamPublicPhoto(response, await openPublicGuideProfilePhoto(parsedId.data, storage));
    } catch (error) {
      if (!handleGuideMediaError(response, error)) next(error);
    }
  });
  return router;
}

export const publicGuidePhotoRouter = createPublicGuidePhotoRouter();
