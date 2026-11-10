# NaiTour API conventions

The API is an independently runnable Express service. It currently provides health checks and
Phase 2 authentication and profile routes under `/api/v1`. Tourism, verification, booking, payment,
messaging, review, notification, and audit endpoints are planned for later phases.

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

| Method | Path                    | Purpose                                      |
| ------ | ----------------------- | -------------------------------------------- |
| GET    | `/health`               | Liveness check for the API process           |
| GET    | `/health/ready`         | Readiness check including a PostgreSQL query |
| POST   | `/api/v1/auth/register` | Create a tourist or guide account            |
| POST   | `/api/v1/auth/login`    | Verify credentials and issue an access JWT   |
| GET    | `/api/v1/auth/me`       | Return the authenticated user's account      |
| GET    | `/api/v1/profile`       | Read the caller's own profile                |
| PATCH  | `/api/v1/profile`       | Update the caller's own profile              |
| GET    | `/api/v1/admin/status`  | Verify administrator authorization           |

Registration accepts `TOURIST` and `GUIDE` roles only. Create the first administrator with the
interactive `npm run admin:create` command; administrator credentials cannot be submitted through
public registration.

Protected requests use `Authorization: Bearer <access-token>`. Access tokens expire after 15
minutes. The API returns safe user/profile fields and never returns password hashes. The frontend
keeps the token in memory and does not persist it in browser storage.

Profile reads and updates are scoped to the authenticated account. The administrator status route
requires an authenticated `ADMIN` account. All endpoints return generic authentication failures
for invalid or inactive accounts, and API errors do not expose stack traces or secret values.

## Planned endpoints and functionality

Discovery of attractions and activities, manual guide verification, availability, bookings, M-Pesa
payments, request-and-response messaging, completed-experience reviews, notifications, and audit
history are not implemented yet. Their routes and data models belong to later roadmap phases.

The API and web application have separate development and build commands.
