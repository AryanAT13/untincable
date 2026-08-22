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
| `CLOUDINARY_CLOUD_NAME` | photos | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | photos | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | photos | Cloudinary API secret — never leaves the server |
| `BREVO_API_KEY` | email | Brevo API key; without it messages are logged rather than sent |
| `MAIL_FROM_EMAIL` | email | Sender address, verified in Brevo |
| `MAIL_FROM_NAME` | no | Sender display name |
| `APP_URL` | no | Base URL for links inside emails |
| `EMAIL_WORKER_INTERVAL_MS` | no | Queue drain interval, default `15000` |
| `EMAIL_BATCH_SIZE` | no | Messages claimed per pass, default `20` |
| `EMAIL_MAX_ATTEMPTS` | no | Attempts before a message is dead-lettered, default `5` |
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
   - **Instance type**: Free
   - **Health check path**: `/health`
   - **Build command**:
     ```
     npx --yes pnpm@9.15.9 install --frozen-lockfile && npx --yes pnpm@9.15.9 --filter api build && npx --yes pnpm@9.15.9 --filter api exec prisma migrate deploy
     ```
   - **Start command**: `node apps/api/dist/index.js`
4. Add environment variables:

   | Key | Value |
   | --- | --- |
   | `NODE_VERSION` | `22` |
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | the Neon pooled connection string |
   | `JWT_SECRET` | 48+ random characters (`openssl rand -base64 48`) |
   | `CORS_ORIGINS` | the Vercel URL — set this after step 3 and redeploy |
   | `DB_POOL_MAX` | `5` |

5. Deploy, then confirm `https://<service>.onrender.com/health` returns
   `{"status":"ok","database":"up","revision":"<commit>"}`.

**Why the build command calls pnpm through `npx`.** Render's Node image ships a Corepack
whose bundled signing keys reject current pnpm releases, so `corepack enable` fails with
`Cannot find matching keyid`. The `packageManager` field in `package.json` also makes
Corepack intercept `pnpm` even after `npm install -g pnpm`, so installing it globally does
not help either. `npx --yes pnpm@9.15.9` resolves the binary straight from the registry and
never consults Corepack. Nothing needs pnpm at runtime, because the start command runs
plain `node` against the compiled output.

**Node version matters.** Prisma 7 requires `^20.19 || ^22.12 || >=24`. Pinning a bare
major (`22`) tracks the latest 22.x; pinning `22.11.0` fails at `prisma generate`.

Render's free instances sleep after 15 minutes of inactivity and take roughly 50 seconds to
wake, which reads as a broken application to anyone opening the link cold. Keep the service
warm with a free scheduler such as [cron-job.org](https://cron-job.org) requesting `/health`
every 10 minutes. Note that this consumes roughly 730 of the 750 free instance-hours a
month, which is why the API runs as a single service with its email queue in-process rather
than as a separate worker.

### 3. Configure photo storage

1. Sign up at [cloudinary.com](https://cloudinary.com) — the free tier is ample.
2. On the dashboard, copy **Cloud name**, **API key** and **API secret**.
3. Add them to `apps/api/.env` locally, and as `CLOUDINARY_CLOUD_NAME`,
   `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` on Render.

Photo upload is optional. Without these variables the application runs normally and the
photo endpoints answer `503 PHOTOS_UNCONFIGURED`, so everything else can be reviewed
without an account.

The secret is only ever used server-side to sign an upload and to read back what landed.
The browser receives a signature, a timestamp and a pre-assigned public id — never the
secret.

### 4. Configure email

1. Sign up at [brevo.com](https://www.brevo.com) — the free tier allows 300 messages a day.
2. Under **Senders, Domains & Dedicated IPs**, add and confirm a sender address. Verifying a
   whole domain is better for deliverability but needs DNS access; a confirmed single
   address is enough to send.
3. Under **SMTP & API → API keys**, create a key.
4. Add `BREVO_API_KEY`, `MAIL_FROM_EMAIL` and `APP_URL` to `apps/api/.env` and to Render.

Without a key the application still queues every message and records it; the driver writes
it to the server log instead of sending. The admin **Email log** page shows which driver is
active, so this is never ambiguous.

Sending from a free mailbox rather than an owned domain means messages may be filtered by
Gmail and Yahoo. This is why the delivery log exists: it records the provider's message id
and any error, so a message that was accepted and then filtered is visibly different from
one that failed to send.

### 5. Deploy the frontend to Vercel

1. At [vercel.com](https://vercel.com), import the same repository.
2. Set **Root Directory** to `apps/web`.
3. Add `NEXT_PUBLIC_API_URL` with the Render URL, no trailing slash — for example
   `https://smt-api.onrender.com`.
4. Deploy. Vercel gives the project a URL such as `https://smt-web.vercel.app`.
5. Back on Render, set `CORS_ORIGINS` to that Vercel URL and redeploy the API. Until this
   is done the browser blocks every request, and the login page fails with a network error
   even though the API is healthy.

The two services reference each other, so the order is: deploy the API, deploy the web app
pointing at it, then tell the API which origin to trust.

### 6. Seed the deployed database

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
| `POST` | `/api/v1/complaints/:id/photos/signature` | bearer | Signed parameters for a direct Cloudinary upload |
| `POST` | `/api/v1/complaints/:id/photos` | bearer | Attach an uploaded photo after verifying it |
| `GET` | `/api/v1/notices` | bearer | Read the notice board; important notices pinned first |
| `POST` | `/api/v1/notices` | admin | Publish a notice |
| `PATCH` | `/api/v1/notices/:id` | admin | Edit a notice |
| `DELETE` | `/api/v1/notices/:id` | admin | Remove a notice |
| `GET` | `/api/v1/settings` | bearer | Society name, timezone and SLA thresholds |
| `PATCH` | `/api/v1/settings` | admin | Update the society configuration |
| `GET` | `/api/v1/notifications/emails` | admin | The email delivery log with attempts and errors |
| `POST` | `/api/v1/notifications/emails/drain` | admin | Process the email queue immediately |
| `PATCH` | `/api/v1/notifications/preferences` | bearer | Choose which emails to receive |
| `GET` | `/api/v1/dashboard` | admin | Counts, aging, resolution times and recurring problem areas |
| `GET` | `/api/v1/dashboard/related/:id` | bearer | Complaints that look like the same recurring problem |

Registration always creates a `RESIDENT`; administrators come from the seed script, so the
endpoint cannot be used for privilege escalation.

Complaint listing accepts `status`, `category`, `overdue`, `from`, `to`, `page` and
`pageSize`. Filters combine as `AND` terms rather than merged keys, so asking for overdue
resolved complaints truthfully returns nothing instead of a contradiction. The admin queue
is ordered escalated-first then by deadline ascending, which puts the most overdue work on
top and needs no scoring function — a higher priority already produces a shorter deadline.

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
| `ComplaintPhoto` | Cloudinary references with dimensions and byte size, one row per attached image |
| `Notice` | Notice board entries, with `isImportant` for pinning and email fan-out |
| `Settings` | Single row: society name, timezone, per-priority overdue thresholds, recurrence window |
| `EmailLog` | One row per queued message, with attempts, provider message id and last error |

Notable constraints and indexes:

- `Complaint.code` — a human-readable sequential number for referring to a complaint.
- `(status, dueAt)` — serves the derived overdue predicate and the admin queue.
- `(tower, category, createdAt)` — serves recurrence lookups.
- `ComplaintEvent.(complaintId, createdAt)` — serves the timeline.
- `EmailLog.dedupeKey` unique — makes queue retries exactly-once.

## Testing

```bash
pnpm --filter api prisma:deploy:test   # after any schema change
pnpm test
```

Integration tests run against a real PostgreSQL database through `app.inject()`, so routing,
validation, authorization and serialization are all exercised. CI additionally typechecks
and lints both applications against a PostgreSQL 17 service container.

Applying migrations is a separate, deliberate command rather than a `pretest` hook, so a
test run never depends on Prisma's schema engine being able to reach the database.

## Troubleshooting

**`prisma migrate deploy` fails with `P1001: Can't reach database server` while the
application itself connects normally.**

Neon publishes both A and AAAA records. On a network with a global IPv6 address but no
working IPv6 route — mobile hotspots are the usual culprit — the operating system prefers
IPv6 and the connection times out. The application survives this because Node implements
Happy Eyeballs and falls back to IPv4; Prisma's schema engine does not, so migrations fail
while queries succeed.

Confirm with:

```bash
node -e "require('dns').resolve6('<your-neon-host>', (e,a) => console.log(e ?? a))"
```

Then run migrations from a network with working IPv6, or disable IPv6 on the interface.
Hosting platforms are unaffected, so this never blocks a deployment — only local migrations.

**The build fails on Render with `Cannot find matching keyid` or `ELIFECYCLE exit code 1`.**

See the note under [Deploy the API to Render](#2-deploy-the-api-to-render): call pnpm
through `npx --yes pnpm@9.15.9`, and make sure `NODE_VERSION` is `22` and not a patch below
22.12, which Prisma 7 rejects.
