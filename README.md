# Society Maintenance Tracker

A maintenance-complaint system for an apartment society. Residents raise complaints with
photos and follow their progress; administrators triage them through a recorded status
lifecycle, publish notices, and see where work is running late.

| | |
| --- | --- |
| Application | <https://untincable-web.vercel.app> |
| API | <https://untincable.onrender.com> |
| API reference | <https://untincable.onrender.com/docs> |

**Demo accounts** — password `Password123!` for all of them. The login page has one-click
buttons for the first two.

| Account | Role |
| --- | --- |
| `admin@society.test` | Administrator |
| `resident@society.test` | Resident, flat B-402, several complaints including a recurrence |
| `meera@society.test` | Resident awaiting flat confirmation |

> The API runs on Render's free tier, which sleeps after 15 minutes idle. The first request
> after that takes roughly 50 seconds; everything after is immediate. Opening
> `/health` first is the quickest way to wake it.

## What to look at first

The database is seeded with eight weeks of history, so every screen has real data.

1. **Sign in as the administrator.** The queue is ordered by resolution deadline, so the
   most overdue work is at the top, with flagged complaints above that. Each row states how
   many days it is overdue.
2. **Open complaint #3** (the B-block lift doors). The history is the full audit trail:
   priority change, escalation, status changes, each with actor, timestamp and note. The
   sidebar shows "possibly the same problem" — the recurrence signal.
3. **Try to reopen a resolved complaint.** Complaint #1 is resolved, so its controls are
   replaced by an explanation: resolved is terminal, and a recurrence is filed as a linked
   follow-up. The API returns `409` with the follow-up route.
4. **Dashboard.** Counts by status and category, the overdue total, how long open work has
   been waiting, resolution times, and towers reporting the same category repeatedly.
5. **Email log.** Every message the system queued, with attempts, the provider's message id
   and any error. This is how email delivery can be verified without inbox access.
6. **Sign in as the resident** to see the same complaints from the other side, and raise one
   with a photo.

## Architecture

```
   Browser
      │  HTTPS, Authorization: Bearer <JWT>
      v
┌──────────────┐        ┌──────────────────┐        ┌────────────────┐
│  Next.js     │───────>│  Fastify API     │───────>│  PostgreSQL    │
│  (Vercel)    │        │  (Render)        │        │  (Neon)        │
└──────────────┘        └──────────────────┘        └────────────────┘
                            │       │
                            │       └──> Cloudinary  (photo storage)
                            └──────────> Brevo       (transactional email)
```

The frontend holds no database credentials and consumes only the public REST API. Business
logic lives in `apps/api/src/modules/*` and touches Fastify only at the route boundary.

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | Next.js 16, React 19, Tailwind 4 | Mobile-first; residents report faults from a phone |
| API | Fastify 5, TypeScript, Zod | Route schemas are Zod objects, so validation and the OpenAPI document come from one definition and cannot drift |
| Database | PostgreSQL 17, Prisma 7 | `schema.prisma` doubles as schema documentation |
| Auth | JWT bearer, bcrypt | Frontend and API are on different domains, so session cookies would be third-party cookies — blocked by Safari ([ADR-005](docs/DECISIONS.md)) |
| Photos | Cloudinary, signed direct upload | Free-tier hosts have ephemeral disks; image bytes never touch the API ([ADR-008](docs/DECISIONS.md)) |
| Email | Brevo, queued in the database | Delivery is guaranteed to be attempted, and visible to the administrator ([ADR-006](docs/DECISIONS.md)) |

## Design

The full write-up is [docs/DESIGN.md](docs/DESIGN.md). In short:

**Complaint history** is an append-only `ComplaintEvent` table covering status changes,
priority changes, notes, photos, escalations and follow-up links — each with actor and
timestamp. The `status` and `priority` columns on `Complaint` are read caches written in the
same transaction; an invariant test asserts they always agree with the log. The lifecycle is
a declarative transition table, so an unlisted transition is rejected rather than
accidentally allowed. `RESOLVED` is terminal.

**Overdue** stores the deadline and derives the breach. `dueAt` is computed from the
threshold for the complaint's priority; overdue is `status <> 'RESOLVED' AND now() > dueAt`.
Nothing stores an `isOverdue` flag, so nothing goes stale when a threshold is edited, and no
scheduled job is needed. Changing priority recomputes the deadline from the date the
complaint was raised, so a deadline cannot be pushed back by re-prioritising.

**Photos** upload directly to Cloudinary against a signature that names a server-assigned
public id, so a client cannot choose where its image lands. The signature covers an incoming
transformation, which strips EXIF *before the asset is stored* — verified against a fixture
carrying GPS coordinates.

**Notifications** are queued by inserting a row in the same transaction as the change that
caused them. A drain loop claims a batch with `FOR UPDATE SKIP LOCKED`, leases it, sends,
and retries with exponential backoff before dead-lettering.

Architecture decision records, and the interpretations taken where the brief was ambiguous,
are in [docs/DECISIONS.md](docs/DECISIONS.md). The domain model, transition table and event
catalogue are in [docs/DOMAIN.md](docs/DOMAIN.md).

## Repository layout

```
apps/
  api/                  Fastify REST API
    prisma/             Schema, migrations, seed generator
    src/modules/        One folder per feature: routes, schemas, service
    src/lib/            Errors, auth guards, Cloudinary, shared schemas
    tests/              Integration tests driven through app.inject()
  web/                  Next.js frontend
docs/                   Design write-up, domain model, decision records
```

## Running locally

Requires Node 22.12 or newer, pnpm 9, and a PostgreSQL database.

```bash
pnpm install

cp apps/api/.env.example apps/api/.env        # fill in DATABASE_URL and JWT_SECRET
cp apps/web/.env.example apps/web/.env.local

pnpm --filter api exec prisma migrate deploy
pnpm --filter api seed

pnpm dev
```

The API listens on `http://localhost:4000` (reference at `/docs`), the frontend on
`http://localhost:3000`.

Cloudinary and Brevo credentials are optional. Without them the application runs normally:
the photo endpoints answer `503 PHOTOS_UNCONFIGURED`, and email is queued and written to the
server log rather than sent. The email log page names the active driver, so this is never
ambiguous.

| Command | Effect |
| --- | --- |
| `pnpm dev` | API and frontend together |
| `pnpm typecheck` / `pnpm lint` / `pnpm build` | Both applications |
| `pnpm test` | API integration tests |
| `pnpm --filter api seed` | Rebuild the demo society |
| `pnpm --filter api prisma:deploy:test` | Apply migrations to the test database |

## Environment variables

### `apps/api/.env`

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string, `?sslmode=verify-full` for Neon |
| `DIRECT_URL` | no | Unpooled connection, used only by migrations. Derived for Neon; set it for other providers |
| `JWT_SECRET` | yes | Token signing key, 32 characters or more |
| `CORS_ORIGINS` | yes | Comma-separated browser origins allowed to call the API |
| `TEST_DATABASE_URL` | tests | Separate database; the suite truncates every table |
| `JWT_EXPIRES_IN` | no | Token lifetime, default `7d` |
| `PORT` / `NODE_ENV` / `LOG_LEVEL` | no | Defaults `4000`, `development`, `info` |
| `DB_POOL_MAX` | no | Pool ceiling, default `5` — Neon's free tier is connection-limited |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | photos | Photo upload; the secret never leaves the server |
| `BREVO_API_KEY` | email | Without it, messages are logged rather than sent |
| `MAIL_FROM_EMAIL` | email | Sender address, verified in Brevo |
| `MAIL_FROM_NAME` | no | Sender display name |
| `APP_URL` | no | Base URL for links inside emails |
| `EMAIL_WORKER_INTERVAL_MS` / `EMAIL_BATCH_SIZE` / `EMAIL_MAX_ATTEMPTS` | no | Queue behaviour; defaults `15000`, `20`, `5` |
| `SEED_PASSWORD` | no | Password for seeded accounts |

### `apps/web/.env.local`

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | yes | API base URL, no trailing slash |
| `NEXT_PUBLIC_DEMO_MODE` | no | Set to `false` to hide the demo sign-in buttons |

The API validates its configuration with Zod at startup and exits with a per-variable
explanation rather than failing later on the first request.

## Deployment

Everything runs on free tiers: Neon, Render, Vercel, Cloudinary, Brevo.

**1. Database.** Create a Neon project, copy the pooled connection string, and create a
second database for tests (`CREATE DATABASE smt_test;`).

**2. API on Render.** New Web Service from this repository.

- Build: `npx --yes pnpm@9.15.9 install --frozen-lockfile && npx --yes pnpm@9.15.9 --filter api build && npx --yes pnpm@9.15.9 --filter api exec prisma migrate deploy`
- Start: `node apps/api/dist/index.js`
- Health check path: `/health`
- Variables: `NODE_VERSION=22`, `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`,
  `CORS_ORIGINS`, and the Cloudinary and Brevo keys.

pnpm is invoked through `npx` deliberately. Render's Node image ships a Corepack whose
signing keys reject current pnpm releases, and the `packageManager` field makes Corepack
intercept pnpm even when it is installed globally. `npx --yes pnpm@9.15.9` resolves the
binary from the registry instead. Nothing needs pnpm at runtime. `NODE_VERSION` must resolve
to 22.12 or newer, which Prisma 7 requires.

**3. Frontend on Vercel.** Import the repository, set root directory to `apps/web`, and add
`NEXT_PUBLIC_API_URL`. Then set `CORS_ORIGINS` on Render to the Vercel URL and redeploy —
until that is done the browser blocks every request even though the API is healthy.

**4. Seed.** `DATABASE_URL="…" JWT_SECRET="…" pnpm --filter api seed`

Render's free instances sleep after 15 minutes. A scheduler requesting `/health` every 10
minutes keeps the service warm, which costs roughly 730 of the 750 free instance-hours a
month — the reason the API runs as one service with its email queue in-process rather than as
a separate worker.

## API

Generated from the same Zod schemas that validate requests, and browsable at `/docs`;
the raw document is at `/docs/json`.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | — | Liveness, database connectivity, serving commit |
| `POST` | `/api/v1/auth/register` | — | Create a resident account |
| `POST` | `/api/v1/auth/login` | — | Exchange credentials for a token |
| `GET` | `/api/v1/auth/me` | bearer | The authenticated user |
| `POST` | `/api/v1/complaints` | bearer | Raise a complaint; `followUpOfId` links a recurrence |
| `GET` | `/api/v1/complaints` | bearer | List; filter by status, category, overdue, date |
| `GET` | `/api/v1/complaints/:id` | bearer | One complaint with its full history |
| `PATCH` | `/api/v1/complaints/:id/status` | admin | Change status through a permitted transition |
| `PATCH` | `/api/v1/complaints/:id/priority` | admin | Change priority and recompute the deadline |
| `POST` | `/api/v1/complaints/:id/notes` | admin | Append a note without changing state |
| `POST` | `/api/v1/complaints/:id/escalate` | admin | Flag for attention |
| `POST` | `/api/v1/complaints/:id/photos/signature` | bearer | Signed parameters for a direct upload |
| `POST` | `/api/v1/complaints/:id/photos` | bearer | Attach an uploaded photo after verifying it |
| `GET` `POST` | `/api/v1/notices` | bearer / admin | Read the board; publish |
| `PATCH` `DELETE` | `/api/v1/notices/:id` | admin | Edit; remove |
| `GET` | `/api/v1/dashboard` | admin | Counts, aging, resolution times, recurring areas |
| `GET` | `/api/v1/dashboard/related/:id` | bearer | Complaints that look like the same problem |
| `GET` | `/api/v1/residents` | admin | Resident directory and verification state |
| `PATCH` | `/api/v1/residents/:id/verification` | admin | Confirm or withdraw a flat |
| `GET` | `/api/v1/notifications/emails` | admin | Delivery log |
| `POST` | `/api/v1/notifications/emails/drain` | admin | Process the queue now |
| `PATCH` | `/api/v1/notifications/preferences` | bearer | Choose which emails to receive |
| `GET` `PATCH` | `/api/v1/settings` | bearer / admin | Society configuration and SLA thresholds |

Registration always creates a `RESIDENT`; administrators come from the seed script, so the
endpoint cannot be used for privilege escalation. A resident requesting another resident's
complaint receives `404`, not `403`, so identifiers cannot be probed for existence.

Every failure uses one envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request body or query string is invalid",
    "details": [{ "field": "password", "message": "Password must be at least 8 characters" }]
  }
}
```

`400 VALIDATION_ERROR` · `401 UNAUTHORIZED` · `403 FORBIDDEN` · `404 NOT_FOUND` ·
`409 CONFLICT` (a domain rule, such as a disallowed transition — `details.reason` says which)
· `429 RATE_LIMITED` · `500 INTERNAL_ERROR` (logged, never returned).

## Database schema

Authoritative definition: [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma).

| Model | Purpose |
| --- | --- |
| `User` | Residents and administrators, with flat, verification state and notification preferences |
| `Complaint` | Category, status, priority, flat, `dueAt` deadline, optional link to the complaint it follows up on |
| `ComplaintEvent` | Append-only history: every change with actor, timestamp and note |
| `ComplaintPhoto` | Cloudinary references with dimensions and byte size |
| `Notice` | Notice board entries; `isImportant` pins and triggers email |
| `Settings` | Single row: society name, timezone, per-priority thresholds, recurrence window |
| `EmailLog` | One row per queued message, with attempts, provider id and last error |

Indexes are chosen for the queries that exist: `(status, dueAt)` serves the overdue
predicate and the queue ordering, `(tower, category, createdAt)` serves recurrence,
`(complaintId, createdAt)` serves the timeline. `EmailLog.dedupeKey` is unique, which is what
makes queue retries exactly-once. `Complaint.code` is a sequential number for people to quote.

## Testing

```bash
pnpm --filter api prisma:deploy:test
pnpm test
```

186 integration tests run against a real PostgreSQL database through `app.inject()`, so
routing, validation, authorisation and serialisation are all exercised. CI additionally
typechecks and lints both applications against a PostgreSQL 17 service container.

Beyond endpoint coverage, the suite asserts **system invariants** that must hold for every
complaint in the database, not just the one a test created: the stored status equals the
`toValue` of the latest `STATUS_CHANGED` event, the status chain is contiguous, `resolvedAt`
is set exactly when the status is `RESOLVED`, escalation agrees with the log, every event
names an actor, and no existing event is ever rewritten. The status transition matrix is
covered exhaustively — all nine ordered pairs — with expectations written out rather than
derived from the transition table, so the tests pin behaviour instead of restating the
implementation.

## Deliberately out of scope

Recorded so their absence reads as a decision. Reasons are in
[docs/DECISIONS.md](docs/DECISIONS.md).

Maintenance dues or payments · vendor and work-order management · a technician role ·
WhatsApp or SMS · a native mobile application · conversational assistants or agents acting on
complaints · embeddings and LLM classification for recurrence · multi-society administration ·
notice targeting by tower · GraphQL, microservices, message brokers.

## Troubleshooting

**`prisma migrate deploy` fails with `P1001` while the application connects normally.**
Neon publishes both A and AAAA records. On a network with a global IPv6 address but no
working IPv6 route — mobile hotspots typically — the operating system prefers IPv6 and the
connection times out. Node implements Happy Eyeballs and falls back to IPv4, so queries
succeed; Prisma's schema engine does not, so migrations fail. Run migrations from a network
with working IPv6. Hosting platforms are unaffected.

**The Render build fails with `Cannot find matching keyid`.** Corepack. Use the `npx`
build command above, and check `NODE_VERSION` is at least 22.12.

**A migration fails with `Timed out trying to acquire a postgres advisory lock`.** Prisma
Migrate takes a session-level advisory lock. Run through a connection pooler, that lock can
be acquired on a pooler-owned backend which the pooler then keeps alive after the migration
ends — leaking the lock permanently and blocking every later migration. Migrations therefore
use the unpooled endpoint (see `DIRECT_URL`). To clear a lock already leaked this way,
connect to the *unpooled* endpoint and terminate the holder:

```sql
SELECT pg_terminate_backend(pid) FROM pg_locks
 WHERE locktype = 'advisory' AND objid = 72707369;
```

**Login fails with a network error though `/health` is fine.** `CORS_ORIGINS` on Render does
not include the frontend's origin.

**The hosted URLs fail with `SSL certificate problem: self signed certificate in certificate
chain`.** A firewall on the network is intercepting TLS. Check the issuer with
`openssl s_client -connect <host>:443 -servername <host> | openssl x509 -noout -issuer`; if
it names an appliance vendor rather than a public CA, the deployment is fine and the network
is not. Try another connection.
