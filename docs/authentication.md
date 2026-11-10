# Phase 2 database and authentication

## Local database configuration

Copy the root `.env.example` to `apps/api/.env`. Keep the real `DATABASE_URL` and `JWT_SECRET`
there; both are backend-only and `.env` files are ignored by Git. The API checks that the JWT
secret is at least 32 characters. Do not add secrets to Vite variables or commit an environment
file.

The API package provides these database commands from the repository root:

| Command                     | Purpose                                                 |
| --------------------------- | ------------------------------------------------------- |
| `npm run db:check`          | Open a real PostgreSQL connection and run `SELECT 1`    |
| `npm run db:generate`       | Generate the Prisma Client from the schema              |
| `npm run db:migrate`        | Apply committed migrations with `prisma migrate deploy` |
| `npm run db:migrate:status` | Check migration status                                  |
| `npm run db:test:configure` | Create ignored `.env.test` from the local DB URL        |
| `npm run db:test:create`    | Create `naitour_test` if it does not exist              |
| `npm run db:test:migrate`   | Apply existing migrations to `naitour_test`             |
| `npm run db:test:status`    | Check the test database migration status                |
| `npm run admin:create`      | Interactively create the initial administrator          |
| `npm run test:api`          | Run API unit and mocked route tests                     |
| `npm run test:integration`  | Run database-backed tests only on `naitour_test`        |

The initial migration was generated from an empty PostgreSQL `public` schema after checking that
`naitour_dev` had no tables. It creates only the role enum and account/profile tables. It was
applied with `prisma migrate deploy`, which does not reset the database. Do not use `prisma migrate
reset` on this database.

For future development, create migration files and review their SQL before applying them. Prisma's
development migration command needs a separate shadow database; do not grant the application role
database-creation privileges merely for convenience. If a later migration requires a shadow
database, provision a separate local one with appropriately scoped permissions first.

## Phase 2 schema

- `User` stores a normalized unique email, bcrypt password hash, role, active flag, and timestamps.
- `TouristProfile` and `GuideProfile` are one-to-one with `User`, keyed by `userId` and deleted
  only when their account is deleted.
- `UserRole` is `TOURIST`, `GUIDE`, or `ADMIN`. Public registration accepts only the first two.
- Guide verification, services, availability, attractions, bookings, payments, messaging, reviews,
  notifications, and audit tables are intentionally deferred to their roadmap phases.

## Authentication behavior

- Registration normalizes email to lowercase and creates the role-appropriate profile in one
  database operation.
- Passwords require at least 12 characters and are limited to 72 UTF-8 bytes for bcrypt. The API
  stores a bcrypt hash using 12 rounds, never the submitted password.
- Login returns a signed HS256 access JWT with the configured issuer/audience and a 15-minute
  lifetime. Invalid login responses do not distinguish an unknown email from an incorrect
  password.
- Protected routes require a bearer token. The API verifies the token, then reads the user's
  current active state and role from PostgreSQL before authorizing the request.
- The browser keeps the token in React memory only. It is cleared on sign-out and page reload; there
  is no refresh-token or persistent browser-storage flow in this phase.
- Authentication endpoints use an in-memory rate limiter of 20 attempts per IP address per
  15-minute window. The counters reset when the API process restarts and are not shared across
  multiple instances. This is suitable for local development; production deployments with multiple
  API instances need a shared rate-limit store and correctly configured trusted proxies. Consider
  account-level throttling as an additional control. API responses and logs do not include
  passwords, hashes, JWTs, or connection strings.

## Initial administrator

Run `npm run admin:create` from an interactive local terminal after the migration is applied. The
command prompts for an email and a password that is not echoed, asks for password confirmation,
hashes the password, and creates the `ADMIN` row. It refuses to create another administrator once
one exists. No default credentials are stored in the repository or environment template.

## Verification

Run `npm run db:check` to verify a live PostgreSQL connection without printing the connection
string. `GET /health/ready` performs the same database-backed readiness check and returns only a
sanitized status. `GET /health` remains a process liveness check.

The authentication route tests use controlled in-memory Prisma mocks and do not connect to or
modify a database. For database-backed integration tests, run `npm run db:test:configure` once to
create ignored `apps/api/.env.test`. It derives `TEST_DATABASE_URL` from the local `DATABASE_URL`
by changing only the database name to `naitour_test`; the existing `.env` is not modified. The test
runner requires a loopback PostgreSQL host and the exact `naitour_test` database name, then passes
that URL only to its child process. Create the database with `npm run db:test:create`, apply
migrations with `npm run db:test:migrate`, and run `npm run test:integration`. These commands use
`prisma migrate deploy`, never reset the database, and reject a target other than `naitour_test`.
The integration suite deletes only rows for its own randomly generated test emails. Never run
database-backed tests against `naitour_dev`.
