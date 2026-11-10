# NaiTour architecture (Phase 1 foundation)

## Deployable applications

- `apps/web` is the React, TypeScript, Vite, and Tailwind CSS browser application.
- `apps/api` is the independently runnable Express and TypeScript REST API.
- `packages/shared` contains contracts that can be consumed by both applications.
- The web application calls the API over HTTP. The API will own authorization, business rules,
  persistence, and integrations. They can be built and deployed independently.

Use npm workspaces and the repository's existing Git checkout. PostgreSQL 18 is the planned
database. Prisma, authentication flows, domain models, and external providers are intentionally
outside this foundation phase.

## Configuration and secrets

Copy `.env.example` to `.env` for local API work and replace its placeholders with local-only
values. `.env` files are ignored by Git. Never put real credentials in frontend variables, source
control, logs, or documentation. `VITE_*` variables are compiled into browser assets and are
public. Provider credentials belong only in the API environment or a production secrets manager.

The API validates required configuration at startup. The database URL template names the planned
`naitour_dev` database and a dedicated `naitour_app` role; create that least-privilege role and
configure its local password before using the database in a later phase.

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
