# NaiTour architecture

## Deployable applications

- `apps/web` is the React, TypeScript, Vite, and Tailwind CSS browser application.
- `apps/api` is the independently runnable Express and TypeScript REST API.
- `packages/shared` contains contracts that can be consumed by both applications.
- The web application calls the API over HTTP. The API will own authorization, business rules,
  persistence, and integrations. They can be built and deployed independently.

Use npm workspaces and the repository's existing Git checkout. PostgreSQL 18 is the database for
the API. Prisma provides the initial persistence layer, and the API connects through Prisma's
PostgreSQL adapter using the backend-only `DATABASE_URL`. The web application and API remain
independently buildable and deployable.

## Configuration and secrets

Copy the root `.env.example` to `apps/api/.env` for local API work and replace its placeholders
with local-only values. The API workspace starts with `apps/api` as its working directory, so
`dotenv/config` loads that file. `.env` files are ignored by Git. Never put real credentials in
frontend variables, source control, logs, or documentation. `VITE_*` variables are compiled into
browser assets and are public. Provider credentials belong only in the API environment or a
production secrets manager.

The API validates required configuration at startup. `DATABASE_URL` and `JWT_SECRET` are required;
the other local API settings have defaults. The database URL template names the `naitour_dev`
database and dedicated `naitour_app` role. The local password and JWT signing secret remain only in
`apps/api/.env`.

## Implemented database and authentication foundation

The Prisma schema contains `User`, `TouristProfile`, `GuideProfile`, `Category`, `Attraction`, and
`Activity`, with `TOURIST`/`GUIDE`/`ADMIN` roles and a `DRAFT`/`PUBLISHED`/`ARCHIVED` content state.
Categories are reusable across attractions and activities. Content rows reference a category with
a restrictive foreign key, use unique slugs, keep image references and (for attractions) operating
hours, and store optional monetary values as `Decimal(12,2)` with `KES` as the default currency.
Publication, category, location, price, duration, and name indexes support the principal browse
filters. PostgreSQL GIN indexes support the parameterized full-text search used by public discovery.
The expression-based GIN indexes and database check constraints are kept in forward-only SQL
migrations because this project uses Prisma 7.10.1, whose schema does not represent those
expressions and checks directly. The root `db:migrate` workflow uses `prisma migrate deploy` and
replays the committed SQL migrations. Do not regenerate or rewrite an applied migration; review any
future schema-diff SQL to ensure these custom indexes and constraints remain present.

The Phase 2 migration creates the account/profile tables; forward-only Phase 3 migrations add
tourism tables and search indexes. The API startup checks PostgreSQL connectivity before listening,
and `/health/ready` reports database readiness. Migrations are applied with `prisma migrate deploy`;
they do not reset the database.

Public registration creates tourist or guide accounts and cannot create an administrator. Login
uses bcrypt password hashes and issues short-lived JWTs. Protected routes validate JWT issuer and
audience, then check the account's current active state and role in PostgreSQL. Users can read and
update only their own profile. The initial administrator is created through the interactive
`npm run admin:create` command, which reads a password without echoing it and refuses to run after
an administrator already exists.

The web application keeps its 15-minute access JWT in memory only. On startup it calls the refresh
endpoint with the browser's HttpOnly cookie and restores the account without exposing that
renewable credential to JavaScript. PostgreSQL stores an `AuthSession` and only SHA-256 hashes of
high-entropy opaque refresh credentials. Each refresh rotates the credential transactionally. A
session has a 30-day absolute lifetime and a 7-day idle timeout; activity never extends the absolute
expiry. Reuse of a consumed token outside the short concurrent-request grace revokes that session.

The refresh cookie is host-only, HttpOnly, `SameSite=Lax`, scoped to `/api/v1/auth`, and Secure in
production. Cookie-authenticated login, registration, refresh, and logout require the exact
configured `WEB_ORIGIN`, JSON content type, and `X-NaiTour-Request: 1`; credentialed CORS allows that
origin only. Production deployment must use HTTPS and configure `WEB_ORIGIN` as the exact browser
origin without a path or trailing slash. Logout revokes the cookie's session; access tokens include
the session ID and protected requests check session revocation, expiry, current role, and account
activity in PostgreSQL. Guide verification status is not carried in the token. The browser uses
Web Locks for cross-tab refresh coordination where available, in-tab single-flight, and a short
server-side overlap grace; a small local-storage lease fallback stores only lock metadata. The
fallback is best-effort because browser storage cannot provide an atomic cross-tab compare-and-set.

Tourism discovery endpoints remain public and filter out unpublished content and content assigned
to inactive categories. Category and content management API routes require the ADMIN role; there is
no administration dashboard in this phase.

## Phase 5B guide profile and verification application foundation

`GuideProfile` extends the existing one-to-one account profile with public display information,
languages, guiding specializations, service areas, an experience summary, and a
`GuideVerificationStatus`. The additive migration defaults all existing and new GUIDE profiles to
`DRAFT`; no guide is automatically verified. `GuideVerificationHistory` stores append-only status
transition events with actor and UTC timestamp. It separates applicant-facing feedback from
private reviewer notes. Referential constraints protect the history and reviewer relationships.

`GET` and `PATCH /api/v1/guide/application` plus `POST /api/v1/guide/application/submit` are
authenticated GUIDE-only endpoints. Ownership always comes from the token, never a submitted user
identifier. Submission validates required application fields and transitions DRAFT or REJECTED to
PENDING in a transaction with its history event. Public fields cannot change during review. A
VERIFIED guide who edits public profile details returns to DRAFT and must be reviewed again; a
private phone-only update does not remove verification. Existing `/api/v1/profile` behavior remains
available, with the same review-state protections applied to guide fields.

The private application serializer can return the guide's own contact field and sanitized
applicant-facing history. A separate public serializer excludes phone, account identifiers,
verification workflow details, and reviewer notes, and emits a profile only for VERIFIED guides.
Public guide listing and detail views are implemented by the Phase 5C.4 public guide API and
frontend. Guide services are introduced in Phase 5D.1/5D.2 below; bookings and messaging remain
future work.

### Phase 5C guide profile media and evidence uploads

`GuideProfilePhotoAsset` and `GuideVerificationDocument` use the existing additive media metadata
schema. Uploads use an API-local private storage adapter that defaults outside the repository and
static web directories (`%LOCALAPPDATA%\\NaiTour\\private-media` on Windows); the directory is
created only on an accepted upload. Storage keys are random, server-generated values and are never
returned to owners. The adapter checks containment, uses exclusive private file creation, applies
restrictive POSIX permissions where available, and refuses public/static storage roots.

GUIDE-only routes allow profile-photo upload/replacement, private document upload/list/replacement/
deletion, and owner document download. An ADMIN-only content route allows a reviewer to download a
current document; this milestone does not add a review queue or approval decisions. The only public
media route serves a profile-selected photo when its asset is approved and its active guide is
verified. New photos remain pending, and replacing a photo leaves the prior approved public image
selected. Pending images and all verification documents remain private.

Photo uploads accept JPEG, PNG, and WebP up to 5 MiB. Sharp performs strict decoding, dimension and
pixel-limit checks, orientation correction, resizing, and WebP re-encoding, which strips embedded
metadata. Verification documents accept PDF/JPEG/PNG up to 10 MiB; scanned images are decoded and
re-encoded to PNG. PDFs have their header and end marker checked and are only served as no-store
attachments with a generic filename and sandbox/nosniff headers. This is not PDF sanitization or
malware scanning, so uploaded PDFs remain untrusted. Both metadata and image content are validated
server-side; client filenames are ignored.

Private documents are owner-scoped by the authenticated GUIDE identity. ADMIN content access uses
the existing authenticated role middleware. No public route serves document bytes or metadata.
Evidence changes are blocked while a guide is pending or suspended. Material changes by a verified
guide atomically return the application to DRAFT and append a verification-history event. Upload
failure cleanup uses the existing purge states; no retention worker exists yet. The storage adapter
is appropriate for local single-instance development; multi-instance production needs a private
shared-storage adapter and an external malware-scanning/retention policy review before accepting
real identity files. No paid identity service is used.

### Phase 5D.1/5D.2 guide service foundation

The additive `GuideService` model stores guide-owned service descriptions, service area, optional
link to an existing attraction, duration, optional KES `Decimal(12,2)` price, languages, and
descriptive availability information. The attraction foreign key uses `RESTRICT`; services never
change tourism records. PostgreSQL checks enforce nonnegative prices, KES currency, positive
durations, valid revisions, and required review metadata for pending/published states. The
`GuideServiceReviewHistory` table records the actor, service revision, event and state transition;
application code appends history entries and owner serializers omit internal reviewer notes.

GUIDE-only APIs derive the owner from the authenticated session. Guides may save DRAFT records
before verification. Submission requires complete service information, current active GUIDE status
and current verification, and moves the service to PENDING transactionally. PENDING records are
locked. Editing a REJECTED or PUBLISHED service creates a new DRAFT revision and clears old review
and publication metadata. Archiving changes status without deleting the record. Optional attraction
associations are accepted only while the attraction is published in an active category.

### Phase 5D.3 service moderation

ADMIN-only service review APIs provide a bounded queue, review detail, approval, rejection,
suspension, and reopening. Approval requires the current submitted revision, complete service
fields, an active currently VERIFIED guide, and an eligible linked attraction. Approval snapshots
the guide's current verification timestamp and service revision. Rejection keeps private reviewer
notes separate from applicant feedback; suspension immediately withdraws publication; reopening
returns a service to PENDING. Decisions and review history are written in a serializable transaction,
and reviewer identity is taken from the authenticated session. An administrator cannot review a
service owned by their own account.

### Phase 5D.4 public guide service discovery

The public API lists and details only PUBLISHED services at their current submitted revision when
the owner is an active GUIDE with current VERIFIED status and the exact guide verification timestamp
captured at approval. A linked attraction must remain PUBLISHED in an active category. A later
verification cycle does not restore a service approved against an older timestamp. Public
serialization reuses the approved public guide profile and photograph path, and excludes contact
details, applicant feedback, private reviewer notes, evidence metadata, storage keys, and review
history. Responses use `Cache-Control: no-store`; the existing photo endpoint also rechecks current
eligibility and uses no-store headers.

Visitors can browse and search services at `/services` and open `/services/:serviceId`. The page
supports bounded search, language, service-area and attraction filters, sorting, pagination, guide
and attraction links, and loading/error/empty states. Missing KES prices are labelled "Price not
listed"; only an explicit zero price is labelled "Free". Availability text is descriptive and does
not provide live slots. Bookings, messaging, reviews, and payments remain out of Phase 5D.

## Phase 3.5 tourism content provenance

`AttractionSource` and `ActivitySource` keep the HTTPS source URL, publisher, verification date,
and supported facts for each researched record. They are linked to their attraction or activity by
foreign keys, and the same source URL cannot be attached twice to one record. The additive
migration also enforces non-empty publishers and supported-fact lists. PostgreSQL check constraints
remain in hand-written forward-only SQL because Prisma does not represent these checks directly;
keep them when reviewing future migrations.

### Phase 3.5 location data and activity venues

Attractions have an optional `visitorAccessInformation` field. Activities have an optional
`meetingPoint` and an optional `attractionId` relationship. The activity foreign key uses
`ON DELETE RESTRICT`, so an attraction with linked activities cannot be removed accidentally.
Standalone activities remain supported. When a linked activity has no location override, public
responses expose its published attraction's verified area and address as the activity's effective
location. Attraction and activity publication states remain independent; unpublished attraction
details are not exposed through a public activity response.

Public location filters search attraction area, address, and reviewed visitor-access information.
Activity filters also search the activity's own area and meeting point and the linked published
attraction's area, address, and visitor-access information. The parameterized query normalizes
straight, curly, modifier, and omitted apostrophes so punctuated and unpunctuated forms of Lang'ata
find the same verified area. Exact location corrections, activity-to-venue links, and official source URLs
are documented in [tourism location data](./tourism-location-data.md).

The migration adds nullable columns, a nullable foreign key, and the foreign-key index only. It does
not update existing content or publication status. The current 19-record catalogue does not justify
adding a PostgreSQL trigram extension solely for substring location filters; the test database does
not currently have `pg_trgm`. PostgreSQL's ordinary B-tree indexes do not accelerate leading-wildcard
`ILIKE` predicates. If the catalogue grows enough for those scans to matter, provision `pg_trgm`
through the database administrator and add expression indexes that match the apostrophe-normalized
search expression in a reviewed forward-only migration. The existing full-text GIN indexes remain
unchanged.

Initial import records are created as `DRAFT`; newly imported categories are inactive. No importer
operation updates existing content, publishes a record, activates a category, or changes user,
profile, or administrator records. The source manifest is in `apps/api/src/scripts/tourism-content.ts`.
Location coordinates are not in the current schema, and image references have no rights or
attribution fields, so the initial import leaves coordinates and images empty. Fees, operating
hours, and activity durations are also omitted unless verified and approved.

## Phase 4A verified attraction entrances

`AttractionEntrance` stores multiple visitor entrances per attraction, with an identifier, name,
latitude and longitude (`Decimal(9,6)`), optional visitor access notes and accuracy estimate,
verification state, review/archive metadata, and administrator reviewer relationships.
PostgreSQL check constraints enforce coordinate bounds, positive accuracy estimates, non-empty
identifiers/names, and status-consistent verification and archive fields. `AttractionEntranceSource`
records HTTPS provenance, publisher, source verification date, supported facts, its own review state,
and reviewer. New or edited sources are pending until explicitly approved by an administrator.
Approved sources must support the entrance identity and coordinates before an administrator can
verify an entrance; visitor-access notes require corresponding approved source evidence. Editing an
entrance or updating/rejecting/archiving supporting source evidence invalidates verification.

The entrance-to-attraction and source-to-entrance foreign keys use `ON DELETE RESTRICT`; entrance
and source records are archived rather than deleted. Public map and detail responses return only
verified entrances for published attractions in active categories. Public projections exclude review
notes, administrator identities, and internal source-management details. Entrances are not required
for text-based attraction discovery. Activities reuse the existing optional attraction relationship
instead of duplicating coordinates.

The two Phase 4A migrations are forward-only and additive: the first creates the entrance and source
status enums, two tables, indexes, check constraints, foreign keys, and source-review metadata; the
second constrains supported source facts to the documented allowlist. The applied first migration is
kept unchanged. Existing accounts, profiles, tourism records, categories, publication states, and
existing source records are not deleted or reset. Leaflet rendering and OpenStreetMap tile loading belong to Phase 4B;
Phase 4A adds no map-rendering dependency, paid service, key, or billing configuration. The public
OpenStreetMap raster tile service is suitable only for low-volume use that follows its
[tile usage policy](https://operations.osmfoundation.org/policies/tiles/); it has no service guarantee
and bulk downloads or prefetching are prohibited.

## Planned for later phases

Real availability scheduling, bookings, payments, messaging, reviews, notifications, and broader
audit records remain deferred to their respective roadmap phases. Guide-owned service drafts,
ADMIN moderation, and public service discovery are implemented in the Phase 5D section above.

## Initial cross-cutting decisions

- Store instants in UTC; interpret user-facing schedules in `Africa/Nairobi`.
- Messaging will use authenticated request/response APIs, not WebSockets. A conversation belongs
  to one tourist and one approved guide and may be linked to a booking later. Every operation must
  verify the caller is one of those participants.
- Availability begins with explicit windows. Booking acceptance must check overlaps inside a
  database transaction and use an appropriate database constraint to prevent conflicting accepted
  bookings.
- Guide verification documents must use private storage and authorized access only.
- Booking and payment state remain separate. Payment begins only after booking acceptance; Daraja
  callbacks are validated and processed idempotently, with reconciliation support.

See [API conventions](./api.md) for the initial REST boundary.

## Phase 4B maps and nearby discovery

The public React map is loaded only on the map route or an attraction detail that has map locations. It uses Leaflet with the existing public `GET /api/v1/attractions/map` endpoint. The API supplies verified entrances when present and otherwise an active, sourced general attraction point, and only for published attractions in active categories. Public objects identify `VERIFIED_ENTRANCE` and `GENERAL_ATTRACTION_POINT` separately. Detail responses supply the same safe location projection. Activities reuse their existing attraction relationship and do not duplicate coordinates.

Map tiles are configurable with the public Vite variables in `apps/web/.env.example`. The default is the standard OpenStreetMap HTTPS raster tile endpoint. This has no API key or billing requirement, but the public tile servers are best-effort community infrastructure for low-volume development and academic demonstrations, not unrestricted production traffic. The UI does not prefetch or bulk-download tiles, and the browser cache is left intact. Respect the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/), visible attribution and each alternate provider's terms before changing providers or deploying at scale.

Browser geolocation is requested only after a visitor chooses **Near Me**. NaiTour keeps the coordinates in page memory and does not send them to its API or persist them. Nearby sorting uses Haversine straight-line distance to each attraction's nearest verified entrance, falling back to a general point only when there is no verified entrance. Visitors can filter by 5, 10, 25, or 50 km, or show all distances; the default radius is 25 km. Opening directions requires separate disclosure and confirmation because the external OpenStreetMap directions link includes the visitor's current coordinates. Normal tile requests disclose standard browser connection metadata, such as IP address and page referrer, to the configured tile provider; visitor coordinates are not attached to tile requests. If map data or tiles are unavailable, the mapped attraction list and normal text discovery remain available.

## Phase 4C general attraction points

`AttractionGeneralLocation` stores at most one separately sourced general point per attraction. It is distinct from `AttractionEntrance`, which remains the only representation of a verified visitor gate or entrance. General locations carry an explicit `GENERAL_ATTRACTION_POINT` type, coordinates, optional accuracy estimate, HTTPS source URL, publisher, source-check date, supported facts, and an active flag. Coordinate bounds, positive accuracy, source attribution, and required location/coordinate facts are constrained in the API and database. The additive migration creates only a new enum and table with indexes and a restrictive attraction foreign key; it does not alter or backfill existing tourism or account records.

For public map and attraction-detail responses, verified entrances are preferred: when an attraction has one or more verified entrances, only those entrances are returned as map destinations. Otherwise, an active general point may be returned with an explicit approximate-point type and source citation. Both paths still require a published attraction and active category. General-point provenance facts and administrator review data are not exposed publicly. General points can be corrected with refreshed coordinate provenance or deactivated through ADMIN-only endpoints. They are not promoted to entrances and do not change publication state.

The guarded import command reads `apps/api/src/data/general-attraction-location-manifest.ts`. It defaults to a read-only preview, reports duplicates and ineligible or missing attraction slugs, validates source attribution and coordinates, checks the selected local database target, and creates only missing rows in a serializable transaction after an exact typed confirmation. A batch is blocked before writes if any candidate is not published, its category is inactive, or it already has a verified entrance; the transaction rechecks the preview to avoid partial or stale updates. No coordinates are inferred from neighbourhood labels or entrance coordinates. The reviewed manifest contains five sourced general points for Giraffe Centre, Karen Blixen Museum, Nairobi National Museum, Nairobi Gallery, and Nairobi Safari Walk. In `naitour_dev`, these points are active; Karura Forest uses its separately verified Gate A entrance. Example preview: `npm run content:general-locations -- --target=naitour_test`. Applying requires `--apply` and the exact confirmation printed by the script for the selected target.

## Development-tooling security note

The 2026-11-19 `npm audit` report lists seven moderate dependency paths for GHSA-g3hv-75wg-m249, a Minimatch denial-of-service advisory involving glob-parts amplification. The affected path is through the development-only `@typescript-eslint/typescript-estree@8.72.2` toolchain to `minimatch@10.2.6`; no production runtime dependency is implicated. The separate `minimatch@3.1.5` and `picomatch@4.0.7` entries were not flagged by that report. No automatic or forced upgrade has been applied. Recheck the audit and review a compatible tooling update before public production deployment.

## Phase 5E.1 structured tourist-to-guide requests

This milestone adds inquiry requests without introducing bookings, availability reservations,
payments, external notifications, WebSockets, or live chat. `TouristGuideRequest` links one TOURIST,
one GUIDE, and one specific `GuideService`. It stores a title, service-area, and revision snapshot
for historical context; the snapshot does not hold a price or confirm a reservation. A partial
unique index permits only one `PENDING` or `ACCEPTED` request per tourist and service while
preserving declined and cancelled history. `TouristGuideRequestEvent` records creation, one initial
guide acceptance or decline, cancellation, and at most one guide clarification as append-only
events. Restrictive foreign keys preserve participant and service history.

Tourists create, list, read, and cancel their own requests through `/api/v1/tourist/requests`.
Guides list, read, accept, decline, and add the single bounded clarification only for requests tied
to their own services through `/api/v1/guide/requests`. All participant identity is derived from
the current authenticated session; cross-participant identifiers return generic not-found errors.
Messages are validated and length-bounded. Request creation is rate-limited by account and IP.
Decision operations are state-conditional and transactional, and acceptance is explicitly an
acknowledgment rather than a booking.

`GuideBusinessContact` stores optional business phone and WhatsApp numbers separately from private
account contact fields. No existing phone number is copied. Sharing defaults off and requires
explicit guide opt-in; numbers must be supplied in E.164 international format without silently
assuming a country. `PRIVATE` is never shared, `AFTER_ACCEPTANCE` is exposed only to the tourist on
that guide's currently eligible accepted request, and `PUBLIC` can be included in a currently
verified guide's public profile. Public service serializers never include this contact data.
Request and contact API responses use explicit allowlists and no-store cache directives.

Open requests are cancelled transactionally when current guide verification is withdrawn, a
published service is changed, suspended, or archived, or a linked attraction/category becomes
ineligible. Current account, service, guide, and attraction eligibility is also rechecked at
creation, participant reads, and guide responses; stale requests are reconciled on access and
cannot receive a new response. Account inactivity has no user-facing deactivation route yet; when
an account is made inactive through a future administrative path, that path must call the same
request-cancellation helper in its transaction. The database keeps prior request and event records
instead of deleting them.

The additive `20261124120000_tourist_guide_requests` migration introduces request/contact enums and
tables, indexes, a partial active-request uniqueness constraint, bounded-field checks, and
restrictive foreign keys. Its existing-schema change is limited to adding a composite unique index
on guide service ID/owner so the request can enforce that its guide matches the service owner. The
migration was applied through the guarded runner to local `naitour_test`; `naitour_dev` was not
migrated. Database-backed tests use synthetic identities and records only.

The Phase 5E.2 web client adds a tourist request form on public service details, private
`/tourist/requests` and `/guide/requests` workspaces, and a business-contact editor within the guide
application. These pages use the existing authenticated session client and participant-scoped API;
they do not add booking, payment, or live availability behavior. Contact is rendered only when the
relevant API response includes it under the guide's current sharing policy.

## Phase 6.1 contextual guide discovery

Attraction detail pages use the public guide-service endpoint's exact `attractionId` filter to show a
small preview of eligible published services. Public verified-guide profiles use the same endpoint
with a bounded `guideId` filter. The public list API applies the existing account, verification,
service-revision, attraction-publication, and active-category checks to both filters; no schema
change is required. Each preview links to the service detail, public guide profile, and any eligible
associated attraction. The services page restores these contextual filters from its URL so direct
links, refresh, and browser history retain the selected context. Inquiry creation and participant
request workspaces continue to use their existing role and ownership checks; requests remain
inquiries rather than bookings.

## Phase 6.2 published guide-service discovery

The public guide-service list supports a validated `categoryId` UUID filter. It returns only
eligible published services linked to attractions in that active category; standalone services do
not match. The existing `serviceArea` text filter also checks a linked attraction's stored
`locationName` and address, without geocoding or inferring proximity. Search remains bounded,
case-insensitive, and parameterized in PostgreSQL. Service filters and pagination are represented
in the `/services` query string so direct links and browser history restore the displayed results.
Clearing ordinary filters preserves attraction and guide context unless the visitor explicitly
clears that context. Attraction detail back navigation returns to the in-app attraction browse view,
including when the detail page was opened directly.

## Phase 6.3 unified tourist discovery

The homepage offers direct paths to attractions, activities, verified public guides, and published
guide services, alongside a shared search page. `/search` composes the existing public attraction,
activity, guide, and guide-service list APIs; it does not add a combined backend endpoint or change
their eligibility rules. Each result group loads independently and is capped at three preview items,
with its own loading, empty, error, and retry state. View-all links carry the applicable text and
category context to the existing full-list pages. A selected category filters attractions,
activities, and linked services; guide profiles continue to match the text query because categories
do not apply to profiles. Browser navigation continues through the app's existing URL/history
router, and public discovery remains available without signing in.
