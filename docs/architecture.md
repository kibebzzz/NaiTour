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
