# Society Maintenance Tracker

A maintenance-complaint platform for an apartment society. Residents raise complaints with
photos and follow their progress; administrators triage them through a recorded status
lifecycle, set priorities, publish notices and monitor overdue work.

| | |
| --- | --- |
| Live application | _added in Phase 1 deployment_ |
| API base URL | _added in Phase 1 deployment_ |
| API reference (Swagger UI) | `<API base URL>/docs` |

## Documentation

| Document | Contents |
| --- | --- |
| [docs/DESIGN.md](docs/DESIGN.md) | System design write-up: history model, overdue detection, photo handling, notification flow |
| [docs/DOMAIN.md](docs/DOMAIN.md) | Domain model, status transition table, event catalogue, entity relationships |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture decision records, specification interpretations, and what is deliberately out of scope |

## Architecture

```
   Browser
      │
      │  HTTPS, Authorization: Bearer <JWT>
      v
┌──────────────┐         ┌──────────────────┐         ┌────────────────┐
│  Next.js     │────────>│  Fastify API     │────────>│  PostgreSQL    │
│  (Vercel)    │         │  (Render)        │         │  (Neon)        │
└──────────────┘         └──────────────────┘         └────────────────┘
                                │      │
                                │      └──> Cloudinary   (photo storage)
                                └─────────> Brevo        (transactional email)
```

The frontend consumes only the public REST API; it holds no database credentials and takes
no server-side shortcuts. The API's business logic lives in `apps/api/src/modules/*` and
depends on Fastify solely at the route boundary.

### Technology choices

| Layer | Choice | Reason |
| --- | --- | --- |
| Frontend | Next.js 16, React 19, Tailwind CSS 4 | Mobile-first — residents report faults from a phone |
| API | Fastify 5, TypeScript, Zod | Route schemas are Zod objects, so request validation and the OpenAPI document come from one definition and cannot drift |
| Database | PostgreSQL 17 via Prisma 7 | `schema.prisma` doubles as the schema documentation; trigram similarity is available in-database for recurrence detection |
| Auth | JWT bearer tokens, bcrypt | Frontend and API sit on different domains, so session cookies would be third-party cookies ([ADR-005](docs/DECISIONS.md)) |
| Photos | Cloudinary, signed direct upload | Free-tier hosts have ephemeral disks ([ADR-008](docs/DECISIONS.md)) |
| Email | Brevo, queued through the database | Delivery is guaranteed to be attempted and is visible to the admin ([ADR-006](docs/DECISIONS.md)) |

## Repository layout

```
apps/
  api/                  Fastify REST API
    prisma/             Schema, migrations, seed script
    src/
      modules/          One folder per feature: routes, schemas, service
      lib/              Errors, auth guards, shared Zod schemas
      app.ts            Application factory, shared by the server and the tests
      index.ts          Server entry point
    tests/              Integration tests driven through app.inject()
  web/                  Next.js frontend
    app/                Routes
    components/         UI primitives and the authenticated shell
    lib/                API client and auth context
docs/                   Design documentation
.github/workflows/      CI
render.yaml             Render blueprint for the API
```

## Running locally

### Prerequisites

- Node.js 20 or newer
- pnpm 9 (`corepack enable && corepack prepare pnpm@9.15.9 --activate`)
- A PostgreSQL database. A free Neon project is the quickest route and is what the
  deployment uses; see [Provisioning the database](#1-provision-the-database).

### Steps

```bash
pnpm install

cp apps/api/.env.example apps/api/.env      # then fill in DATABASE_URL and JWT_SECRET
cp apps/web/.env.example apps/web/.env.local

pnpm --filter api exec prisma migrate deploy
pnpm --filter api seed

pnpm dev
```

The API listens on `http://localhost:4000` (Swagger UI at `/docs`) and the frontend on
`http://localhost:3000`.

Seeded accounts, all sharing the password from `SEED_PASSWORD`:

| Email | Role |
| --- | --- |
| `admin@society.test` | Administrator |
| `resident@society.test` | Resident, flat B-402 |
| `resident2@society.test` | Resident, flat A-104 |

### Commands

| Command | Effect |
| --- | --- |
| `pnpm dev` | Runs the API and frontend together |
| `pnpm typecheck` | Typechecks both applications |
| `pnpm lint` | Lints both applications |
| `pnpm test` | Runs the API integration tests against `TEST_DATABASE_URL` |
| `pnpm --filter api exec prisma migrate dev` | Creates and applies a migration after a schema change |
| `pnpm --filter api seed` | Inserts the settings row and the demo accounts |

Tests truncate every table, so `TEST_DATABASE_URL` must point at a database that holds
nothing you care about — never the same one as `DATABASE_URL`.

## Environment variables

### `apps/api/.env`

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string, including `?sslmode=verify-full` for Neon |
| `TEST_DATABASE_URL` | tests only | Separate database for the test suite |
| `JWT_SECRET` | yes | Token signing key, at least 32 characters |
| `JWT_EXPIRES_IN` | no | Token lifetime, default `7d` |
| `CORS_ORIGINS` | yes | Comma-separated browser origins permitted to call the API |
| `PORT` | no | Listen port, default `4000` |
| `NODE_ENV` | no | `development`, `test` or `production` |
| `LOG_LEVEL` | no | Pino level, default `info` |
| `DB_POOL_MAX` | no | Connection pool ceiling, default `5` — Neon's free tier is connection-limited |
| `SEED_PASSWORD` | no | Password assigned to seeded accounts |

### `apps/web/.env.local`

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | yes | API base URL, no trailing slash |

The API validates its configuration with Zod at startup and exits with a per-variable
explanation if anything is missing, rather than failing later on the first request.

## Deployment

Everything runs on free tiers: Neon, Render, Vercel, Cloudinary and Brevo.

### 1. Provision the database

1. Sign up at [neon.com](https://neon.com) and create a project — region `AWS ap-south-1`
   (Mumbai) or whichever is nearest.
2. On the project dashboard, open **Connect**, choose the **pooled** connection string,
   and copy it. It looks like
   `postgresql://user:pass@ep-xxx-pooler.ap-south-1.aws.neon.tech/neondb?sslmode=require`.
3. In the **SQL Editor**, create the test database: `CREATE DATABASE smt_test;`
   Then copy the same connection string and replace `/neondb` with `/smt_test` to form
   `TEST_DATABASE_URL`.

### 2. Deploy the API to Render

1. Push this repository to GitHub.
2. At [render.com](https://render.com), choose **New → Web Service** and connect the repo.
3. Configure:
   - **Language**: Node
   - **Region**: Singapore
   - **Build command**: `pnpm install --frozen-lockfile && pnpm --filter api build && pnpm --filter api prisma:deploy`
   - **Start command**: `pnpm --filter api start`
   - **Health check path**: `/health`
   - **Instance type**: Free
4. Add environment variables: `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`,
   `NODE_ENV=production`, `NODE_VERSION=22.11.0`.
5. Deploy, then confirm `https://<service>.onrender.com/health` returns
   `{"status":"ok","database":"up"}`.

Render's free instances sleep after 15 minutes of inactivity and take roughly 50 seconds to
wake. Keep the service warm with a free scheduler such as
[cron-job.org](https://cron-job.org) pinging `/health` every 10 minutes.

### 3. Deploy the frontend to Vercel

1. At [vercel.com](https://vercel.com), import the same repository.
2. Set **Root Directory** to `apps/web`.
3. Add `NEXT_PUBLIC_API_URL` with the Render URL, no trailing slash.
4. Deploy, then set `CORS_ORIGINS` on Render to the resulting Vercel URL and redeploy the
   API so the browser is allowed to call it.

### 4. Seed the deployed database

```bash
DATABASE_URL="<neon pooled url>" JWT_SECRET="<any 32+ chars>" pnpm --filter api seed
```

## API reference

The OpenAPI document is generated from the same Zod schemas that validate requests, and
is browsable at `/docs`. The raw document is at `/docs/json`.

### Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | — | Liveness and database connectivity |
| `POST` | `/api/v1/auth/register` | — | Create a resident account, returns a token |
| `POST` | `/api/v1/auth/login` | — | Exchange credentials for a token |
| `GET` | `/api/v1/auth/me` | bearer | The authenticated user |
| `POST` | `/api/v1/complaints` | bearer | Raise a complaint; set `followUpOfId` to link a recurrence |
| `GET` | `/api/v1/complaints` | bearer | List complaints — own for a resident, all for an admin, filterable by status, category and date |
| `GET` | `/api/v1/complaints/:id` | bearer | One complaint with its full event history |
| `PATCH` | `/api/v1/complaints/:id/status` | admin | Change status through a permitted transition |
| `PATCH` | `/api/v1/complaints/:id/priority` | admin | Change priority and recompute the deadline |
| `POST` | `/api/v1/complaints/:id/notes` | admin | Append a note without changing state |
| `POST` | `/api/v1/complaints/:id/escalate` | admin | Flag the complaint for attention |

Registration always creates a `RESIDENT`; administrators come from the seed script, so the
endpoint cannot be used for privilege escalation.

Status changes are checked against a declarative transition table
([`lifecycle.ts`](apps/api/src/modules/complaints/lifecycle.ts)). A rejected transition
returns `409` naming the permitted targets, and a resolved complaint returns `409` carrying
the follow-up route — the only legitimate way to record a recurrence. A resident requesting
another resident's complaint receives `404`, not `403`, so identifiers cannot be probed.

### Error format

Every failure returns the same envelope, so clients need one error path:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request body or query string is invalid",
    "details": [{ "field": "password", "message": "Password must be at least 8 characters" }]
  }
}
```

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Request failed schema validation |
| 401 | `UNAUTHORIZED` | Missing, expired or invalid token |
| 403 | `FORBIDDEN` | Authenticated but not permitted |
| 404 | `NOT_FOUND` | No such route or resource |
| 409 | `CONFLICT` | Violates a domain rule, such as a disallowed status transition |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Unexpected failure; details are logged, never returned |

## Database schema

The authoritative definition is [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma).

| Model | Purpose |
| --- | --- |
| `User` | Residents and administrators, with flat details, verification state and notification preferences |
| `Complaint` | A reported fault: category, status, priority, flat, `dueAt` deadline, optional link to the complaint it follows up on |
| `ComplaintEvent` | Append-only history — every status change, priority change, note, photo and escalation, with actor and timestamp |
| `ComplaintPhoto` | Cloudinary references with dimensions and byte size |
| `Notice` | Notice board entries, with `isImportant` for pinning and email fan-out |
| `Settings` | Single row: society name, timezone, per-priority overdue thresholds, recurrence window |
| `EmailLog` | Queued and sent email, with attempts, provider message id and last error |

Notable constraints and indexes:

- `Complaint.code` — a human-readable sequential number for referring to a complaint.
- `(status, dueAt)` — serves the derived overdue predicate and the admin queue.
- `(tower, category, createdAt)` — serves recurrence lookups.
- `ComplaintEvent.(complaintId, createdAt)` — serves the timeline.
- `EmailLog.dedupeKey` unique — makes queue retries exactly-once.

## Testing

```bash
pnpm test
```

Integration tests run against a real PostgreSQL database through `app.inject()`, so routing,
validation, authorization and serialization are all exercised. CI additionally typechecks
and lints both applications against a PostgreSQL 17 service container.
