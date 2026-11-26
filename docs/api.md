# NaiTour API conventions

The API is an independently runnable Express service. It provides health checks, Phase 2
authentication and profile routes, and Phase 3 public tourism discovery and administrator content
management under `/api/v1`.

## Contract conventions

- Exchange JSON over HTTPS outside local development.
- Validate request bodies, path parameters, and query parameters at the API boundary.
- Return consistent error responses without stack traces or secret/configuration details.
- Authenticate protected routes and perform role, ownership, and participant authorization for
  every operation.
- Use pagination for collections and UTC ISO 8601 timestamps for instants. Interpret schedules
  shown to users in `Africa/Nairobi`.
- Keep payment-provider callbacks server-side, validate references and amounts, and make processing
  idempotent.

## Implemented endpoints

The public discovery UI also provides a unified `/search?q=...&category=...` page. It composes the
existing attraction and activity list endpoints, `GET /api/v1/guides`, and
`GET /api/v1/guide-services`. It makes bounded requests for up to three preview results per group,
then links to the existing full-list routes. A category slug is applied to attractions and
activities and resolved to the existing `categoryId` service filter; verified guide profiles are
searched by text because they are not category records. This is frontend composition only and does
not add or alter an API contract. Each result group reports loading, empty, error, and retry states
independently.

| Method | Path                                                             | Purpose                                                 |
| ------ | ---------------------------------------------------------------- | ------------------------------------------------------- |
| GET    | `/health`                                                        | Liveness check for the API process                      |
| GET    | `/health/ready`                                                  | Readiness check including a PostgreSQL query            |
| POST   | `/api/v1/auth/register`                                          | Create a tourist or guide account and renewable session |
| POST   | `/api/v1/auth/login`                                             | Verify credentials and issue an access JWT/session      |
| POST   | `/api/v1/auth/refresh`                                           | Rotate the current session refresh credential           |
| POST   | `/api/v1/auth/logout`                                            | Revoke the current renewable session                    |
| GET    | `/api/v1/auth/me`                                                | Return the authenticated user's account                 |
| GET    | `/api/v1/profile`                                                | Read the caller's own profile                           |
| PATCH  | `/api/v1/profile`                                                | Update the caller's own profile                         |
| GET    | `/api/v1/guide/application`                                      | Read the caller's own private guide application (GUIDE) |
| PATCH  | `/api/v1/guide/application`                                      | Update editable guide application fields (GUIDE)        |
| POST   | `/api/v1/guide/application/submit`                               | Submit a complete application for review (GUIDE)        |
| GET    | `/api/v1/guide/services`                                         | List the caller's own services with pagination (GUIDE)  |
| POST   | `/api/v1/guide/services`                                         | Create a private service draft (GUIDE)                  |
| GET    | `/api/v1/guide/services/:serviceId`                              | Read one owned service and safe history (GUIDE)         |
| PATCH  | `/api/v1/guide/services/:serviceId`                              | Edit an eligible owned service (GUIDE)                  |
| POST   | `/api/v1/guide/services/:serviceId/submit`                       | Submit a complete service for ADMIN review (GUIDE)      |
| POST   | `/api/v1/guide/services/:serviceId/archive`                      | Archive an owned service without deleting it (GUIDE)    |
| GET    | `/api/v1/guide-services`                                         | Browse currently eligible published guide services      |
| GET    | `/api/v1/guide-services/:serviceId`                              | Read a currently eligible public service detail         |
| GET    | `/api/v1/admin/guide-services`                                   | Paginated service review queue (ADMIN)                  |
| GET    | `/api/v1/admin/guide-services/:serviceId`                        | Read service and moderation history (ADMIN)             |
| POST   | `/api/v1/admin/guide-services/:serviceId/approve`                | Approve the current pending revision (ADMIN)            |
| POST   | `/api/v1/admin/guide-services/:serviceId/reject`                 | Reject with private note and applicant feedback (ADMIN) |
| POST   | `/api/v1/admin/guide-services/:serviceId/suspend`                | Suspend a published service (ADMIN)                     |
| POST   | `/api/v1/admin/guide-services/:serviceId/reopen`                 | Reopen a suspended service as pending review (ADMIN)    |
| GET    | `/api/v1/guide/profile-photo`                                    | List the caller's profile-photo review state (GUIDE)    |
| POST   | `/api/v1/guide/profile-photo`                                    | Upload or replace a pending profile photograph (GUIDE)  |
| GET    | `/api/v1/guide/verification-documents`                           | List the caller's private document metadata (GUIDE)     |
| POST   | `/api/v1/guide/verification-documents`                           | Upload a private verification document (GUIDE)          |
| PUT    | `/api/v1/guide/verification-documents/:documentId`               | Replace an owned verification document (GUIDE)          |
| DELETE | `/api/v1/guide/verification-documents/:documentId`               | Delete an owned verification document (GUIDE)           |
| GET    | `/api/v1/guide/verification-documents/:documentId/content`       | Download an owned private document (GUIDE)              |
| GET    | `/api/v1/admin/guide-verification-documents/:documentId/content` | Download a current private document (ADMIN)             |
| GET    | `/api/v1/guides/:guideUserId/profile-photo`                      | Read the selected approved photo of a verified guide    |
| GET    | `/api/v1/admin/status`                                           | Verify administrator authorization                      |
| GET    | `/api/v1/categories`                                             | Browse active categories                                |
| GET    | `/api/v1/attractions`                                            | Browse published attractions                            |
| GET    | `/api/v1/attractions/:slug`                                      | Read one published attraction                           |
| GET    | `/api/v1/activities`                                             | Browse published activities                             |
| GET    | `/api/v1/activities/:slug`                                       | Read one published activity                             |
| GET    | `/api/v1/admin/categories`                                       | List categories, including inactive categories (ADMIN)  |
| POST   | `/api/v1/admin/categories`                                       | Create a category (ADMIN)                               |
| PATCH  | `/api/v1/admin/categories/:id`                                   | Update or deactivate a category (ADMIN)                 |
| GET    | `/api/v1/admin/attractions`                                      | List attractions across publication states (ADMIN)      |
| POST   | `/api/v1/admin/attractions`                                      | Create an attraction (ADMIN)                            |
| PATCH  | `/api/v1/admin/attractions/:id`                                  | Update or change publication state (ADMIN)              |
| GET    | `/api/v1/admin/activities`                                       | List activities across publication states (ADMIN)       |
| POST   | `/api/v1/admin/activities`                                       | Create an activity (ADMIN)                              |
| PATCH  | `/api/v1/admin/activities/:id`                                   | Update or change publication state (ADMIN)              |

### Phase 4A entrance endpoints

| Method | Path                                                            | Purpose                                                          |
| ------ | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| GET    | `/api/v1/attractions/map`                                       | Browse public map locations for published attractions            |
| GET    | `/api/v1/admin/attractions/:attractionId/entrances`             | List entrance records (ADMIN)                                    |
| POST   | `/api/v1/admin/attractions/:attractionId/entrances`             | Create a pending entrance (ADMIN)                                |
| PATCH  | `/api/v1/admin/entrances/:entranceId`                           | Edit an entrance; edits return it to pending review (ADMIN)      |
| POST   | `/api/v1/admin/entrances/:entranceId/sources`                   | Add entrance provenance (ADMIN)                                  |
| GET    | `/api/v1/admin/entrances/:entranceId/sources`                   | List paginated entrance provenance (ADMIN)                       |
| PATCH  | `/api/v1/admin/entrances/:entranceId/sources/:sourceId`         | Update provenance; entrance returns to pending review (ADMIN)    |
| POST   | `/api/v1/admin/entrances/:entranceId/sources/:sourceId/approve` | Approve reviewed source evidence (ADMIN)                         |
| POST   | `/api/v1/admin/entrances/:entranceId/sources/:sourceId/reject`  | Reject source evidence with private notes (ADMIN)                |
| POST   | `/api/v1/admin/entrances/:entranceId/sources/:sourceId/archive` | Archive provenance and return entrance to pending review (ADMIN) |
| POST   | `/api/v1/admin/entrances/:entranceId/verify`                    | Verify an entrance with sufficient approved evidence (ADMIN)     |
| POST   | `/api/v1/admin/entrances/:entranceId/reject`                    | Reject an entrance and record private review notes (ADMIN)       |
| POST   | `/api/v1/admin/entrances/:entranceId/unverify`                  | Remove public verification (ADMIN)                               |
| POST   | `/api/v1/admin/entrances/:entranceId/archive`                   | Soft-archive an entrance (ADMIN)                                 |

`GET /api/v1/attractions/map` returns at most 100 entrance markers per page. Optional `category`
filters by category slug; optional `south`, `west`, `north`, and `east` bounds must be supplied as a
complete set. It returns only entrances with `verificationStatus=VERIFIED`, attached to published
attractions in active categories. Draft, archived, unverified, and inactive-category records are
omitted. Attraction detail responses include at most 100 verified entrances. Public entrance objects
contain the entrance identifier, name, coordinates, visitor access notes, accuracy estimate, and
verification date; reviewer IDs, private review notes, and source-management fields are not returned.

Entrance creation validates latitude/longitude bounds and six-decimal precision. Each entrance starts
in `PENDING`. An administrator can verify it only when approved HTTPS source records support both the
entrance identity and its coordinates; visitor-access notes also require approved source evidence
tagged for that fact. Sources start as `PENDING`; an administrator must separately approve or reject
each source. Editing an entrance returns every previously approved source to `PENDING`, so evidence
must be reviewed again against the edited coordinates or access notes. Updating, rejecting, or
archiving supporting source evidence also removes entrance verification and returns it to `PENDING`.
Review notes and reviewer information are available only
through ADMIN routes. Entrances
and provenance are archived rather than deleted, and restrictive foreign keys prevent deleting an
attraction or entrance that still has dependent records. Coordinates must come from credible reviewed
evidence; neighbourhood names or approximate addresses are insufficient.

Phase 4 includes a lazy-loaded Leaflet map using OpenStreetMap tiles, with visible OpenStreetMap
attribution. Tile URL and attribution are configurable through public Vite environment settings;
the default OpenStreetMap tile service is intended for low-volume development and demonstration
traffic and must be used according to its tile policy. NaiTour does not call Google Maps,
geocoding, Places, or paid routing services and does not require a map API key or billing account.

Registration accepts `TOURIST` and `GUIDE` roles only. Create the first administrator with the
interactive `npm run admin:create` command; administrator credentials cannot be submitted through
public registration.

Protected requests use `Authorization: Bearer <access-token>`. Access tokens expire after 15
minutes and remain in frontend memory; they are not written to localStorage or sessionStorage.
Login and registration also set a random opaque refresh credential in the host-only
`naitour_refresh` HttpOnly cookie. The cookie uses `SameSite=Lax`, `Path=/api/v1/auth`, and Secure
in production. The server stores only its SHA-256 hash. The refresh endpoint rotates it, enforces a
30-day absolute and 7-day idle session lifetime, and detects delayed reuse. Logout revokes only the
current session and clears its cookie; the session ID in access JWTs is checked against PostgreSQL,
so revocation invalidates outstanding access tokens. The API returns safe user/profile fields and
never returns password hashes or refresh credentials.

All cookie-authenticated authentication operations (`register`, `login`, `refresh`, `logout`)
require an exact `Origin` matching `WEB_ORIGIN`, JSON content type, and the
`X-NaiTour-Request: 1` header. Credentialed CORS is restricted to the single configured origin; do
not use wildcard origins. Production must use HTTPS and set `WEB_ORIGIN` to the exact web origin.
Cross-tab refreshes use the Web Locks API where available and in-tab single-flight. A short server
grace returns a retryable `409 REFRESH_IN_PROGRESS` for overlapping use of a just-consumed token
without issuing credentials; reuse after the grace revokes the session. Browsers without Web Locks
use best-effort coordination metadata in localStorage (never credentials), with the server grace as
a fallback.

Profile reads and updates are scoped to the authenticated account. The administrator status route
requires an authenticated `ADMIN` account. All endpoints return generic authentication failures
for invalid or inactive accounts, and API errors do not expose stack traces or secret values.

## Guide application foundation

New public registrations may create a `GUIDE` account, but every guide starts in `DRAFT` and is
unverified. The guide application endpoints require an active GUIDE account and derive the profile
owner from the authenticated token; they accept no guide/user ID in the request path or body.
Application updates accept only display name, biography, languages, guiding specializations,
service areas, and a relevant-experience summary. Contact phone remains private and continues to be
managed through the authenticated `/api/v1/profile` endpoint. Application responses are private to
the guide and include status and a sanitized history; reviewer identity and internal review notes
are excluded. Public guide serialization is separate and returns no contact details; it returns no
profile at all unless the guide is `VERIFIED`.

Submitting requires a display name, biography of at least 30 characters, at least one language,
specialization and service area, and an experience summary of at least 20 characters. Submission
records an append-only history event and changes `DRAFT` or `REJECTED` to `PENDING`. A PENDING
application cannot be edited through either guide-application or existing profile endpoints. A
guide may save changes while DRAFT or REJECTED. If a VERIFIED guide changes public profile fields,
verification is cleared to DRAFT and a history event is recorded so the changed profile must be
reviewed again. A phone-only update does not invalidate public-profile verification. SUSPENDED
applications cannot edit public fields. The media-upload milestone adds private file storage and
owner-scoped management. Profile-photo uploads accept one JPEG, PNG, or WebP file up to 5 MiB and
are decoded and re-encoded to WebP; pending replacements do not change the previously selected
approved photo. Verification-document uploads accept one PDF, JPEG, or PNG up to 10 MiB, with an
`IDENTITY`, `PROFESSIONAL_LICENSE`, or `QUALIFICATION` `documentType` multipart field on creation.
Image documents are decoded and re-encoded to PNG; PDF bytes are signature-checked and served only
as attachments. A guide may have at most five active documents. Uploads use a `file` multipart field
and do not store the client filename. Replacements create a fresh pending record and move the
replaced bytes through the existing purge-state workflow.

Private document listings expose only the guide's own bounded metadata. Raw storage keys, hashes,
filesystem paths, filenames, reviewer notes, and document bytes are excluded from JSON responses.
Document downloads require an active GUIDE owner session or an ADMIN session, use a generated
attachment filename, and return `Cache-Control: no-store`, `nosniff`, and a sandbox policy. No
document-serving route is public. `/api/v1/guides/:guideUserId/profile-photo` is the sole public
media route: it serves only the photo explicitly selected by an administrator for an active,
VERIFIED guide when the asset is APPROVED and its bytes have not been purged. A pending photo is
never served. This route does not provide public guide discovery.

Evidence uploads, replacements, and deletions are blocked while an application is PENDING or
SUSPENDED. A material evidence change by a VERIFIED guide atomically returns the application to
DRAFT and appends a verification-history event. An identity document is required before a future
verification decision, not for registration or saving a draft. Administrator application/evidence
approval and rejection, suspension, and administrator-controlled re-review are implemented as
APIs; a full reviewer dashboard and public guide discovery remain future work.

## Administrator guide verification

The following API-only review endpoints require a current ADMIN session. Queue queries are bounded
(`pageSize` maximum 50); detail responses bound evidence history, documents, and photos and never
return storage keys, hashes, raw paths, or file bytes. Private media content is available only on
the ADMIN-only no-store routes.

| Method | Path                                                                          | Purpose                                                            |
| ------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| GET    | `/api/v1/admin/guide-applications`                                            | Search/filter the application queue                                |
| GET    | `/api/v1/admin/guide-applications/:guideUserId`                               | View private review details                                        |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/approve`                       | Approve a complete pending application; `{ "privateNote": "..." }` |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/reject`                        | Reject with private note and applicant feedback                    |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/suspend`                       | Suspend a verified guide with private note and applicant feedback  |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/re-review`                     | Reopen a suspended guide as pending under ADMIN control            |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/documents/:documentId/approve` | Approve pending evidence                                           |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/documents/:documentId/reject`  | Reject pending evidence with applicant feedback                    |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/photos/:photoId/approve`       | Approve pending photo and select it for the public profile         |
| POST   | `/api/v1/admin/guide-applications/:guideUserId/photos/:photoId/reject`        | Reject replacement and retain the prior approved photo             |
| GET    | `/api/v1/admin/guide-verification-documents/:documentId/content`              | ADMIN-only private document stream                                 |
| GET    | `/api/v1/admin/guide-profile-photos/:photoId/content`                         | ADMIN-only private photo stream                                    |

Public guide discovery is unauthenticated:

| Method | Path                          | Purpose                                           |
| ------ | ----------------------------- | ------------------------------------------------- |
| GET    | `/api/v1/guides`              | Paginated search and filtering of verified guides |
| GET    | `/api/v1/guides/:guideUserId` | Read one eligible public guide profile            |

The guide list accepts `page` (default `1`), `pageSize` (default `12`, maximum `50`), `q`,
`language`, `specialization`, and `serviceArea`. Text search is case-insensitive across public
profile text and list fields; the three dedicated filters match list values case-insensitively.
Responses contain only the public display name, biography, languages, specializations, service
areas, experience summary, verified badge flag, public guide ID, and a URL for the selected approved
profile photograph when one is available. Profile endpoints are not cached so suspension, account
deactivation, or verification invalidation is reflected on the next request. The existing photo
endpoint rechecks current account role, activity, verification, selected-photo approval, and storage
availability on every request and sends `Cache-Control: no-store`.

Only accounts that are active, have the GUIDE role, and are currently VERIFIED appear in the list or
detail response. Other profile states return the same generic `404 GUIDE_NOT_FOUND` response. Public
guide responses never include contact details, verification evidence, review notes, application
history, storage identifiers, or filesystem paths. The verified badge means NaiTour reviewed the
submitted identity evidence and any claimed credentials; it is not a guarantee of safety, conduct,
or suitability.

Application/evidence transitions are conditional and transactional. Reviewer identity comes from
the authenticated session; the server records the reviewer, timestamp, private note, and
applicant-safe feedback. Application approval requires a complete pending guide application and an
approved, unpurged identity document. Credential claims require approved supporting
license/qualification evidence. Private notes and file metadata are not exposed to guides;
applicant feedback is returned only through that guide's private application/media endpoints. The
API does not automatically delete documents; a final application review records a 90-day retention
target and preserves legal/other holds.

## Phase 5D.1 and 5D.2 guide-owned service foundation

The authenticated GUIDE-only service routes above use the current session identity for ownership;
request bodies cannot set a guide ID, moderation status, publication timestamps, reviewer, or review
notes. Lists are paginated (maximum 50 items) and filtered only within the caller's records. A
different guide's service ID returns the same `404 SERVICE_NOT_FOUND` as an unknown ID.

`POST /api/v1/guide/services` creates a private `DRAFT`; drafts can be saved before guide
verification. `PATCH` is allowed for `DRAFT`, `REJECTED`, or `PUBLISHED` records. Editing a rejected
service returns it to `DRAFT`. Editing a published service also returns it to `DRAFT`, clears its
publication/review snapshot and starts a new revision. A `PENDING` service is locked. `POST
/api/v1/guide/services/:serviceId/submit` requires a complete service and a currently active,
`VERIFIED` guide account; it records the submitted revision and moves the service to `PENDING` in a
transaction. `POST .../:serviceId/archive` archives eligible owned records without deleting them;
pending and suspended records are locked.

### Phase 5D.3 ADMIN service moderation

Guide service moderation is available only to authenticated, active `ADMIN` accounts. The review
queue defaults to `PENDING`, accepts a bounded `page`, `pageSize` (maximum 50), `status`, and
search term `q`, and excludes services owned by the reviewing administrator. Review detail includes
only service-review fields, a limited guide profile, current guide/account eligibility, attraction
eligibility, and up to 100 history events; it does not include contact information or private media.
Every decision requires a private reviewer note. Rejection also requires separate applicant-facing
feedback. The service owner can see that feedback but never the private note.

Approval is conditional on the service still being `PENDING` at its current submitted revision,
complete and valid, linked only to a currently published attraction in an active category when an
attraction is selected, and owned by an active guide whose current verification is `VERIFIED`.
Approval snapshots the guide's current `verifiedAt` and the service revision. Suspension changes a
`PUBLISHED` service to `SUSPENDED` and clears its publication eligibility immediately. Reopening a
suspended service returns it to `PENDING`; it never republishes automatically. Decisions and their
append-only history are written in one serializable transaction, and competing or repeated
decisions receive a conflict response. Public service discovery is documented in the Phase 5D.4
section below.

Price inputs are decimal strings with no more than two fractional digits and are stored as
`Decimal(12,2)` in KES. Optional attraction links are accepted only for currently published
attractions in active categories. Descriptive availability text is not a calendar, reservation, or
booking system. The owner serializer omits reviewer identity, private notes, internal approval
snapshots, and storage or account data. Review-history entries are appended transactionally by the
service layer. ADMIN moderation and public service endpoints are documented in the Phase 5D.3 and
Phase 5D.4 sections below.

### Phase 5D.4 public service discovery

`GET /api/v1/guide-services` accepts bounded `page` (1–10,000), `pageSize` (1–50, default 12),
`q`, `language`, `serviceArea`, `attraction`, `attractionId`, `categoryId`, `guideId`, and `sort` (`title`,
`price-asc`, `price-desc`, or `duration-asc`). `attractionId` and `guideId` are UUID filters for an
exact attraction or public guide profile. They do not bypass the normal service, guide, revision,
attraction-publication, or category-activity eligibility checks. Unknown filters and invalid values
return `400 VALIDATION_ERROR`.
`categoryId` is an active category UUID filter and matches only services linked to a published
attraction in that category; standalone services do not match it. `serviceArea` matches the guide
service's stated area or, for linked services, the attraction's stored location name or address
(case-insensitively). These are text matches only and do not imply distance or guide proximity.
Search and filters are parameterized and applied in PostgreSQL. `GET
/api/v1/guide-services/:serviceId` returns `{ "service": ... }`; the list returns `services` and
pagination metadata. Both routes set `Cache-Control: no-store` and `Pragma: no-cache`. A missing,
unpublished, archived, suspended, rejected, or otherwise ineligible service returns a generic `404
SERVICE_NOT_FOUND`.

`PUBLISHED` services are managed by the ADMIN moderation routes. Public service queries require an
active GUIDE account, current `VERIFIED` guide state, the exact `verifiedAt` snapshot captured by
approval, a published reviewed service revision, and—when linked—a still-published attraction in
an active category. This prevents a prior approval from becoming public again after guide
verification changes. Tourist-facing service discovery and administrator service review are
implemented in Phase 5D.3 and Phase 5D.4.

The public service projection allowlists service title and description, service area, duration,
optional decimal KES price, languages, general availability description, eligible linked-attraction
details, and the existing public guide profile fields. It excludes account contact details,
applicant feedback, private reviewer notes, verification evidence, storage identifiers, and review
history. Any linked attraction must still be `PUBLISHED` in an active category. The approved photo
URL is served by the existing public photo route, which rechecks guide/photo eligibility and is also
`no-store`.

The public web routes are `/services` and `/services/:serviceId`. Visitors can search and filter by
language, service area, and attraction, sort and paginate results, then follow links to the public
guide profile or published attraction. Missing prices display as "Price not listed"; an explicitly
zero KES price displays as "Free". Availability descriptions do not represent live slots. Service
discovery does not create bookings, messages, payments, reviews, or ratings.

Tourism browse and detail endpoints are public and return published records only. Lists accept
`page` (default `1`, maximum `1000`), `pageSize` (default `12`, maximum `50`), `q`, `category` (category slug), and
`location`. Attractions also accept `minPrice` and `maxPrice` for entry fee; activities accept
those price filters plus `minDuration` and `maxDuration` in minutes. Invalid or reversed ranges
return `400 VALIDATION_ERROR`. Search uses PostgreSQL full-text indexes and parameterized queries.
Prices are accepted with up to two decimal places and returned as decimal values with a three-letter
currency code, defaulting to `KES`.

Location matching is case-insensitive. Attraction filters search `locationName`, `address`, and
reviewed visitor-access information. Activity filters also search the activity's own location and
meeting point and the linked published attraction's area, address, and visitor-access information.
Search normalizes straight and curly apostrophes, so `Lang'ata` and `Langata` match the same
location. Attraction detail responses can include `visitorAccessInformation`. Activity responses
include the linked public `venue`, its effective `locationName`, and inherited address/access
information when the activity has no location override.

All `/api/v1/admin/categories`, `/api/v1/admin/attractions`, and `/api/v1/admin/activities`
management routes require an authenticated `ADMIN` account. Category deactivation hides it and its
associated tourism content from public discovery; content is retained with a `DRAFT`, `PUBLISHED`,
or `ARCHIVED` state. Duplicate unique slugs return a sanitized `409 CONFLICT` response. These are
API capabilities only; a full administration dashboard is not implemented.

Administrator activity create/update requests may set `attractionId` and `meetingPoint`; both are
optional, and `attractionId: null` removes an existing venue link. The database restricts deleting
an attraction while activities still reference it.

The ADMIN attraction and activity list endpoints include each record's source URL, publisher,
verification date, and supported facts when provenance is present. Public browse and detail routes
do not return these provenance records. A public detail response may include the single
`officialVisitorInformationUrl` field when a source uses a recognized official operator domain;
publisher metadata and supported facts remain private. The frontend presents this as an
“Official visitor information” link and opens it in a separate tab. Phase 3.5 content is created as `DRAFT` under inactive new
categories; an administrator must review the sources, activate the category with `PATCH
/api/v1/admin/categories/:id`, and publish reviewed content with the corresponding attraction or
activity `PATCH` endpoint.

## Planned endpoints and functionality

Payment initiation/callbacks, M-Pesa integration, full messaging/live chat, completed-experience
reviews, notifications, and a unified ADMIN dashboard are not implemented yet. The bounded
tourist-to-guide inquiry workflow below remains separate from the Phase 8.1 booking foundation.
Phase 5D.3 service moderation and Phase 5D.4 public service discovery are implemented above.

The API and web application have separate development and build commands. Formal booking endpoints
and their lifecycle are documented in [Phase 8.1 formal bookings](#phase-81-formal-bookings).

## Public attraction map

`GET /api/v1/attractions/map?page=1&pageSize=100` returns a bounded page of public map locations. Each item includes a `location` object with a `locationType` of `VERIFIED_ENTRANCE` or `GENERAL_ATTRACTION_POINT`, plus its published attraction and active category. Verified entrances include their identifier, display name, validated coordinates and safe visitor access notes. If an attraction has any verified entrances, those are its map destinations and its general point is suppressed. Otherwise an active, sourced general point may be returned with an explicit approximate label, coordinates and public source URL, publisher and checked date. Draft/archived attractions, inactive categories, unverified entrances, and inactive general points are omitted. `pageSize` is limited to 100. Public responses do not include review notes, reviewer identities, or internal supported-fact lists.

Published attraction detail responses include a `mapLocations` array using the same discriminated public location objects and retain the safe `entrances` array for compatibility. Attractions without any mapped points remain available through ordinary text discovery. The frontend lazily loads Leaflet for map views and attraction details; map markers and the accessible attraction list link to existing NaiTour detail pages. Verified entrance markers are distinct from general attraction points, which are labelled “Approximate attraction location – entrance not confirmed.”

The **Near Me** action requests browser geolocation only after an explicit user action. Coordinates remain in frontend memory and are not sent to the NaiTour API or persisted. Visitors can filter by 5 km, 10 km, 25 km, 50 km, or all distances; the first Near Me result defaults to 25 km. Distances use Haversine calculations from the visitor location to each attraction's nearest verified entrance and are straight-line distances, not road distances. If only a general point exists, that point is used and identified as approximate. Changing the radius does not request geolocation again; “All distances” removes the radius limit while keeping nearest-first order. Permission denial, unavailable geolocation, and timeout states leave normal map browsing available.

Directions open an external OpenStreetMap link. Before a visitor's current coordinates are included in that external link, the interface asks for separate confirmation. The map does not use paid routing, geocoding, or other external APIs. OpenStreetMap tile attribution is displayed in the map; the public tile service must not be bulk-downloaded or treated as unrestricted production capacity.

## Phase 5E.1 tourist-to-guide inquiries

These authenticated endpoints provide a structured inquiry flow for an eligible published guide
service. They do not confirm bookings, create availability reservations, or provide live chat.

| Method | Path                                              | Access  | Purpose                                         |
| ------ | ------------------------------------------------- | ------- | ----------------------------------------------- |
| POST   | `/api/v1/tourist/requests`                        | TOURIST | Create an inquiry for an eligible service       |
| GET    | `/api/v1/tourist/requests`                        | TOURIST | List the caller's requests                      |
| GET    | `/api/v1/tourist/requests/:requestId`             | TOURIST | Read the caller's request                       |
| POST   | `/api/v1/tourist/requests/:requestId/cancel`      | TOURIST | Cancel an open request while preserving history |
| GET    | `/api/v1/guide/requests`                          | GUIDE   | List requests for the caller's services         |
| GET    | `/api/v1/guide/requests/:requestId`               | GUIDE   | Read a request owned by the caller              |
| POST   | `/api/v1/guide/requests/:requestId/accept`        | GUIDE   | Accept with one bounded initial response        |
| POST   | `/api/v1/guide/requests/:requestId/decline`       | GUIDE   | Decline with one bounded initial response       |
| POST   | `/api/v1/guide/requests/:requestId/clarification` | GUIDE   | Add the single allowed clarification response   |
| GET    | `/api/v1/guide/business-contact`                  | GUIDE   | Read the caller's business contact preferences  |
| PATCH  | `/api/v1/guide/business-contact`                  | GUIDE   | Update explicitly supplied contact preferences  |

Request lists accept `page` (default 1), `pageSize` (default 20, maximum 50), and an optional
`status`. Creating an inquiry requires `serviceId`, a trimmed message of 1–2,000 characters, and an
optional ISO date from today through the next 365 days. A tourist can have one active request for a
service; the database enforces this with a partial unique index over `PENDING` and `ACCEPTED`
records. Creation is rate-limited by account and IP. Only the active TOURIST who owns a request and
the active GUIDE who owns its service can access it; inaccessible identifiers return a generic 404.

Guides accept or decline with a required initial response of 1–1,500 characters. After acceptance,
the guide can add at most one clarification response, also limited to 1–1,500 characters. The
decision and event are conditional and transactional. `ACCEPTED` means the guide acknowledged the
inquiry; it is not a confirmed booking. Tourists can cancel `PENDING` or `ACCEPTED` requests.
Lifecycle states are `PENDING`, `ACCEPTED`, `DECLINED`, and `CANCELLED`; historical requests and
append-only events are retained.

Service, account, guide-verification, and linked-attraction eligibility is checked when creating,
reading, or responding to requests. Eligibility-changing guide, service, attraction, and category
operations cancel open requests in the same transaction; reads also reconcile stale requests. A
stale or ineligible request cannot be accepted or receive a clarification. Cancellation responses
use non-sensitive reasons and do not disclose private review information.

Business phone and WhatsApp settings are separate from private account phone data, are empty and
sharing-disabled by default, and require an explicit international E.164 number and opt-in before
sharing. Visibility is `PRIVATE`, `AFTER_ACCEPTANCE` (default), or `PUBLIC`. Public guide profiles
may include these business contacts only for an active, currently verified guide who opted in to
`PUBLIC`; public service responses do not include contacts. For an `ACCEPTED` request, the owning
tourist may see opted-in business contacts using either `AFTER_ACCEPTANCE` or `PUBLIC`, subject to
current guide eligibility. Participant request responses use explicit allowlists and
`Cache-Control: private, no-store`; contact changes affect subsequent responses immediately.

The web application uses `/tourist/requests` (and `/tourist/requests/:requestId`) for the owning
tourist's request list and detail, and `/guide/requests` (and `/guide/requests/:requestId`) for the
owning guide's incoming requests. Role checks complete after session restoration before these
private views render. Public service details allow a restored TOURIST session to submit an inquiry;
anonymous visitors receive sign-in and account-creation options. Guide business-contact preferences
are edited from the existing guide application page. UI visibility follows the same API allowlists;
contact is not copied from a private account phone field.

## Phase 4C general-location administration

The following operations require an authenticated `ADMIN` role and manage only the general point associated with an attraction:

| Method | Path                                                       | Purpose                                                                          |
| ------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| GET    | `/api/v1/admin/attractions/:attractionId/general-location` | Read the general point or `null`                                                 |
| POST   | `/api/v1/admin/attractions/:attractionId/general-location` | Create one point; duplicates return `409`                                        |
| PATCH  | `/api/v1/admin/general-locations/:locationId`              | Correct point or provenance; coordinate changes require refreshed source details |
| POST   | `/api/v1/admin/general-locations/:locationId/activate`     | Allow the point to be used as a public fallback                                  |
| POST   | `/api/v1/admin/general-locations/:locationId/deactivate`   | Remove the point from public map and detail responses                            |

Coordinates must be finite, within latitude/longitude bounds, and have no more than six decimal places. Provenance must include an HTTPS URL, publisher, non-future checked date, and facts explicitly supporting both the general attraction location and coordinates. The database enforces the coordinate and provenance checks, unique one-point-per-attraction relationship, an active-coordinate index, and `ON DELETE RESTRICT` for its attraction foreign key. The `20261119120000_general_attraction_locations` migration is additive and has been applied only to `naitour_test`; apply it to another database only through a separately approved Prisma migration deployment.

The batch import utility is `npm run content:general-locations -- --target=naitour_test` for a read-only preview. A write requires `--apply` and the exact target-specific confirmation prompt. It creates points only for existing published attractions in active categories that do not already have a general point or a verified entrance. It rechecks eligibility and duplicates in a serializable transaction and blocks the entire batch if any target is ineligible, so it does not partially write or update tourism records. The reviewed manifest contains five sourced OpenStreetMap general attraction points; in `naitour_dev`, these are active for Giraffe Centre, Karen Blixen Museum, Nairobi National Museum, Nairobi Gallery, and Nairobi Safari Walk. Karura Forest uses its verified Gate A entrance instead. The `20261119120000_general_attraction_locations` migration is deployed to both `naitour_test` and `naitour_dev`; deployment to another database still requires an explicitly approved migration operation.

## Phase 8.1 formal bookings

Bookings are separate records from tourist-to-guide inquiries. An `ACCEPTED` inquiry is only an optional reference on a later booking; it never creates or confirms one. Booking reads and writes are private to the active participant and use `Cache-Control: private, no-store`. Authentication uses the normal Bearer access token and current TOURIST or GUIDE role. Cross-participant IDs return a generic `404`.

| Method | Path                                                  | Access  | Purpose                                                           |
| ------ | ----------------------------------------------------- | ------- | ----------------------------------------------------------------- |
| POST   | `/api/v1/tourist/bookings`                            | TOURIST | Request a formal booking for an eligible published service        |
| GET    | `/api/v1/tourist/bookings`                            | TOURIST | List the caller's bookings with bounded pagination/filter         |
| GET    | `/api/v1/tourist/bookings/:bookingId`                 | TOURIST | Read one booking owned by the caller                              |
| POST   | `/api/v1/tourist/bookings/:bookingId/accept-proposal` | TOURIST | Accept the exact current terms version                            |
| POST   | `/api/v1/tourist/bookings/:bookingId/cancel`          | TOURIST | Cancel an eligible booking while retaining its history            |
| GET    | `/api/v1/guide/bookings`                              | GUIDE   | List incoming bookings for the caller                             |
| GET    | `/api/v1/guide/bookings/:bookingId`                   | GUIDE   | Read a booking owned by the caller                                |
| POST   | `/api/v1/guide/bookings/:bookingId/propose`           | GUIDE   | Propose or revise date, duration, participant count and total KES |
| POST   | `/api/v1/guide/bookings/:bookingId/decline`           | GUIDE   | Decline a booking awaiting the guide's response                   |

Booking creation requires `serviceId`, a UUID `idempotencyKey`, an ISO 8601 `requestedStartAt` with an explicit timezone/offset at least one hour in the future and within the next year, and `participantCount` from 1 to 10. `sourceRequestId` is optional and is accepted only when it belongs to the same tourist and service and is already `ACCEPTED`. The database protects idempotency, prevents a duplicate active request for the same tourist/service/start, and permits only one booking per source inquiry. Replaying the same key and payload returns the existing booking; reusing the key with changed fields returns `409`.

The service title, revision, area, listed price and KES currency are snapshotted at creation. A null listed service price remains unspecified and is never treated as free. The guide proposes an exact ISO date-time, duration from 15 to 1,440 minutes, participant count from 1 to 10, and a decimal-string total amount with at most two decimal places. The amount is an explicit whole-booking total; it is not inferred from the service's optional listed price. Each proposal increments `termsVersion`. Tourists must accept the latest version, so a revised date, duration, participant count or amount cannot inherit earlier approval.

The lifecycle is `PENDING_GUIDE` → `AWAITING_TOURIST_CONFIRMATION`. A guide response deadline is seven days; a proposal expires after 48 hours. Expiry is reconciled when a participant reads or acts on the booking, without a background scheduler. Acceptance of an explicit `0.00` total changes the booking to `CONFIRMED` only after a per-guide PostgreSQL transaction lock checks for overlapping confirmed times. Acceptance of a positive total changes it to `AWAITING_PAYMENT`; this status is **not confirmed**, and no payment endpoint or success transition exists in Phase 8.1. Payment is unavailable until a later separately reviewed phase. A cancelled, declined, expired, or blocked record remains in history. If current guide/account/service/attraction eligibility is lost, the next participant read or action marks the booking `BLOCKED` with a system event; it is never silently reopened when eligibility returns.

Guide proposal and decision operations require the guide to remain active, currently VERIFIED, and to own a currently published eligible service revision. Linked attractions must still be published in an active category. Tourist/guide identities come from the authenticated session. Response allowlists expose only service and agreed-term snapshots, the other participant's display name, safe event metadata and lifecycle timestamps; they exclude emails, phone numbers, contact sharing data, review notes, identity evidence, storage keys and file paths. No booking endpoint exposes ADMIN operations, refund, payout, messaging or availability-calendar features.

## Phase 8.3 simulated payment foundation

The Phase 8.1 description above refers to the booking foundation before payment support. Phase 8.3 adds a local simulated provider only; it does not connect to Daraja or move real money. Payment endpoints require an authenticated active TOURIST session, derive ownership from the session and booking relationship, and return `Cache-Control: private, no-store` responses. Other roles receive `403`; another tourist's payment is reported as a generic `404`.

| Method | Path                                          | Access  | Purpose                                                  |
| ------ | --------------------------------------------- | ------- | -------------------------------------------------------- |
| POST   | `/api/v1/tourist/bookings/:bookingId/payment` | TOURIST | Start or idempotently replay an eligible payment attempt |
| GET    | `/api/v1/tourist/bookings/:bookingId/payment` | TOURIST | Read the caller's payment for a booking                  |
| GET    | `/api/v1/tourist/payments/:paymentId`         | TOURIST | Read and reconcile the caller's payment status           |

Initiation accepts only `{ "idempotencyKey": "<UUID>" }`. It is available only after the tourist has accepted the current positive KES proposal and the booking, guide, service revision, linked attraction, and category remain eligible. A free (`KES 0.00`) booking is confirmed through the existing acceptance flow and cannot create a payment. An initiation response is only an acknowledgement and remains `PENDING`; it uses `mode: "SIMULATED"` and excludes provider correlation IDs, provider attempt IDs, idempotency keys, and transaction references.

Payment and attempt amounts are immutable booking-term snapshots stored as PostgreSQL `DECIMAL(12,2)`. A payment is limited to three attempts. Failed and timed-out attempts may be retried with a new idempotency key; repeating a key returns its prior operation. The local provider has no HTTP notification/control route. It is enabled only from the API TypeScript source runtime in development/tests; the compiled `dist` provider refuses mock operations even if `NODE_ENV` is misconfigured. Clients cannot submit an outcome or mark a booking paid.

Only an outcome produced by the provider adapter can settle an attempt. A successful simulated outcome is processed transactionally and confirms the booking only if the same accepted terms and current guide/service eligibility remain valid and the guide schedule is still free under the shared per-guide advisory lock. A late success, lost eligibility, or schedule conflict is retained as `REQUIRES_REVIEW`; it never silently confirms a stale booking. Duplicate provider event IDs are idempotent, and stale failure events do not downgrade success. The payment status history records simulated events and associated booking status transitions without storing raw provider payloads. There is no production callback route, Daraja integration, refund, dispute, or payout.

## Phase 8.4 simulated payment interface and local demonstration

On `/tourist/bookings/:bookingId`, an authenticated TOURIST can start a clearly labelled simulated attempt only after accepting a positive KES quote and while the booking is `AWAITING_PAYMENT`. The page reads the existing private payment endpoints, shows their status, and offers a status refresh. An initiation acknowledgement remains `PENDING`; only the backend's trusted local provider outcome can settle it. `FAILED` and `TIMED_OUT` may be retried only while the backend has attempts remaining (maximum three). `REQUIRES_REVIEW` is not retryable. KES 0.00 free bookings keep their existing confirmation flow and do not show a payment panel. The client stores only a random idempotency key in session storage while a request outcome is uncertain; each retry attempt uses a distinct key. No phone number or other payment detail is requested.

For an academic demo, run `npm run dev:api:mock-demo` in a local PowerShell terminal instead of the ordinary `npm run dev:api`; run the web client separately. This tool is outside the API production build, adds no HTTP control route, requires an explicit development runtime plus a loopback database host and local `naitour_dev`, and binds only to `127.0.0.1`. It lists only synthetic payments for bookings whose tourist and guide accounts use the reserved `@example.test` domain and whose payment was created after that process started. The operator may inspect a pending payment or queue one in-memory `success`, `failure`, or `timeout` outcome by payment UUID. Queueing does not change a database row; the tourist then uses **Refresh Payment Status**, which invokes the ordinary authenticated API and trusted provider processing. The console cannot mark a payment paid directly, and it rejects production/test/other-database targets. The outcome queue disappears when the process stops. These results are DEMO/SIMULATED only and are not M-Pesa transactions.

Run `node --experimental-strip-types tools/local/mock-payment-demo.ts --self-test` to verify the command parser and environment guards without opening a socket or connecting to a database.

The free-booking overlap check serializes confirmations per guide with a transaction-scoped PostgreSQL advisory lock and then queries stored confirmed intervals. Future payment processing must acquire the same guide lock and recheck/reserve the interval before treating any paid booking as confirmed. `AWAITING_PAYMENT` does not hold a schedule in this release.

## Phase 9.4 administrator operations and auditing

All routes below require an authenticated, currently active `ADMIN` session and return private
`no-store` responses. Pagination is bounded to 50 records per page.

| Method | Path                                                             | Purpose                                                                                                                                       |
| ------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/admin/users?page=&pageSize=&q=&role=&active=`           | Search/filter accounts; response uses display name, masked email hint, role, activation state, guide verification status and timestamps only. |
| POST   | `/api/v1/admin/users/:userId/deactivate`                         | Deactivate an account, revoke all current sessions, and record the required rationale atomically.                                             |
| POST   | `/api/v1/admin/users/:userId/activate`                           | Reactivate an account and record rationale; previously revoked sessions stay revoked.                                                         |
| GET    | `/api/v1/admin/bookings?page=&pageSize=&q=&status=`              | Read-only booking list with service and agreed amount snapshots.                                                                              |
| GET    | `/api/v1/admin/bookings/:bookingId`                              | Read-only booking detail and bounded booking/payment event history.                                                                           |
| GET    | `/api/v1/admin/payments?page=&pageSize=&q=&status=`              | Read-only payment list with provider/status/amount and booking reference.                                                                     |
| GET    | `/api/v1/admin/payments/:paymentId`                              | Read-only payment detail, bounded attempts and status events; provider payloads and transaction references are excluded.                      |
| GET    | `/api/v1/admin/audit-events?page=&pageSize=&action=&targetType=` | Read-only, paginated administrator audit history.                                                                                             |

Account status request bodies are `{ "reason": "..." }` with a 10–500 character rationale. Role
changes and public administrator creation are not supported. Self-deactivation is rejected; active
administrator rows are locked and account/session/audit changes run in one serializable transaction
to prevent concurrent removal of the last active administrator. Account reactivation does not
restore sessions revoked during deactivation.

Existing protected guide evidence content routes are `/api/v1/admin/guide-verification-documents/:documentId/content`
and `/api/v1/admin/guide-profile-photos/:photoId/content`. Each successful access first writes a
`AdminAuditEvent`; if that insert fails, content is not sent. Evidence decisions require a recent
access event from the same administrator and record the decision in the same transaction as the
existing guide review state change. Raster previews use authenticated, no-store fetches and short-
lived in-memory object URLs. The web UI intentionally does not render PDFs because no sandboxed PDF
renderer is installed; PDF evidence decisions remain unavailable through that UI.

The additive migration `20261125130000_admin_audit_events` creates only the audit table and its
indexes/actor foreign key. It has not been applied to either development or test databases. The
guarded integration tests that require this schema must wait for separately approved migration
deployment to `naitour_test`.
