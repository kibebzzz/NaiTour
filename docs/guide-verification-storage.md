# Guide verification media and private storage

This document covers the Phase 5C.1 schema/storage foundation, Phase 5C.2 upload/private-access API, and Phase 5C.3 administrator review API. A reviewer dashboard, retention worker, and public guide discovery are still future work.

## Public profile versus private evidence

The public guide profile serializer remains explicitly allowlisted. It does not expose phone numbers, account identifiers, application history, reviewer notes, document metadata, storage identifiers, checksums, or document bytes.

Guide profile photographs and identity evidence are different assets. New profile photographs are stored privately and start as `PENDING`. A public read route serves only the photo selected on the guide profile when the guide account is active, the guide is `VERIFIED`, the selected asset is `APPROVED`, and the file has not been purged. This endpoint does not implement public guide discovery. A pending/rejected replacement never changes the current public-photo pointer, so an existing approved image remains selected until a future administrator approval workflow changes it.

Verification documents are private records in one of three categories: `IDENTITY`, `PROFESSIONAL_LICENSE`, or `QUALIFICATION`. Identity evidence is required before a verification decision, but not for registration or saving a draft application. Professional evidence is optional unless an administrator needs it to substantiate a claim. No public endpoint serves verification documents.

The guide owner serializer exposes document ID, type, review state, upload/review timestamps, retention deletion date, and applicant-safe feedback after rejection. It omits storage keys, file hashes, original filenames, private review notes, reviewer identities, and retention-hold details. ADMIN routes stream only current, unpurged documents and photos, are protected by `authenticate` and `authorizeRoles("ADMIN")`, and never create public URLs.

## Administrator review workflow

All routes below require a current authenticated ADMIN session. Actor identities come from the live session; request bodies cannot supply reviewer IDs. Administrators cannot review their own guide application. Application and evidence decisions use serializable transactions with conditional state updates, so duplicate or concurrent decisions fail with a conflict and do not append duplicate history.

| Method | Path                                                                          | Purpose                                                                    |
| ------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| GET    | `/api/v1/admin/guide-applications?page=1&pageSize=20&status=PENDING&q=`       | Bounded application queue and optional status/search filters               |
| GET    | `/api/v1/admin/guide-applications/:guideUserId`                               | Private review detail with bounded evidence metadata and history           |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/approve`                       | Approve a complete PENDING application with `{ privateNote }`              |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/reject`                        | Reject a PENDING application with private note and applicant-safe feedback |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/suspend`                       | Suspend a VERIFIED guide with private note and applicant feedback          |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/re-review`                     | Move a SUSPENDED application back to PENDING under administrator control   |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/documents/:documentId/approve` | Approve one PENDING document                                               |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/documents/:documentId/reject`  | Reject one PENDING document with applicant-safe feedback                   |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/photos/:photoId/approve`       | Approve one PENDING photograph and select it as the public photo           |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/photos/:photoId/reject`        | Reject one PENDING photograph while retaining the previous approved photo  |
| GET    | `/api/v1/admin/guide-verification-documents/:documentId/content`              | Privately stream current unpurged evidence as a generated-name attachment  |
| GET    | `/api/v1/admin/guide-profile-photos/:photoId/content`                         | Privately inspect current unpurged normalized photo bytes                  |

An application can be approved only from PENDING, when the guide account is active, all application fields pass the existing submission schema, and at least one IDENTITY record is APPROVED with available bytes. Applications claiming professional certification, licensing, accreditation, or registration also need approved available license/qualification evidence for the reviewer to substantiate the claim; this is a human-review gate, not automated credential validation. Rejecting an IDENTITY document while its application is PENDING also rejects the application in the same transaction because evidence uploads are locked during review.

Suspension immediately removes VERIFIED-only public guide visibility. An administrator may reopen a suspended application only when an approved unpurged identity document remains; the transition is SUSPENDED to PENDING and places an ACTIVE_APPEAL retention hold on eligible identity bytes. Final approval/rejection clears only this appeal hold and sets a new 90-day deletion target. LEGAL_REQUIREMENT and OTHER holds remain unchanged. No files are deleted automatically by this API. Every application transition appends actor, timestamp, private note, and applicant-safe feedback to verification history.

Applicant feedback is available on the guide owner's own rejected photo/document rows and application history. Private notes, document bytes, storage identifiers, hashes, and reviewer-only metadata remain excluded from owner and public serializers. Evidence list/detail metadata is bounded; administrator detail returns at most ten documents and thirty photos, with truncation flags.

## API operations

| Method | Path                                                             | Access                               |
| ------ | ---------------------------------------------------------------- | ------------------------------------ |
| GET    | `/api/v1/guide/profile-photo`                                    | Authenticated GUIDE owner            |
| POST   | `/api/v1/guide/profile-photo`                                    | Authenticated GUIDE owner            |
| GET    | `/api/v1/guide/verification-documents`                           | Authenticated GUIDE owner, paginated |
| POST   | `/api/v1/guide/verification-documents`                           | Authenticated GUIDE owner            |
| PUT    | `/api/v1/guide/verification-documents/:documentId`               | Authenticated GUIDE owner only       |
| DELETE | `/api/v1/guide/verification-documents/:documentId`               | Authenticated GUIDE owner only       |
| GET    | `/api/v1/guide/verification-documents/:documentId/content`       | Authenticated GUIDE owner only       |
| GET    | `/api/v1/admin/guide-verification-documents/:documentId/content` | Authenticated ADMIN only             |
| GET    | `/api/v1/guides/:guideUserId/profile-photo`                      | Public, selected approved photo only |

Multipart uploads use a `file` field. New document uploads also require a `documentType` field. One file is accepted per request; active verification documents are limited to five per guide. The profile-photo limit is 5 MiB; document limit is 10 MiB. Document listings return at most 50 rows per page. Upload requests are capped at three simultaneous in-process requests and twenty requests per IP per 15-minute window. The limiter is process-local and must use a shared store before multi-instance public deployment.

## Validation and processing

Client MIME types and filenames are untrusted. Profile photos accept JPEG, PNG, or WebP signatures, must decode successfully as a still image, and must fit the 8192-pixel per-dimension and 40-megapixel decoder bounds. Sharp decodes the image, applies orientation, resizes within 2048 by 2048 without enlargement, and re-encodes it to WebP; this strips EXIF and other source metadata. Animated, malformed, forged, SVG, and oversized files are rejected. The stored photo MIME type is normalized to `image/webp`.

Verification documents accept PDF, JPEG, and PNG only. JPEG/PNG images are decoded and re-encoded to PNG, stripping embedded metadata. PDFs are checked for a `%PDF-` header and trailing `%%EOF` marker, size limited, and served as an attachment with a generated filename, `Content-Disposition: attachment`, `nosniff`, a sandbox CSP, and `Cache-Control: no-store`. This is signature validation, not full PDF sanitization or malware scanning; uploaded PDFs remain untrusted and should be reviewed in a current, sandboxed PDF viewer. No OCR or third-party identity service is used.

Only normalized or signature-checked bytes are persisted. The API ignores the client filename, does not accept storage keys from requests, calculates a SHA-256 digest server-side, and stores media under a random 256-bit hexadecimal key. Error responses do not include filesystem paths or low-level decoder/database details.

## Storage configuration and access

`PRIVATE_STORAGE_ROOT` is optional and must be an absolute path outside the repository and public/static directories. Without it, Windows uses `%LOCALAPPDATA%\NaiTour\private-media` (or the current user's `AppData\Local` fallback), macOS uses `~/Library/Application Support/NaiTour/private-media`, and Linux uses `$XDG_DATA_HOME/naitour/private-media` (or `~/.local/share/naitour/private-media`). The directory is created lazily on the first accepted upload, not at API startup. Files use exclusive creation and mode `0600`; POSIX directories use `0700`. Windows development relies on the current user's profile ACL. If a custom Windows root is configured, grant access only to the API service account and authorized backup operators.

The API has no static-file mount for this root. Path resolution accepts only generated hexadecimal keys, checks containment, and opens regular files without following symlinks on platforms that support `O_NOFOLLOW`. Owner and ADMIN download routes retrieve the current record from PostgreSQL before opening the file. Private downloads are never redirected or placed in public URLs. An unavailable storage root fails the upload safely; database failures after writing a file trigger best-effort removal of that new object.

Local filesystem storage is suitable for development and a single-instance academic demonstration. It is not shared across multiple API instances; production horizontal scaling needs a private shared storage adapter and carefully restricted service access. Do not copy the private root into source control, Vite `public`, Express static roots, or ordinary unprotected backups.

## Replacement, account status, and cleanup

- A profile-photo replacement creates a new pending asset and leaves the existing public pointer and guide verification unchanged. Older pending photos are moved to `PURGE_PENDING`, deleted, then marked `PURGED`; if deletion fails, they remain unavailable and marked for cleanup.
- Document replacement creates a new pending row, moves the previous document through `PURGE_PENDING`, deletes its file, then marks it `PURGED`. The new file is never mistaken for previously approved evidence.
- Document upload/replacement/deletion is blocked while the guide application is `PENDING` or `SUSPENDED`. A material document change by a `VERIFIED` guide changes the profile to `DRAFT`, clears the verification decision, and appends a `VERIFIED_PROFILE_EDITED` history event in the same database transaction.
- Deletion marks the record `PURGE_PENDING` before deleting bytes, so failed cleanup does not leave a downloadable object. A failed deletion remains queued in the schema state for future cleanup; this phase has no background worker.
- Documents under an active retention hold cannot be replaced or deleted through guide-owner operations. The intended target remains deletion of identity bytes 90 days after the final review decision, subject to active appeals and legitimate retention holds. No automatic retention enforcement runs yet.

These operations do not change attractions, guide services, bookings, messaging, payments, or tourism publication data.

## Testing

Tests use only synthetic image and PDF byte fixtures. API unit tests exercise signatures, MIME matching, file limits, image re-encoding, and metadata privacy. Database-backed integration tests run only through the guarded `naitour_test` runner and use temporary files outside the repository. They verify owner isolation, TOURIST/anonymous denial, ADMIN document access, pending-photo privacy, replacement behavior, failed-upload cleanup, document locks, and verification invalidation. Do not test with real photographs, identity documents, credentials, or personal information.
