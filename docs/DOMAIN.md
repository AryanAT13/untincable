# Domain Model

The contract the implementation is written against. Written before the code, and kept in
step with it.

## Roles

| Role | Capabilities |
| --- | --- |
| `RESIDENT` | Register, log in, raise complaints with photos, view own complaints and their full history, view the notice board, manage own notification preferences. |
| `ADMIN` | Everything a resident can see, plus: view and filter every complaint, set priority, change status, escalate, edit SLA thresholds, post notices, verify residents, view the dashboard and the email delivery log. |

Public registration always produces a `RESIDENT`. Administrators are created by the seed
script.

## Complaint status lifecycle

Three states, as specified. `RESOLVED` is terminal.

```
      ┌──────────────────────── admin, note required ────────────────────────┐
      │                                                                      v
   ┌──────┐  admin  ┌─────────────┐  admin, note required  ┌──────────┐   (terminal)
   │ OPEN │────────>│ IN_PROGRESS │───────────────────────>│ RESOLVED │
   └──────┘         └─────────────┘                        └──────────┘
      ^                    │                                     │
      └── admin, note ─────┘                                     │ any transition
          required                                               v
          (work stalled)                                    409 Conflict
                                                     → file a linked follow-up
```

### Transition table

This table is the single source of truth for what the API allows. It is expressed
declaratively in code and covered exhaustively by tests, including every rejected pair.

| From | To | Actor | Note | Effect |
| --- | --- | --- | --- | --- |
| `OPEN` | `IN_PROGRESS` | `ADMIN` | optional | `STATUS_CHANGED` event; email to owner |
| `OPEN` | `RESOLVED` | `ADMIN` | **required** | `STATUS_CHANGED` event; `resolvedAt` set; email to owner |
| `IN_PROGRESS` | `RESOLVED` | `ADMIN` | **required** | `STATUS_CHANGED` event; `resolvedAt` set; email to owner |
| `IN_PROGRESS` | `OPEN` | `ADMIN` | **required** | `STATUS_CHANGED` event; email to owner |
| `RESOLVED` | anything | — | — | `409`, with a pointer to the follow-up route |
| any | same state | — | — | `409` — no-op transitions are rejected rather than silently recorded |

A resolution note is mandatory because "Resolved" without a reason is unauditable, and
because the resident receiving the email deserves to know what was done.

## Event catalogue

`ComplaintEvent` is insert-only. It is the history the brief asks for, and it also carries
priority changes, notes and photo additions — everything that a reviewer of a disputed
complaint would need to reconstruct what happened.

| Type | Emitted when | `fromValue` → `toValue` | Note |
| --- | --- | --- | --- |
| `CREATED` | Complaint is raised | — → `OPEN` | — |
| `STATUS_CHANGED` | Admin changes status | old → new status | required on resolution |
| `PRIORITY_CHANGED` | Admin changes priority | old → new priority | optional; the deadline is recomputed on the complaint |
| `NOTE_ADDED` | Admin adds a note without changing state | — | required |
| `PHOTO_ADDED` | A photo is attached | — → `publicId` | — |
| `ESCALATED` | Admin manually flags the complaint | — | optional reason |
| `FOLLOW_UP_LINKED` | A follow-up is raised against this complaint | — → new complaint code | — |

Every event records `actorId` and `actorRole` alongside `createdAt`, satisfying the
brief's "timestamp, actor, note" requirement for every change rather than only for status.

Becoming overdue is deliberately **not** an event — see ADR-003. It is derived from
`dueAt`, so the timeline renders it without anything having to write it down.

## Overdue and priority

`dueAt` is written when the complaint is created, from the threshold matching its priority,
and rewritten when the priority changes.

| Priority | Default threshold | Rationale |
| --- | --- | --- |
| `HIGH` | 2 days | Water, lift and security failures affect habitability. |
| `MEDIUM` | 5 days | The default for a newly raised complaint. |
| `LOW` | 10 days | Cosmetic and non-blocking work. |

All three are editable at runtime by an admin. Editing a threshold does not retroactively
move existing deadlines: a complaint keeps the deadline it was given, which is what makes
the SLA history defensible.

When an admin changes priority the deadline is recomputed **from the date the complaint was
raised**, never from the moment of the change. Recomputing from "now" would let a deadline
be pushed back indefinitely by toggling priority.

```
isOverdue  :=  status <> 'RESOLVED'  AND  now() > dueAt
overdueBy  :=  now() - dueAt
```

### Admin queue ordering

The brief requires overdue complaints to surface at the top. That falls out of ordering by
deadline rather than needing a score:

```sql
ORDER BY resolvedAt  ASC  NULLS FIRST,   -- anything still open outranks closed work
         escalatedAt DESC NULLS LAST,    -- a deliberate admin flag wins
         dueAt       ASC                 -- earliest deadline = most overdue
```

The third key does more work than it appears to. Because a higher priority produces a
shorter deadline, sorting by deadline already sorts by priority: a High complaint raised
alongside a Low one is due sooner and therefore ranks above it. No weighting is required,
the ordering is a plain index scan on `(status, dueAt)`, and pagination stays correct
because every key is a stored column.

An earlier draft of this design used a weighted score over escalation, days past due,
priority, recurrence count and age. It was dropped: the weights were arbitrary, correct
pagination would have needed raw SQL, and it obscured a relationship the schema already
expresses. Each row instead states how many days it is overdue, which explains the ordering
without inventing arithmetic.

A resident's own list is ordered differently — open complaints first, then newest first —
because it answers "what have I reported lately", not "what should be worked on next".

## Recurrence

Two deterministic signals, no model and no text matching (see ADR-007):

- **The follow-up chain.** A resolved complaint that was filed again is linked explicitly
  through `followUpOfId`, in both directions.
- **Same category, same tower, inside the window.** Configurable, 90 days by default.

Surfaced in two places:

- On a complaint, as "possibly the same problem" — a resident sees only their own, so this
  is never a way to read a neighbour's complaints.
- On the dashboard, as "recurring problem areas": towers reporting the same category more
  than once in the window, with how many are still open.

## Notices

`isImportant` drives two behaviours: the notice pins above the others, and it triggers an
email to every resident who has not opted out. `expiresAt` is optional; expired notices
drop off the resident board but remain visible to the admin.

## Entity relationships

```
                     ┌──────────┐
                     │ Settings │  single row: society name, timezone, SLA thresholds
                     └──────────┘

┌────────────────┐
│      User      │
│ ────────────── │
│ role           │──────┐
│ tower, flat    │      │ createdBy
│ isVerified     │      │
│ notify* prefs  │      │
└────────────────┘      │
        │               v
        │        ┌──────────────────┐          ┌───────────────────┐
        │        │    Complaint     │ 1 ─── n  │  ComplaintEvent   │
        │        │ ──────────────── │          │ ───────────────── │
        │        │ code (serial)    │          │ type              │
        │        │ category         │          │ actorId, role     │
        │        │ status, priority │          │ from/toValue, note│
        │        │ tower, flat      │          │ createdAt         │
        │        │ dueAt            │          └───────────────────┘
        │        │ escalatedAt      │
        │        │ resolvedAt       │ 1 ─── n  ┌───────────────────┐
        │        │ followUpOfId ─┐  │          │  ComplaintPhoto   │
        │        └───────────────│──┘          │ ───────────────── │
        │                  ^     │            │ publicId, url     │
        │                  └─────┘            │ width, height     │
        │              self-reference         └───────────────────┘
        │              (recurrence chain)
        │
        ├──> Notice     (title, body, isImportant, expiresAt)
        └──> EmailLog   (dedupeKey, to, template, status, attempts, lastError)
```
