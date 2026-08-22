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
});

const DAY = 86_400_000;

const list = (token: string, query = '') =>
  app.inject({ method: 'GET', url: `/api/v1/complaints${query}`, headers: auth(token) });

/** Backdates the deadline so a complaint is overdue without waiting or mocking a clock. */
async function makeOverdueBy(id: string, days: number) {
  await prisma.complaint.update({
    where: { id },
    data: { dueAt: new Date(Date.now() - days * DAY) },
  });
}

const settings = (token: string) =>
  app.inject({ method: 'GET', url: '/api/v1/settings', headers: auth(token) });

const patchSettings = (token: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'PATCH', url: '/api/v1/settings', headers: auth(token), payload });

describe('settings', () => {
  it('exposes the thresholds to any signed-in user', async () => {
    const res = await settings(resident);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      overdueDaysHigh: 2,
      overdueDaysMedium: 5,
      overdueDaysLow: 10,
    });
  });

  it('lets an administrator change a threshold', async () => {
    const res = await patchSettings(admin, { overdueDaysHigh: 1 });
    expect(res.json().overdueDaysHigh).toBe(1);
  });

  it('forbids a resident from changing thresholds', async () => {
    expect((await patchSettings(resident, { overdueDaysHigh: 1 })).statusCode).toBe(403);
  });

  it('refuses a configuration where high priority gets more time than medium', async () => {
    const res = await patchSettings(admin, { overdueDaysHigh: 9 });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.details).toMatchObject({ reason: 'THRESHOLDS_OUT_OF_ORDER' });
  });

  it('refuses a configuration where medium gets more time than low', async () => {
    expect((await patchSettings(admin, { overdueDaysMedium: 20 })).statusCode).toBe(400);
  });

  it('rejects an empty update', async () => {
    expect((await patchSettings(admin, {})).statusCode).toBe(400);
  });

  it('applies a new threshold to complaints raised afterwards', async () => {
    await patchSettings(admin, { overdueDaysMedium: 3 });
    const complaint = await createComplaint(app, resident);

    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });
    expect(Math.round((row.dueAt.getTime() - row.createdAt.getTime()) / DAY)).toBe(3);
  });

  it('leaves the deadline of an existing complaint untouched', async () => {
    const complaint = await createComplaint(app, resident);
    const before = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });

    await patchSettings(admin, { overdueDaysMedium: 1 });

    const after = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });
    expect(after.dueAt.getTime()).toBe(before.dueAt.getTime());
  });
});

describe('overdue filter', () => {
  it('returns only complaints past their deadline', async () => {
    const overdue = await createComplaint(app, resident);
    await createComplaint(app, resident, { category: 'LIFT' });
    await makeOverdueBy(overdue.id, 3);

    const res = await list(admin, '?overdue=true');
    expect(res.json().total).toBe(1);
    expect(res.json().items[0].id).toBe(overdue.id);
    expect(res.json().items[0].overdueByDays).toBe(3);
  });

  it('excludes a resolved complaint however old its deadline', async () => {
    const resolved = await complaintInStatus(app, resident, admin, 'RESOLVED');
    await makeOverdueBy(resolved.id, 30);

    expect((await list(admin, '?overdue=true')).json().total).toBe(0);
  });

  it('inverts correctly', async () => {
    const overdue = await createComplaint(app, resident);
    await createComplaint(app, resident, { category: 'LIFT' });
    await makeOverdueBy(overdue.id, 1);

    expect((await list(admin, '?overdue=false')).json().total).toBe(1);
  });

  it('returns nothing when asked for overdue resolved complaints, rather than lying', async () => {
    const resolved = await complaintInStatus(app, resident, admin, 'RESOLVED');
    await makeOverdueBy(resolved.id, 5);

    expect((await list(admin, '?overdue=true&status=RESOLVED')).json().total).toBe(0);
  });

  it('reports overdueByDays as zero when within the deadline', async () => {
    await createComplaint(app, resident);
    expect((await list(admin)).json().items[0].overdueByDays).toBe(0);
  });
});

describe('queue ordering', () => {
  it('places the most overdue complaint first', async () => {
    const mild = await createComplaint(app, resident);
    const severe = await createComplaint(app, resident, { category: 'LIFT' });
    await makeOverdueBy(mild.id, 1);
    await makeOverdueBy(severe.id, 9);

    const codes = (await list(admin)).json().items.map((c: { id: string }) => c.id);
    expect(codes[0]).toBe(severe.id);
  });

  it('sinks resolved complaints below everything unresolved', async () => {
    const resolved = await complaintInStatus(app, resident, admin, 'RESOLVED');
    const open = await createComplaint(app, resident, { category: 'LIFT' });

    const ids = (await list(admin)).json().items.map((c: { id: string }) => c.id);
    expect(ids).toEqual([open.id, resolved.id]);
  });

  it('lifts an escalated complaint above a more overdue one', async () => {
    const veryOverdue = await createComplaint(app, resident);
    const escalated = await createComplaint(app, resident, { category: 'LIFT' });
    await makeOverdueBy(veryOverdue.id, 20);

    await app.inject({
      method: 'POST',
      url: `/api/v1/complaints/${escalated.id}/escalate`,
      headers: auth(admin),
      payload: {},
    });

    const ids = (await list(admin)).json().items.map((c: { id: string }) => c.id);
    expect(ids[0]).toBe(escalated.id);
  });

  it('orders a high priority complaint ahead of a low one raised at the same time', async () => {
    const low = await createComplaint(app, resident);
    const high = await createComplaint(app, resident, { category: 'LIFT' });

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/complaints/${low.id}/priority`,
      headers: auth(admin),
      payload: { priority: 'LOW' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/complaints/${high.id}/priority`,
      headers: auth(admin),
      payload: { priority: 'HIGH' },
    });

    // Priority is encoded in the deadline, so deadline ordering suffices.
    const ids = (await list(admin)).json().items.map((c: { id: string }) => c.id);
    expect(ids).toEqual([high.id, low.id]);
  });

  it('paginates a queue ordered by deadline without repeating a complaint', async () => {
    const created = [];
    for (let i = 0; i < 5; i += 1) {
      created.push(await createComplaint(app, resident, { category: 'LIFT' }));
    }
    for (const [index, complaint] of created.entries()) {
      await makeOverdueBy(complaint.id, index + 1);
    }

    const seen: string[] = [];
    for (const page of [1, 2, 3]) {
      const items = (await list(admin, `?page=${page}&pageSize=2`)).json().items;
      seen.push(...items.map((c: { id: string }) => c.id));
    }

    expect(new Set(seen).size).toBe(5);
  });
});
