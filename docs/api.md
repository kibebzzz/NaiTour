# NaiTour API conventions

The initial API is an independently runnable Express service. Its health endpoint is
`GET /health`. Domain routes will be introduced in later phases, under `/api/v1`.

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

## Initial endpoints

| Method | Path      | Purpose                            |
| ------ | --------- | ---------------------------------- |
| GET    | `/health` | Liveness check for the API process |

The API and web application have separate development and build commands. No database schema,
authentication endpoints, or provider credentials are configured in this phase.
