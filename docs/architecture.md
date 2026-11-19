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

The React authentication screen keeps its short-lived access token in memory. Reloading or signing
out clears it. Authentication uses a 15-minute JWT; protected API requests load the current account
role and active state from PostgreSQL. Tourism discovery endpoints are public and filter out
unpublished content and content assigned to inactive categories. Category and content management
API routes require the ADMIN role; there is no administration dashboard in this phase.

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

Guide verification and document storage, availability, bookings, payments, messaging, reviews,
notifications, and audit records are not part of the current schema or API. They will be introduced
in their respective roadmap phases.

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
