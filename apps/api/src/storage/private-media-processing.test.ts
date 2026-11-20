import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  PrivateMediaValidationError,
  processProfilePhoto,
  processVerificationDocument,
} from "./private-media-processing.ts";
import { PROFILE_PHOTO_MAX_BYTES, VERIFICATION_DOCUMENT_MAX_BYTES } from "./private-media.ts";

const syntheticPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWOQrMiDIwbiOACZUw/xaFUHugAAAABJRU5ErkJggg==",
  "base64",
);
const syntheticPdf = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "ascii",
);

describe("private guide media processing", () => {
  it("decodes a synthetic PNG, strips source metadata by re-encoding to WebP, and records normalized facts", async () => {
    const processed = await processProfilePhoto(syntheticPng, "image/png");
    const decoded = await sharp(processed.buffer).metadata();
    expect(processed.mimeType).toBe("image/webp");
    expect(processed.byteSize).toBe(processed.buffer.byteLength);
    expect(processed.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(processed.width).toBe(4);
    expect(processed.height).toBe(4);
    expect(decoded.format).toBe("webp");
    expect(decoded.exif).toBeUndefined();
  });

  it("rejects mismatched signatures, SVG, malformed raster data, and oversize uploads", async () => {
    await expect(processProfilePhoto(syntheticPng, "image/jpeg")).rejects.toMatchObject({
      code: "INVALID_FILE_SIGNATURE",
    });
    await expect(
      processProfilePhoto(Buffer.from("<svg><script>alert(1)</script></svg>"), "image/svg+xml"),
    ).rejects.toMatchObject({ code: "INVALID_FILE_SIGNATURE" });
    await expect(
      processProfilePhoto(Buffer.from([0xff, 0xd8, 0xff, 0x00]), "image/jpeg"),
    ).rejects.toBeInstanceOf(PrivateMediaValidationError);
    await expect(
      processProfilePhoto(Buffer.alloc(PROFILE_PHOTO_MAX_BYTES + 1, 1), "image/png"),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });

  it("accepts a synthetic PDF signature and rejects unsupported or forged document types", async () => {
    const pdf = await processVerificationDocument(syntheticPdf, "IDENTITY", "application/pdf");
    expect(pdf.mimeType).toBe("application/pdf");
    expect(pdf.buffer).toEqual(syntheticPdf);
    await expect(
      processVerificationDocument(syntheticPng, "IDENTITY", "application/pdf"),
    ).rejects.toMatchObject({ code: "INVALID_FILE_SIGNATURE" });
    await expect(
      processVerificationDocument(syntheticPng, "IDENTITY", "image/webp"),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_MEDIA_TYPE" });
    await expect(
      processVerificationDocument(
        Buffer.alloc(VERIFICATION_DOCUMENT_MAX_BYTES + 1),
        "IDENTITY",
        "application/pdf",
      ),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });

  it("decodes and re-encodes document images to PNG with no original filename metadata", async () => {
    const processed = await processVerificationDocument(syntheticPng, "QUALIFICATION", "image/png");
    const decoded = await sharp(processed.buffer).metadata();
    expect(processed.mimeType).toBe("image/png");
    expect(decoded.format).toBe("png");
    expect(decoded.exif).toBeUndefined();
    expect(processed.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
});
