import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import {
  auth,
  complaintInStatus,
  createAdmin,
  createComplaint,
  createTestApp,
  registerResident,
  resetDatabase,
  setStatus,
} from './helpers.js';

let app: FastifyInstance;
let admin: string;
let resident: string;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  admin = (await createAdmin(app)).token;
  resident = (await registerResident(app)).token;
});

/** Exercises every mutating path, so the invariants below run over varied data. */
async function buildMixedHistory() {
  await complaintInStatus(app, resident, admin, 'OPEN');
  await complaintInStatus(app, resident, admin, 'IN_PROGRESS');

  const resolved = await complaintInStatus(app, resident, admin, 'RESOLVED');
  await createComplaint(app, resident, {
    followUpOfId: resolved.id,
    description: 'The same leak has returned two weeks after it was closed.',
  });

  const reopened = await complaintInStatus(app, resident, admin, 'IN_PROGRESS');
  await setStatus(app, admin, reopened.id, 'OPEN', 'Waiting on a replacement part.');

  const prioritised = await createComplaint(app, resident, { category: 'LIFT' });
  await app.inject({
    method: 'PATCH',
    url: `/api/v1/complaints/${prioritised.id}/priority`,
    headers: auth(admin),
    payload: { priority: 'HIGH', note: 'Lift is the only access for the upper floors.' },
  });
  await app.inject({
    method: 'POST',
    url: `/api/v1/complaints/${prioritised.id}/escalate`,
    headers: auth(admin),
    payload: { note: 'Raised with the maintenance contractor.' },
  });
  await app.inject({
    method: 'POST',
    url: `/api/v1/complaints/${prioritised.id}/notes`,
    headers: auth(admin),
    payload: { note: 'Contractor scheduled for Thursday.' },
  });

  return { resolved, prioritised };
}

/**
 * These assertions know nothing about the scenario above: they hold for every
 * complaint in the database, which is what makes them invariants rather than
 * assertions about one code path.
 */
async function assertInvariants() {
  const complaints = await prisma.complaint.findMany({
    include: { events: { orderBy: { createdAt: 'asc' } } },
  });

  expect(complaints.length).toBeGreaterThan(0);

  for (const complaint of complaints) {
    const where = `complaint #${complaint.code}`;
    const events = complaint.events;

    expect(events.filter((e) => e.type === 'CREATED'), `${where}: one CREATED event`).toHaveLength(
      1,
    );
    expect(events[0]?.type, `${where}: CREATED is first`).toBe('CREATED');

    const statusEvents = events.filter((e) => e.type === 'STATUS_CHANGED');

    expect(complaint.status, `${where}: status matches the log`).toBe(
      statusEvents.at(-1)?.toValue ?? 'OPEN',
    );

    let previous = 'OPEN';
    for (const event of statusEvents) {
      expect(event.fromValue, `${where}: status chain is contiguous`).toBe(previous);
      previous = event.toValue!;
    }

    const priorityEvents = events.filter((e) => e.type === 'PRIORITY_CHANGED');
    expect(complaint.priority, `${where}: priority matches the log`).toBe(
      priorityEvents.at(-1)?.toValue ?? 'MEDIUM',
    );

    if (complaint.status === 'RESOLVED') {
      expect(complaint.resolvedAt, `${where}: resolvedAt is set`).toBeInstanceOf(Date);
    } else {
      expect(complaint.resolvedAt, `${where}: resolvedAt is absent`).toBeNull();
    }

    const escalations = events.filter((e) => e.type === 'ESCALATED');
    expect(escalations.length, `${where}: at most one escalation`).toBeLessThanOrEqual(1);
    expect(escalations.length === 1, `${where}: escalatedAt agrees with the log`).toBe(
      complaint.escalatedAt !== null,
    );

    for (const event of events) {
      expect(event.actorId, `${where}: ${event.type} names an actor`).toBeTruthy();
      expect(event.actorRole, `${where}: ${event.type} names an actor role`).toBeTruthy();
    }

    if (complaint.followUpOfId) {
      const parent = await prisma.complaint.findUniqueOrThrow({
        where: { id: complaint.followUpOfId },
        include: { events: true },
      });
      expect(parent.status, `${where}: parent of a follow-up is resolved`).toBe('RESOLVED');
      expect(
        parent.events.some((e) => e.type === 'FOLLOW_UP_LINKED' && e.toValue === String(complaint.code)),
        `${where}: parent records the link`,
      ).toBe(true);
    }
  }
}

describe('system invariants', () => {
  it('hold across a mixed history', async () => {
    await buildMixedHistory();
    await assertInvariants();
  });

  it('hold for a database containing only freshly raised complaints', async () => {
    await createComplaint(app, resident);
    await createComplaint(app, resident, { category: 'SECURITY' });
    await assertInvariants();
  });

  it('never rewrites or removes an existing event', async () => {
    const { prioritised } = await buildMixedHistory();

    const before = await prisma.complaintEvent.findMany({ orderBy: { id: 'asc' } });

    await setStatus(app, admin, prioritised.id, 'IN_PROGRESS');
    await app.inject({
      method: 'POST',
      url: `/api/v1/complaints/${prioritised.id}/notes`,
      headers: auth(admin),
      payload: { note: 'Parts arrived.' },
    });

    const after = await prisma.complaintEvent.findMany({ orderBy: { id: 'asc' } });
    const afterById = new Map(after.map((e) => [e.id, e]));

    expect(after.length).toBeGreaterThan(before.length);
    for (const event of before) {
      expect(afterById.get(event.id), `event ${event.id} survived unchanged`).toEqual(event);
    }
  });

  it('reconciles a status count computed from the log with the stored column', async () => {
    await buildMixedHistory();

    const stored = await prisma.complaint.groupBy({ by: ['status'], _count: true });

    const complaints = await prisma.complaint.findMany({
      include: { events: { where: { type: 'STATUS_CHANGED' }, orderBy: { createdAt: 'asc' } } },
    });

    const replayed = new Map<string, number>();
    for (const complaint of complaints) {
      const status = complaint.events.at(-1)?.toValue ?? 'OPEN';
      replayed.set(status, (replayed.get(status) ?? 0) + 1);
    }

    for (const row of stored) {
      expect(replayed.get(row.status), `stored count for ${row.status}`).toBe(row._count);
    }
  });
});

describe('SLA deadline', () => {
  it('is derived from the priority threshold at creation', async () => {
    const complaint = await createComplaint(app, resident);
    const settings = await prisma.settings.findUniqueOrThrow({ where: { id: 1 } });
    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });

    const days = Math.round((row.dueAt.getTime() - row.createdAt.getTime()) / 86_400_000);
    expect(days).toBe(settings.overdueDaysMedium);
  });

  it('is recomputed from the creation date, not from now, when priority changes', async () => {
    const complaint = await createComplaint(app, resident);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/complaints/${complaint.id}/priority`,
      headers: auth(admin),
      payload: { priority: 'HIGH' },
    });

    const settings = await prisma.settings.findUniqueOrThrow({ where: { id: 1 } });
    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });

    const days = Math.round((row.dueAt.getTime() - row.createdAt.getTime()) / 86_400_000);
    expect(days).toBe(settings.overdueDaysHigh);
  });

  it('reports a backdated unresolved complaint as overdue without any stored flag', async () => {
    const complaint = await createComplaint(app, resident);

    await prisma.complaint.update({
      where: { id: complaint.id },
      data: { dueAt: new Date(Date.now() - 86_400_000) },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/complaints/${complaint.id}`,
      headers: auth(resident),
    });

    expect(res.json().isOverdue).toBe(true);
  });

  it('never reports a resolved complaint as overdue, however old', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'RESOLVED');

    await prisma.complaint.update({
      where: { id: complaint.id },
      data: { dueAt: new Date(Date.now() - 30 * 86_400_000) },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/complaints/${complaint.id}`,
      headers: auth(admin),
    });

    expect(res.json().isOverdue).toBe(false);
  });
});
