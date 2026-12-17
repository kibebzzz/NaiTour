# NaiTour — Nairobi Tourist Companion and Guide Platform

**Final-year Computer Science project | United States International University–Africa**  
**Developer:** Keith Chege

NaiTour is a Nairobi-focused web application that brings tourist attraction and activity discovery, local tour-guide profiles, guide services, enquiries, and bookings into one platform. It provides separate workspaces for tourists, guides, and administrators, with an interactive map for location-based discovery.

## Project overview

Visitors can browse published attractions and activities, explore locations on a map, find verified guides, and discover their published services. Registered tourists can make enquiries and booking requests. Guides can manage their profiles, submit verification information, publish services for approval, and respond to requests. Administrators manage content, guide and service moderation, user accounts, and booking/payment oversight.

The project is implemented as a locally runnable academic prototype. Payment-state workflows can be demonstrated with a **local simulated provider**; no real funds are transferred.

## Main features

- **Tourism discovery:** Search and filter published Nairobi attractions and activities.
- **Interactive map:** Leaflet/OpenStreetMap markers, eligible entrance or general-location points, and permission-based **Near Me** distance filtering.
- **Guide discovery:** Public profiles of eligible verified local guides and their approved services.
- **Guide workspace:** Profile/application management, verification, service drafts, submission and review status.
- **Tourist–guide enquiries:** Structured enquiries, guide responses and controlled business-contact sharing.
- **Booking management:** Tourist booking requests, guide quotations, tourist acceptance and booking-state tracking.
- **Payment simulation:** Local mock-payment attempts and outcomes for demonstrating the booking lifecycle.
- **Administrator workspace:** Guide and service moderation, tourism-content management, user administration, audit information, and read-only booking/payment oversight.
- **Access control:** Role-based API authorization for `TOURIST`, `GUIDE`, and `ADMIN` accounts.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express, TypeScript, Zod |
| Database | PostgreSQL, Prisma ORM and migrations |
| Maps | Leaflet, React Leaflet, OpenStreetMap |
| Authentication | JWT access tokens, server-managed refresh sessions, bcrypt-based password hashing |
| Testing | API unit tests, frontend tests, guarded PostgreSQL integration tests |

## Architecture

```text
Tourist / Guide / Administrator
            |
            v
React + TypeScript web application (apps/web)
            |
            | HTTP / JSON via /api/v1
            v
Node.js + Express REST API (apps/api)
  | Authentication, role checks and validation
  | Business services and administrator operations
  | Private guide-media access
            |
            v
Prisma ORM --> PostgreSQL

Browser map --> Leaflet / OpenStreetMap tiles
```

The browser does not connect directly to PostgreSQL. The Express API validates requests and applies authorization before reading or updating data through Prisma. Private guide-verification files are handled separately from public website assets.

## Repository structure

```text
NaiTour/
├── apps/
│   ├── api/                  # Express API, Prisma schema/migrations, tests
│   └── web/                  # React application and frontend tests
├── packages/
│   └── shared/               # Shared types and application contracts
├── docs/                     # API and project documentation
├── tools/local/              # Local development/demo utilities
├── package.json              # npm workspace scripts
└── README.md
```

## Requirements

- **Node.js 20.19.0 or newer** and npm (the project was developed with Node.js 24.11.0).
- A locally running **PostgreSQL** server (PostgreSQL 18 was used in development).
- Git and a modern web browser.

## Local setup and running the project

### 1. Clone and install

```powershell
git clone https://github.com/kibebzzz/NaiTour.git
cd NaiTour
npm.cmd ci
```

### 2. Configure PostgreSQL and the API environment

Create a local PostgreSQL development database named `naitour_dev` (or use the development database name configured for your environment).

The API reads local configuration from `apps/api/.env`. Set the development database connection and the other required settings according to the validation schema at [`apps/api/src/config/env.ts`](apps/api/src/config/env.ts). The important local settings include:

```dotenv
# Example placeholders only — do not commit an actual .env file
NODE_ENV=development
API_PORT=3000
WEB_ORIGIN=http://localhost:5173
DATABASE_URL=postgresql://YOUR_USER:YOUR_PASSWORD@127.0.0.1:5432/naitour_dev
```

Other settings required by the application's environment schema must also be provided locally. **Never commit real passwords, session secrets, database connection strings, `.env` files, or private guide evidence.**

### 3. Apply database migrations and generate Prisma Client

From the repository root:

```powershell
cd apps/api
npx prisma migrate deploy
npx prisma generate
cd ../..
```

The Prisma schema is at [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma), with migration history under `apps/api/prisma/migrations/`. Run migrations against the **development** database only; never point a development command at a production or unrelated database.

### 4. Start the backend and frontend

In **Terminal 1**, from the repository root:

```powershell
npm.cmd run dev:api
```

The API runs locally on port **3000** by default.

In **Terminal 2**, from the same repository root:

```powershell
npm.cmd run dev:web
```

Open **http://localhost:5173** in the browser. The Vite development server forwards `/api` requests to the local Express backend.

The site supports public browsing; protected tourist, guide and administrator screens require an account with the corresponding role. Administrator account creation is a separate controlled setup process rather than public registration.

## Database and backend statistics

NaiTour uses PostgreSQL to store application records, including users, guide profiles and verification history, attractions and activities, services, enquiries, bookings, payment attempts and events, and administrative audit records. Prisma defines the relational models and database access patterns.

### Administrator statistics endpoint

```http
GET /api/v1/admin/overview
```

**Access:** An authenticated, currently authorized `ADMIN` account.

**How it works:** The administrator frontend requests the overview from the Express API. The backend applies authentication and administrator authorization, then uses database-backed queries through Prisma to compute the overview values from stored records. The API returns the resulting JSON to the dashboard, which displays those values. They are **not static figures hard-coded in the frontend**.

### How to verify the statistics in a demonstration

1. Sign in as an authorized administrator and open the NaiTour ADMIN overview.
2. In the browser's **Network** panel, inspect the response to `GET /api/v1/admin/overview`. Do not expose authentication headers or tokens.
3. In the backend source, inspect the ADMIN overview route/service and its Prisma data-access logic.
4. In pgAdmin, inspect the relevant records in the configured development database and execute a **read-only** count/query corresponding to the selected dashboard statistic. Use [`schema.prisma`](apps/api/prisma/schema.prisma) to confirm the exact mapped table and column names.
5. Compare the query result, API response, and displayed dashboard value.

Counts depend on the current development database and may change as records are created or updated.

For further API details, see [`docs/api.md`](docs/api.md).

## Testing and quality checks

From the repository root, the following npm scripts exercise the application:

```powershell
npm.cmd run test:api
npm.cmd run test:web
npm.cmd run test:integration
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run format:check
npm.cmd run build
```

The database integration runner is designed for a separate, guarded `naitour_test` database. Configure and verify that test connection before running integration tests; **do not run them against `naitour_dev`**.

## Local payment demonstration

NaiTour includes a developer-only mock payment console at `tools/local/mock-payment-demo.ts`. It runs the application API with local simulated-payment support and safety restrictions. The console is intended for synthetic tourist/guide accounts and a local development database; it is not a live payment gateway.

The corresponding workspace command is:

```powershell
$env:NODE_ENV = "development"
npm.cmd run dev:api:mock-demo
```

Stop the normal API process before running this alternative launcher, because both use the same API port. The demo console additionally checks database/host safety conditions and may refuse to run if those conditions are not met. Payments are initiated in the tourist interface; simulated results are processed by the local demo workflow.

## Security and privacy considerations

- Do not publish `.env` files, credentials, JWTs, refresh tokens, real identity documents, or private uploaded media.
- Use synthetic accounts and sample records for public demonstrations.
- Backend role and ownership checks protect private tourist, guide and administrator operations.
- Guide identity documents and pending media are not intended to be served as public static files.
- Browser location access is permission-based.
- Local simulated payments **do not transfer real money**.

## Project context

Developed as a final-year Computer Science project at **United States International University–Africa (USIU–Africa)**. NaiTour focuses on bringing Nairobi tourism discovery and local guide interactions together in an integrated web platform.
