# System Design Write-up

Society Maintenance Tracker — complaint history, overdue detection, photo handling and
notification flow.

## Complaint history model

History is an append-only `ComplaintEvent` table, not a status side-table. Every event
records its type, actor, actor role, previous and new value, an optional note and a
timestamp. It also covers priority changes, notes, photo additions, escalations
and follow-up links, so a disputed complaint reconstructs completely.

The `Complaint` row still carries `status`, `priority` and `resolvedAt`. These are read
caches, written inside the same transaction as the event that changes them. Keeping both is
a deliberate trade-off: filtering thousands of complaints by status needs an index, and
replaying events per row does not scale. The risk is drift, so an invariant test asserts
that every complaint's `status` equals the `toValue` of its latest `STATUS_CHANGED` event,
and `resolvedAt` is set exactly when status is `RESOLVED`. Events are never updated or
deleted.

The lifecycle is a declarative transition table rather than conditional branches: source
state, target state, permitted role, whether a note is mandatory. Notes
are required on resolution, because "Resolved" without a reason is unauditable. Transitions
absent from the table are rejected with `409`, including no-op transitions to the current
state, which would otherwise pollute the history.

The brief states a resolved complaint is closed, so `RESOLVED` is terminal: reopening would
either mutate a terminal state or require a fourth state the brief does not define. Recurring problems are handled instead by filing a follow-up — a new
complaint carrying `followUpOfId` — and the rejection response points the client at that
route. One decision satisfies three requirements: the closure rule holds, history stays
append-only, and the resulting chain is the recurrence signal the objective asks for when it
mentions issues that keep coming back.

## Overdue detection

`dueAt` is computed when a complaint is created, from the threshold matching its priority
(High two days, Medium five, Low ten — all editable at runtime), and recomputed when an
admin changes priority. There is no `isOverdue` column. Overdue is the predicate
`status <> 'RESOLVED' AND now() > dueAt`, served by an index on `(status, dueAt)`.

Storing the deadline while deriving the breach is the central choice. A stored boolean is
derived state masquerading as fact: stale between sweeps, and silently wrong the moment a
threshold is edited. A deadline is a decision made at a point in time, so it stays accurate
afterwards — a complaint keeps the deadline it was actually given. The consequence is that
overdue detection needs no scheduled job; the timeline renders the marker directly from
`dueAt`, eliminating a class of scheduling bugs rather than managing it.

The brief describes overdue both as something an admin flags and as something the system
detects. These stay two distinct signals: the derived breach, and an explicit `escalatedAt`
recorded as an `ESCALATED` event. Conflating them would lose who decided what.

Overdue complaints top the admin queue without a scoring function. Ordering by deadline puts
the most overdue first, and since higher priority yields a shorter deadline, priority is
already encoded; escalations lift above, resolved complaints sink, and each row states its
days overdue.

## Photo handling

The API returns a signed upload payload; the browser uploads directly to Cloudinary; the
client posts the returned `public_id` back, and the server verifies it against Cloudinary's
Admin API before recording dimensions, format and byte size. Only then is the photo linked
and a `PHOTO_ADDED` event written.

Direct upload avoids two failure modes. Free-tier hosts have ephemeral filesystems, so
anything written to local disk disappears on the next deploy — a fault that surfaces after
submission rather than before. Storing image bytes in PostgreSQL inflates row size and
backups for no benefit. Images are downscaled client-side, validated server-side for type and size, capped
at three per complaint, and delivered through transformations that strip EXIF metadata — a
photo taken inside a flat carries GPS coordinates.

## Notification flow

Queuing an email means inserting an `EmailLog` row in the same transaction as the change
that caused it. If the transaction commits, delivery is guaranteed to be attempted; if it
rolls back, no phantom email exists. A loop in the API process claims rows with
`SELECT … FOR UPDATE SKIP LOCKED`, sends through Brevo, records the provider message ID,
and retries with exponential backoff before dead-lettering after five attempts. A unique
`dedupeKey` over the triggering event, recipient and template makes retries exactly-once.

Awaiting the provider inside the handler instead couples a status update to a third-party
call: the request slows, a blip either loses the mail or rolls back the change, and
rate-limit responses vanish into logs. Sixty lines of queue removes all three, and free-tier
limits become a drain-rate setting rather than an outage.

Residents are emailed on status changes to their own complaints and on important notices,
subject to per-resident preferences. The table doubles as a delivery log in the admin
interface, so a spam-filtered message is visibly distinct from a broken one.
