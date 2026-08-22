# Design Decisions & Assumptions

Short records of the choices that shaped this system, and the interpretations taken
where the specification was ambiguous.

## Interpretations of the specification

| Ambiguity in the brief | Interpretation taken | Reasoning |
| --- | --- | --- |
| "Apartment societies" — one society or many? | Single society per deployment. A one-row `Settings` table holds the society name, timezone and SLA thresholds. | Multi-tenancy is a documented non-goal (see ADR-001). Half-built tenancy is worse than none. |
| "Once a complaint is marked Resolved, it is closed" — is `CLOSED` a fourth state? | No. `RESOLVED` is terminal and immutable. Any transition out of it is rejected with `409`. | Matches the brief literally. Recurring problems are handled by follow-ups (ADR-004). |
| "Admin *can flag* a complaint as overdue" vs. "overdue *detection* based on a configurable threshold" | Both, as two distinct signals: automatic SLA breach (derived) and manual escalation (explicit admin action). | The brief contains both readings; conflating them would lose information. See ADR-003. |
| "optional photo" — one or many? | The schema supports many; the UI caps a complaint at 3. | Satisfies the requirement without over-building. |
| Can residents see other residents' complaints? | No. A resident sees only their own. | The brief says "view all *their* complaints". Photos of flat interiors make this a privacy boundary, not a preference. Duplicate detection surfaces "already tracked as #128" without exposing the other resident's record. |
| Is the overdue threshold global? | Per priority (High / Medium / Low), admin-editable at runtime. | "Configurable" is satisfied more meaningfully by priority-aware thresholds than by one environment variable. |
| The brief lists a complaint as category, description and optional photo — where does a title come from? | `title` is optional on the API and derived from the first sentence of the description when omitted. | The brief is satisfied without a title, but the admin queue is unreadable without a short label. Deriving one adds no burden to the resident. |
| How is the admin account created? | By the seed script only. Public registration always creates a `RESIDENT`. | Self-service admin registration is a privilege-escalation hole. |
| Are residents' flat claims verified? | Registration is open, but `isVerified` is false until an admin confirms the flat. Unverified residents can use the system; the admin queue badges them. | Real societies care who is filing against a flat. Costs one column. |

## ADR-001 — Single society, not multi-tenant

**Decision.** No `societyId` column. One deployment serves one society.

**Reasoning.** Tenancy touches every table, every query and every authorization check.
Nothing in the brief asks for it, and a partially enforced tenant boundary is a security
liability rather than an architectural asset.

**If it were needed later.** Add `societyId` to `User`, `Complaint`, `Notice` and
`Settings`, make it the leading column of every composite index, and enforce it in a single
scoping helper at the repository boundary.

## ADR-002 — Append-only event log, with the complaint row as a read cache

**Decision.** `ComplaintEvent` is insert-only and is the source of truth for history.
`Complaint.status`, `.priority` and `.resolvedAt` are written in the same transaction as
the event that changes them.

**Reasoning.** Filtering and sorting thousands of complaints by status needs an index;
replaying events per row does not scale. Keeping both is a deliberate trade-off, not an
accident — and it is enforced by an invariant test asserting that every complaint's
`status` equals the `toValue` of its most recent `STATUS_CHANGED` event.

**Rejected.** Pure event sourcing with a separate read model. The write amplification and
projection-rebuild machinery buy nothing at this scale.

## ADR-003 — Store the deadline, derive the breach

**Decision.** `Complaint.dueAt` is computed from the active SLA threshold when the
complaint is created, and recomputed when its priority changes. There is no `isOverdue`
column. Overdue is the predicate `status <> 'RESOLVED' AND now() > dueAt`.

**Reasoning.** A stored boolean is derived state masquerading as fact: it goes stale
between sweeps, and it silently becomes wrong when an admin edits the threshold. Storing
the *deadline* is correct because a deadline is a decision made at a point in time — it
stays historically accurate even after the policy changes.

**Consequence.** No background job is required for overdue detection at all. The complaint
timeline renders the overdue marker directly from `dueAt`. This removes an entire class of
scheduling bugs.

## ADR-004 — Resolved complaints spawn follow-ups instead of reopening

**Decision.** `RESOLVED -> *` returns `409`, with a response pointing at the follow-up
route. A follow-up is a new complaint carrying `followUpOfId`.

**Reasoning.** Reopening would either mutate a terminal state (violating the brief) or
require a fourth state (contradicting it). Follow-ups honour the brief, keep history
append-only, and produce the recurrence chain the objective asks for — one decision serving
three requirements.

## ADR-005 — JWT bearer tokens, not cookie sessions

**Decision.** Short-lived signed JWTs sent in an `Authorization: Bearer` header.

**Reasoning.** The frontend (Vercel) and API (Render) are on different registrable domains,
so session cookies would be third-party cookies — blocked outright by Safari and by
Chrome's tightening defaults. An httpOnly cookie is the better mechanism in principle, but
only when the two halves share a domain, which a free-tier deployment cannot provide.

**Accepted trade-off.** The token is readable by JavaScript, so an XSS bug becomes a
session compromise. Mitigated by React's default escaping, no `dangerouslySetInnerHTML`
anywhere, a strict CSP, and a 7-day token lifetime.

## ADR-006 — A queued email table rather than sending inline

**Decision.** Sending an email means inserting an `EmailLog` row in the same transaction
as the change that caused it. A loop inside the API process drains the table.

**Reasoning.** This is not architecture for its own sake — it is the smaller of two
options. Sending inline couples a status update to a third-party HTTP call: the request
slows down, a provider blip either loses the mail or rolls back the status change, and
rate-limit responses vanish into logs. Roughly sixty lines of queue removes all three
problems, and the table doubles as the delivery log the admin UI exposes — the only way a
reviewer without inbox access can confirm that email works.

**Rejected.** Redis, BullMQ or a hosted queue. There is no free tier worth the operational
surface, and a single `SELECT ... FOR UPDATE SKIP LOCKED` is sufficient.

## ADR-006a — Brevo as the email provider

**Decision.** Brevo, configured with a verified sender address rather than a verified domain.

**Reasoning.** Resend is the nicer API, but its free tier can only deliver to the account
owner's own address until a domain is verified — and domain verification needs DNS access to
a domain we do not have. A demo where residents never receive mail would fail the
requirement outright. Brevo's free tier allows 300 messages a day to arbitrary recipients
once a single sender address is confirmed by clicking a link in that inbox.

**Consequence.** Mail arrives from a generic address rather than one at the society's own
domain, and is likelier to be filtered. Mitigated by the admin-visible delivery log
(ADR-006), which distinguishes "sent but filtered" from "failed to send". The provider sits
behind one `sendEmail` function, so switching to Resend later is a single file.

## ADR-007 — Recurrence detection without machine learning, or text matching

**Decision.** Two deterministic signals, no model and no extension:

1. The explicit follow-up chain — a resolved complaint that was filed again.
2. Complaints sharing a category and a tower inside a configurable window (90 days).

The dashboard aggregates the second into "recurring problem areas": a tower reporting the
same category more than once in the window.

**Reasoning.** The objective asks which issues keep coming back. For maintenance, that is
a question about *place and kind* — the B-block lift keeps failing — not about wording.
Category plus location answers it directly, in one indexed query.

**Rejected: pgvector with embeddings.** It would put an inference call on the
complaint-creation path in exchange for marginal recall over a few thousand short texts.

**Rejected: `pg_trgm` trigram similarity**, which an earlier draft of this document
specified. Implementing it made the cost visible for what it was: the candidate set is
already narrow — same category, same tower, inside the window is typically under ten rows —
so ranking those few by description similarity changes almost nothing, while adding a
PostgreSQL extension, a migration, and a query that fails outright if the extension is
absent. The simpler signal is also the more honest one: it does not imply a semantic
judgement the system is not making.

**Consequence.** Recurrence needs no extension, so the schema deploys anywhere PostgreSQL
runs, and there is no degraded path to maintain.

## ADR-008 — Direct browser upload to Cloudinary

**Decision.** The API returns a signed upload payload; the browser uploads straight to
Cloudinary; the client then posts the returned `public_id` to the API, which verifies it
against the Cloudinary Admin API before storing it.

**Reasoning.** Free-tier hosts have ephemeral filesystems, so anything written to local
disk is lost on the next deploy — a failure that appears only *after* submission. Storing
image bytes in PostgreSQL inflates row size and backups. Direct upload also keeps large
request bodies off a memory-constrained free dyno.

**Metadata.** The signed upload includes an *incoming* transformation, which Cloudinary
applies before the asset is stored. The stored original is therefore already re-encoded and
carries no EXIF, and the two URLs the application serves are derived from it. This matters:
a photo of a leak inside a flat carries GPS coordinates, and the complaint corpus is
effectively a map of where real families live.

Stripping only on delivery would not have been enough. Verified end to end against a real
Cloudinary account with a fixture carrying four GPS tags: with delivery-only transformations
the untransformed original still returned all four, so anyone holding the public id could
have recovered the location. With the incoming transformation both the stored original and
every derived URL return none. The signature covers the transformation parameter, so it
cannot be dropped by a client without the upload being rejected.

**Limit worth stating plainly.** Delivery URLs are unguessable — a public id contains a
random UUID under a per-complaint folder — but they are not access-controlled. Anyone
holding a URL can open the image, though no longer learn where it was taken. Cloudinary's
authenticated delivery with expiring tokens is not on the free tier, and the alternative
would be proxying image bytes through a memory-constrained free instance. Uploads are
constrained regardless: the server assigns the public id, so a client cannot choose where
its image lands, and the confirm step rejects any id outside the folder issued for that
complaint.

## Deliberately out of scope

Documented so that their absence reads as a decision rather than an omission.

- Maintenance dues, billing or payments — the brief is about complaints, not accounts.
- A custom email domain, since none is available; see ADR-006a.
- Vendor and work-order management; a technician or staff role.
- WhatsApp or SMS delivery. The brief specifies email; WhatsApp Business API has no usable free tier.
- A native mobile application. The web UI is mobile-first instead.
- Conversational assistants or autonomous agents acting on complaints.
- GraphQL, microservices, message brokers, container orchestration.
- Multi-society administration.
- Notice targeting by tower, and notice attachments.
