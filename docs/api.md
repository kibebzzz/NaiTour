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

| Method | Path                            | Purpose                                                |
| ------ | ------------------------------- | ------------------------------------------------------ |
| GET    | `/health`                       | Liveness check for the API process                     |
| GET    | `/health/ready`                 | Readiness check including a PostgreSQL query           |
| POST   | `/api/v1/auth/register`         | Create a tourist or guide account                      |
| POST   | `/api/v1/auth/login`            | Verify credentials and issue an access JWT             |
| GET    | `/api/v1/auth/me`               | Return the authenticated user's account                |
| GET    | `/api/v1/profile`               | Read the caller's own profile                          |
| PATCH  | `/api/v1/profile`               | Update the caller's own profile                        |
| GET    | `/api/v1/admin/status`          | Verify administrator authorization                     |
| GET    | `/api/v1/categories`            | Browse active categories                               |
| GET    | `/api/v1/attractions`           | Browse published attractions                           |
| GET    | `/api/v1/attractions/:slug`     | Read one published attraction                          |
| GET    | `/api/v1/activities`            | Browse published activities                            |
| GET    | `/api/v1/activities/:slug`      | Read one published activity                            |
| GET    | `/api/v1/admin/categories`      | List categories, including inactive categories (ADMIN) |
| POST   | `/api/v1/admin/categories`      | Create a category (ADMIN)                              |
| PATCH  | `/api/v1/admin/categories/:id`  | Update or deactivate a category (ADMIN)                |
| GET    | `/api/v1/admin/attractions`     | List attractions across publication states (ADMIN)     |
| POST   | `/api/v1/admin/attractions`     | Create an attraction (ADMIN)                           |
| PATCH  | `/api/v1/admin/attractions/:id` | Update or change publication state (ADMIN)             |
| GET    | `/api/v1/admin/activities`      | List activities across publication states (ADMIN)      |
| POST   | `/api/v1/admin/activities`      | Create an activity (ADMIN)                             |
| PATCH  | `/api/v1/admin/activities/:id`  | Update or change publication state (ADMIN)             |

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
minutes. The API returns safe user/profile fields and never returns password hashes. The frontend
keeps the token in memory and does not persist it in browser storage.

Profile reads and updates are scoped to the authenticated account. The administrator status route
requires an authenticated `ADMIN` account. All endpoints return generic authentication failures
for invalid or inactive accounts, and API errors do not expose stack traces or secret values.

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

Manual guide verification, availability, bookings, M-Pesa payments, request-and-response messaging,
completed-experience reviews, notifications, and audit history are not implemented yet. Their
routes and data models belong to later roadmap phases.

The API and web application have separate development and build commands.

## Public attraction map

`GET /api/v1/attractions/map?page=1&pageSize=100` returns a bounded page of public map locations. Each item includes a `location` object with a `locationType` of `VERIFIED_ENTRANCE` or `GENERAL_ATTRACTION_POINT`, plus its published attraction and active category. Verified entrances include their identifier, display name, validated coordinates and safe visitor access notes. If an attraction has any verified entrances, those are its map destinations and its general point is suppressed. Otherwise an active, sourced general point may be returned with an explicit approximate label, coordinates and public source URL, publisher and checked date. Draft/archived attractions, inactive categories, unverified entrances, and inactive general points are omitted. `pageSize` is limited to 100. Public responses do not include review notes, reviewer identities, or internal supported-fact lists.

Published attraction detail responses include a `mapLocations` array using the same discriminated public location objects and retain the safe `entrances` array for compatibility. Attractions without any mapped points remain available through ordinary text discovery. The frontend lazily loads Leaflet for map views and attraction details; map markers and the accessible attraction list link to existing NaiTour detail pages. Verified entrance markers are distinct from general attraction points, which are labelled “Approximate attraction location – entrance not confirmed.”

The **Near Me** action requests browser geolocation only after an explicit user action. Coordinates remain in frontend memory and are not sent to the NaiTour API or persisted. Visitors can filter by 5 km, 10 km, 25 km, 50 km, or all distances; the first Near Me result defaults to 25 km. Distances use Haversine calculations from the visitor location to each attraction's nearest verified entrance and are straight-line distances, not road distances. If only a general point exists, that point is used and identified as approximate. Changing the radius does not request geolocation again; “All distances” removes the radius limit while keeping nearest-first order. Permission denial, unavailable geolocation, and timeout states leave normal map browsing available.

Directions open an external OpenStreetMap link. Before a visitor's current coordinates are included in that external link, the interface asks for separate confirmation. The map does not use paid routing, geocoding, or other external APIs. OpenStreetMap tile attribution is displayed in the map; the public tile service must not be bulk-downloaded or treated as unrestricted production capacity.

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
