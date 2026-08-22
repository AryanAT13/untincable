import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import {
  auth,
  complaintInStatus,
  createComplaint,
  createTestApp,
  resetDatabase,
  seedUsers,
} from './helpers.js';

let app: FastifyInstance;
let admin: string;
let resident: string;
let other: string;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  const users = await seedUsers(app);
  admin = users.adminToken;
  resident = users.residentToken;
  other = users.otherToken;
});

const DAY = 86_400_000;

const dashboard = (token: string) =>
  app.inject({ method: 'GET', url: '/api/v1/dashboard', headers: auth(token) });

const related = (token: string, id: string) =>
  app.inject({ method: 'GET', url: `/api/v1/dashboard/related/${id}`, headers: auth(token) });

describe('authorisation', () => {
  it('is available to administrators only', async () => {
    expect((await dashboard(admin)).statusCode).toBe(200);
    expect((await dashboard(resident)).statusCode).toBe(403);
  });

  it('requires authentication', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard' });
    expect(res.statusCode).toBe(401);
  });
});

describe('counts', () => {
  it('reports an empty society without dividing by zero', async () => {
    const body = (await dashboard(admin)).json();

    expect(body.totals).toMatchObject({ all: 0, open: 0, resolved: 0, overdue: 0 });
    expect(body.resolution.withinDeadlinePercent).toBeNull();
    expect(body.resolution.medianHours).toBeNull();
    expect(body.recurring).toEqual([]);
  });

  it('counts by status', async () => {
    await createComplaint(app, resident);
    await complaintInStatus(app, resident, admin, 'IN_PROGRESS');
    await complaintInStatus(app, resident, admin, 'RESOLVED');

    const body = (await dashboard(admin)).json();

    expect(body.totals).toMatchObject({ all: 3, open: 1, inProgress: 1, resolved: 1 });
    expect(body.byStatus).toEqual([
      { status: 'OPEN', count: 1 },
      { status: 'IN_PROGRESS', count: 1 },
      { status: 'RESOLVED', count: 1 },
    ]);
  });

  it('counts by category, busiest first, with overdue per category', async () => {
    const lift = await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, resident, { category: 'PLUMBING' });
    await prisma.complaint.update({
      where: { id: lift.id },
      data: { dueAt: new Date(Date.now() - 2 * DAY) },
    });

    const body = (await dashboard(admin)).json();

    expect(body.byCategory[0]).toMatchObject({ category: 'LIFT', count: 2, overdue: 1 });
    expect(body.byCategory[1]).toMatchObject({ category: 'PLUMBING', count: 1, overdue: 0 });
  });

  it('counts overdue complaints and excludes resolved ones', async () => {
    const open = await createComplaint(app, resident);
    const resolved = await complaintInStatus(app, resident, admin, 'RESOLVED');
    await prisma.complaint.updateMany({
      where: { id: { in: [open.id, resolved.id] } },
      data: { dueAt: new Date(Date.now() - 5 * DAY) },
    });

    expect((await dashboard(admin)).json().totals.overdue).toBe(1);
  });

  it('counts escalations', async () => {
    const complaint = await createComplaint(app, resident);
    await app.inject({
      method: 'POST',
      url: `/api/v1/complaints/${complaint.id}/escalate`,
      headers: auth(admin),
      payload: {},
    });

    expect((await dashboard(admin)).json().totals.escalated).toBe(1);
  });

  it('reconciles the status counts with the complaint table', async () => {
    for (let i = 0; i < 4; i += 1) await createComplaint(app, resident);
    await complaintInStatus(app, resident, admin, 'RESOLVED');

    const body = (await dashboard(admin)).json();
    const stored = await prisma.complaint.count();
    const summed = body.byStatus.reduce((n: number, r: { count: number }) => n + r.count, 0);

    expect(summed).toBe(stored);
    expect(body.totals.all).toBe(stored);
  });
});

describe('aging buckets', () => {
  it('places unresolved complaints in the right bucket and omits resolved ones', async () => {
    const fresh = await createComplaint(app, resident);
    const week = await createComplaint(app, resident, { category: 'LIFT' });
    const old = await createComplaint(app, resident, { category: 'SECURITY' });
    const done = await complaintInStatus(app, resident, admin, 'RESOLVED');

    await prisma.complaint.update({
      where: { id: week.id },
      data: { createdAt: new Date(Date.now() - 5 * DAY) },
    });
    await prisma.complaint.update({
      where: { id: old.id },
      data: { createdAt: new Date(Date.now() - 40 * DAY) },
    });
    await prisma.complaint.update({
      where: { id: done.id },
      data: { createdAt: new Date(Date.now() - 40 * DAY) },
    });

    const buckets = (await dashboard(admin)).json().aging as Array<{
      bucket: string;
      count: number;
    }>;
    const byBucket = Object.fromEntries(buckets.map((b) => [b.bucket, b.count]));

    expect(byBucket['0-2 days']).toBe(1);
    expect(byBucket['3-7 days']).toBe(1);
    expect(byBucket['15+ days']).toBe(1);
    expect(fresh.id).toBeTruthy();
  });

  it('always returns every bucket, including empty ones', async () => {
    const buckets = (await dashboard(admin)).json().aging;
    expect(buckets.map((b: { bucket: string }) => b.bucket)).toEqual([
      '0-2 days',
      '3-7 days',
      '8-14 days',
      '15+ days',
    ]);
  });
});

describe('resolution times', () => {
  it('reports the median and the share resolved inside the deadline', async () => {
    const onTime = await complaintInStatus(app, resident, admin, 'RESOLVED');
    const late = await complaintInStatus(app, resident, admin, 'RESOLVED');

    // 10 hours to resolve, deadline far away.
    await prisma.complaint.update({
      where: { id: onTime.id },
      data: {
        createdAt: new Date(Date.now() - 10 * 3_600_000),
        dueAt: new Date(Date.now() + 5 * DAY),
      },
    });
    // 30 hours to resolve, deadline already passed when resolved.
    await prisma.complaint.update({
      where: { id: late.id },
      data: {
        createdAt: new Date(Date.now() - 30 * 3_600_000),
        dueAt: new Date(Date.now() - 20 * 3_600_000),
      },
    });

    const body = (await dashboard(admin)).json();

    expect(body.resolution.resolvedLast30Days).toBe(2);
    expect(body.resolution.medianHours).toBeCloseTo(20, 0);
    expect(body.resolution.withinDeadlinePercent).toBe(50);
  });

  it('ignores complaints resolved longer ago than the reporting window', async () => {
    const old = await complaintInStatus(app, resident, admin, 'RESOLVED');
    await prisma.complaint.update({
      where: { id: old.id },
      data: { resolvedAt: new Date(Date.now() - 60 * DAY) },
    });

    expect((await dashboard(admin)).json().resolution.resolvedLast30Days).toBe(0);
  });
});

describe('recurring problem areas', () => {
  it('surfaces a tower reporting the same category repeatedly', async () => {
    await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, resident, { category: 'PLUMBING' });

    const recurring = (await dashboard(admin)).json().recurring;

    expect(recurring).toHaveLength(1);
    expect(recurring[0]).toMatchObject({ tower: 'B', category: 'LIFT', count: 2, openCount: 2 });
  });

  it('does not treat a single report as recurring', async () => {
    await createComplaint(app, resident, { category: 'LIFT' });
    expect((await dashboard(admin)).json().recurring).toEqual([]);
  });

  it('keeps towers separate', async () => {
    await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, other, { category: 'LIFT' });

    const recurring = (await dashboard(admin)).json().recurring;
    expect(recurring).toHaveLength(1);
    expect(recurring[0].tower).toBe('B');
  });

  it('ignores complaints older than the recurrence window', async () => {
    const first = await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, resident, { category: 'LIFT' });
    await prisma.complaint.update({
      where: { id: first.id },
      data: { createdAt: new Date(Date.now() - 200 * DAY) },
    });

    expect((await dashboard(admin)).json().recurring).toEqual([]);
  });
});

describe('related complaints', () => {
  it('includes the follow-up chain in both directions', async () => {
    const parent = await complaintInStatus(app, resident, admin, 'RESOLVED');
    const child = await createComplaint(app, resident, {
      followUpOfId: parent.id,
      description: 'The same leak has returned in exactly the same spot again.',
    });

    const fromChild = (await related(resident, child.id)).json().items;
    expect(fromChild.some((i: { id: string }) => i.id === parent.id)).toBe(true);
    expect(fromChild.find((i: { id: string }) => i.id === parent.id).relation).toBe(
      'FOLLOW_UP_CHAIN',
    );

    const fromParent = (await related(resident, parent.id)).json().items;
    expect(fromParent.some((i: { id: string }) => i.id === child.id)).toBe(true);
  });

  it('includes complaints of the same category in the same tower', async () => {
    const first = await createComplaint(app, resident, { category: 'LIFT' });
    const second = await createComplaint(app, resident, { category: 'LIFT' });

    const items = (await related(resident, second.id)).json().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: first.id, relation: 'SAME_CATEGORY_AND_TOWER' });
  });

  it('excludes a different category', async () => {
    await createComplaint(app, resident, { category: 'PLUMBING' });
    const lift = await createComplaint(app, resident, { category: 'LIFT' });

    expect((await related(resident, lift.id)).json().items).toEqual([]);
  });

  it('never shows a resident another resident\'s complaint', async () => {
    await createComplaint(app, other, { category: 'LIFT' });
    const mine = await createComplaint(app, resident, { category: 'LIFT' });

    // Same category, but a different tower and a different owner.
    expect((await related(resident, mine.id)).json().items).toEqual([]);
  });

  it('shows an administrator complaints across residents in the same tower', async () => {
    const first = await createComplaint(app, resident, { category: 'LIFT' });
    const second = await createComplaint(app, resident, { category: 'LIFT' });

    const items = (await related(admin, second.id)).json().items;
    expect(items.map((i: { id: string }) => i.id)).toContain(first.id);
    expect(items[0].isMine).toBe(false);
  });

  it('returns 404 for a complaint the resident cannot see', async () => {
    const theirs = await createComplaint(app, other);
    expect((await related(resident, theirs.id)).statusCode).toBe(404);
  });

  it('returns 404 for an unknown complaint', async () => {
    expect((await related(admin, 'no-such-complaint')).statusCode).toBe(404);
  });
});
