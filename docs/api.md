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

All `/api/v1/admin/categories`, `/api/v1/admin/attractions`, and `/api/v1/admin/activities`
management routes require an authenticated `ADMIN` account. Category deactivation hides it and its
associated tourism content from public discovery; content is retained with a `DRAFT`, `PUBLISHED`,
or `ARCHIVED` state. Duplicate unique slugs return a sanitized `409 CONFLICT` response. These are
API capabilities only; a full administration dashboard is not implemented.

## Planned endpoints and functionality

Manual guide verification, availability, bookings, M-Pesa payments, request-and-response messaging,
completed-experience reviews, notifications, and audit history are not implemented yet. Their
routes and data models belong to later roadmap phases.

The API and web application have separate development and build commands.
