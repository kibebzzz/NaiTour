import { createHash } from "node:crypto";
import sharp from "sharp";
import {
  MAX_DECODED_IMAGE_DIMENSION,
  PROFILE_PHOTO_MAX_BYTES,
  VERIFICATION_DOCUMENT_MAX_BYTES,
  profilePhotoMetadataSchema,
  verificationDocumentMetadataSchema,
  type VerificationDocumentMetadata,
} from "./private-media.ts";

const MAX_DECODED_IMAGE_PIXELS = 40_000_000;
const NORMALIZED_PHOTO_DIMENSION = 2048;

export class PrivateMediaValidationError extends Error {
  readonly status = 400;
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PrivateMediaValidationError";
    this.code = code;
  }
}

export type ProcessedPrivateMedia = {
  buffer: Buffer;
  mimeType: "image/webp" | "image/png" | "application/pdf";
  byteSize: number;
  sha256: string;
  width?: number;
  height?: number;
};

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function hasImageSignature(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    );
  }
  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    );
  }
  return false;
}

function assertValidImageDimensions(
  width?: number,
  height?: number,
): { width: number; height: number } {
  if (
    !width ||
    !height ||
    width > MAX_DECODED_IMAGE_DIMENSION ||
    height > MAX_DECODED_IMAGE_DIMENSION ||
    width * height > MAX_DECODED_IMAGE_PIXELS
  ) {
    throw new PrivateMediaValidationError(
      "INVALID_IMAGE_DIMENSIONS",
      "The image dimensions exceed the supported limits.",
    );
  }
  return { width, height };
}

async function decodeStillImage(buffer: Buffer, declaredMimeType: string) {
  if (!hasImageSignature(buffer, declaredMimeType)) {
    throw new PrivateMediaValidationError(
      "INVALID_FILE_SIGNATURE",
      "The uploaded file content does not match a supported image type.",
    );
  }

  try {
    const metadata = await sharp(buffer, {
      animated: true,
      failOn: "warning",
      limitInputPixels: MAX_DECODED_IMAGE_PIXELS,
    }).metadata();
    const expectedFormat = declaredMimeType === "image/jpeg" ? "jpeg" : declaredMimeType.slice(6);
    if (metadata.format !== expectedFormat) {
      throw new PrivateMediaValidationError(
        "INVALID_FILE_SIGNATURE",
        "The uploaded file content does not match a supported image type.",
      );
    }
    if ((metadata.pages ?? 1) !== 1) {
      throw new PrivateMediaValidationError(
        "ANIMATED_IMAGE_NOT_ALLOWED",
        "Animated images are not supported.",
      );
    }
    const dimensions = assertValidImageDimensions(metadata.width, metadata.height);
    return { metadata, ...dimensions };
  } catch (error) {
    if (error instanceof PrivateMediaValidationError) throw error;
    throw new PrivateMediaValidationError("INVALID_IMAGE", "The uploaded image could not be read.");
  }
}

export async function processProfilePhoto(
  input: Buffer,
  declaredMimeType: string,
): Promise<ProcessedPrivateMedia> {
  if (input.length < 1 || input.length > PROFILE_PHOTO_MAX_BYTES) {
    throw new PrivateMediaValidationError(
      "FILE_TOO_LARGE",
      "Profile photographs must be no larger than 5 MB.",
    );
  }
  await decodeStillImage(input, declaredMimeType);

  try {
    const { data, info } = await sharp(input, {
      failOn: "warning",
      limitInputPixels: MAX_DECODED_IMAGE_PIXELS,
    })
      .rotate()
      .resize({
        width: NORMALIZED_PHOTO_DIMENSION,
        height: NORMALIZED_PHOTO_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    if (data.length < 1 || data.length > PROFILE_PHOTO_MAX_BYTES) {
      throw new PrivateMediaValidationError(
        "NORMALIZED_FILE_TOO_LARGE",
        "The processed photograph exceeds the supported size limit.",
      );
    }
    const parsed = profilePhotoMetadataSchema.safeParse({
      mimeType: "image/webp",
      byteSize: data.length,
      sha256: sha256(data),
      width: info.width,
      height: info.height,
    });
    if (!parsed.success) {
      throw new PrivateMediaValidationError(
        "INVALID_IMAGE_DIMENSIONS",
        "The processed photograph is outside the supported limits.",
      );
    }
    return {
      buffer: data,
      mimeType: "image/webp",
      byteSize: data.length,
      sha256: parsed.data.sha256 ?? sha256(data),
      width: info.width,
      height: info.height,
    };
  } catch (error) {
    if (error instanceof PrivateMediaValidationError) throw error;
    throw new PrivateMediaValidationError(
      "INVALID_IMAGE",
      "The uploaded image could not be processed.",
    );
  }
}

function hasPdfSignature(buffer: Buffer): boolean {
  if (buffer.length < 16 || buffer.toString("ascii", 0, 5) !== "%PDF-") return false;
  return buffer.subarray(Math.max(0, buffer.length - 2048)).includes(Buffer.from("%%EOF"));
}

export async function processVerificationDocument(
  input: Buffer,
  documentType: VerificationDocumentMetadata["documentType"],
  declaredMimeType: string,
): Promise<ProcessedPrivateMedia> {
  if (input.length < 1 || input.length > VERIFICATION_DOCUMENT_MAX_BYTES) {
    throw new PrivateMediaValidationError(
      "FILE_TOO_LARGE",
      "Verification documents must be no larger than 10 MB.",
    );
  }

  if (declaredMimeType === "application/pdf") {
    if (!hasPdfSignature(input)) {
      throw new PrivateMediaValidationError(
        "INVALID_FILE_SIGNATURE",
        "The uploaded file content does not match a supported document type.",
      );
    }
    const parsed = verificationDocumentMetadataSchema.safeParse({
      documentType,
      mimeType: declaredMimeType,
      byteSize: input.length,
      sha256: sha256(input),
    });
    if (!parsed.success) {
      throw new PrivateMediaValidationError(
        "INVALID_DOCUMENT",
        "The document metadata is invalid.",
      );
    }
    return {
      buffer: input,
      mimeType: "application/pdf",
      byteSize: input.length,
      sha256: parsed.data.sha256 ?? sha256(input),
    };
  }

  if (declaredMimeType !== "image/jpeg" && declaredMimeType !== "image/png") {
    throw new PrivateMediaValidationError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Use a PDF, JPEG, or PNG verification document.",
    );
  }
  await decodeStillImage(input, declaredMimeType);
  try {
    const { data, info } = await sharp(input, {
      failOn: "warning",
      limitInputPixels: MAX_DECODED_IMAGE_PIXELS,
    })
      .rotate()
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toBuffer({ resolveWithObject: true });
    if (data.length < 1 || data.length > VERIFICATION_DOCUMENT_MAX_BYTES) {
      throw new PrivateMediaValidationError(
        "NORMALIZED_FILE_TOO_LARGE",
        "The processed document exceeds the supported size limit.",
      );
    }
    const parsed = verificationDocumentMetadataSchema.safeParse({
      documentType,
      mimeType: "image/png",
      byteSize: data.length,
      sha256: sha256(data),
    });
    if (!parsed.success || info.width < 1 || info.height < 1) {
      throw new PrivateMediaValidationError(
        "INVALID_DOCUMENT",
        "The document metadata is invalid.",
      );
    }
    return {
      buffer: data,
      mimeType: "image/png",
      byteSize: data.length,
      sha256: parsed.data.sha256 ?? sha256(data),
      width: info.width,
      height: info.height,
    };
  } catch (error) {
    if (error instanceof PrivateMediaValidationError) throw error;
    throw new PrivateMediaValidationError(
      "INVALID_IMAGE",
      "The uploaded document image is invalid.",
    );
  }
}
