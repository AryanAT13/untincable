import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { auth, createComplaint, createTestApp, resetDatabase, seedUsers } from './helpers.js';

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

const list = (token: string, query = '') =>
  app.inject({ method: 'GET', url: `/api/v1/complaints${query}`, headers: auth(token) });

describe('raising a complaint', () => {
  it('derives a title from the description when none is given', async () => {
    const complaint = await createComplaint(app, resident, {
      description: 'The corridor light on the third floor has been flickering for a week.',
    });

    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });
    expect(row.title).toBe('The corridor light on the third floor has been flickering for a week.');
  });

  it('prefers the first sentence when the description has several', async () => {
    const complaint = await createComplaint(app, resident, {
      description:
        'No water supply in flat B-402 since yesterday evening. The overhead tank line to our ' +
        'stack appears blocked, and neighbours on the same riser report the same problem.',
    });

    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });
    expect(row.title).toBe('No water supply in flat B-402 since yesterday evening.');
  });

  it('truncates a long single sentence on a word boundary', async () => {
    const description = `${'water leaking badly '.repeat(20)}in the basement`;
    const complaint = await createComplaint(app, resident, { description });

    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });
    expect(row.title.length).toBeLessThanOrEqual(120);
    expect(row.title.endsWith('...')).toBe(true);

    // The kept text must be a whole-word prefix of the description, not a cut word.
    const kept = row.title.slice(0, -3);
    expect(description.startsWith(kept)).toBe(true);
    expect(description[kept.length]).toBe(' ');
  });

  it('truncates a derived title that would exceed the column limit', async () => {
    const complaint = await createComplaint(app, resident, { description: 'x'.repeat(400) });
    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });

    expect(row.title).toHaveLength(120);
    expect(row.title.endsWith('...')).toBe(true);
  });

  it('snapshots the flat onto the complaint so later moves do not rewrite history', async () => {
    const complaint = await createComplaint(app, resident);
    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: complaint.id } });

    expect(row.tower).toBe('B');
    expect(row.flatNumber).toBe('402');
  });

  it('opens at MEDIUM priority, since only an administrator sets priority', async () => {
    const complaint = await createComplaint(app, resident);
    expect(complaint.priority).toBe('MEDIUM');
    expect(complaint.status).toBe('OPEN');
  });

  it('ignores a priority supplied by the client', async () => {
    const complaint = await createComplaint(app, resident, { priority: 'HIGH' });
    expect(complaint.priority).toBe('MEDIUM');
  });

  it('rejects an unknown category', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/complaints',
      headers: auth(resident),
      payload: { category: 'TELEPORTER', description: 'A description long enough to pass.' },
    });

    expect(res.statusCode).toBe(400);
  });

  it('rejects a description that is too short to act on', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/complaints',
      headers: auth(resident),
      payload: { category: 'PLUMBING', description: 'leak' },
    });

    expect(res.statusCode).toBe(400);
  });

  it('requires authentication', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/complaints',
      payload: { category: 'PLUMBING', description: 'A description long enough to pass.' },
    });

    expect(res.statusCode).toBe(401);
  });

  it('numbers complaints sequentially for humans to quote', async () => {
    const first = await createComplaint(app, resident);
    const second = await createComplaint(app, resident);

    expect(second.code).toBe(first.code + 1);
  });
});

describe('filtering', () => {
  beforeEach(async () => {
    await createComplaint(app, resident, { category: 'PLUMBING' });
    await createComplaint(app, resident, { category: 'LIFT' });
    await createComplaint(app, resident, { category: 'LIFT' });
  });

  it('filters by category', async () => {
    const res = await list(admin, '?category=LIFT');
    expect(res.json().total).toBe(2);
  });

  it('filters by status', async () => {
    const res = await list(admin, '?status=OPEN');
    expect(res.json().total).toBe(3);

    const resolved = await list(admin, '?status=RESOLVED');
    expect(resolved.json().total).toBe(0);
  });

  it('filters by creation date range', async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();

    expect((await list(admin, `?from=${yesterday}`)).json().total).toBe(3);
    expect((await list(admin, `?from=${tomorrow}`)).json().total).toBe(0);
    expect((await list(admin, `?to=${yesterday}`)).json().total).toBe(0);
  });

  it('combines filters', async () => {
    const res = await list(admin, '?category=LIFT&status=OPEN');
    expect(res.json().total).toBe(2);
  });

  it('rejects an invalid filter value instead of ignoring it', async () => {
    const res = await list(admin, '?status=NOT_A_STATUS');
    expect(res.statusCode).toBe(400);
  });

  it("returns a resident's own complaints newest first", async () => {
    const items = (await list(resident)).json().items as Array<{ code: number }>;
    expect(items.map((i) => i.code)).toEqual([3, 2, 1]);
  });

  it('sinks a resolved complaint to the bottom of a resident\'s list', async () => {
    const items = (await list(resident)).json().items as Array<{ id: string }>;
    const newest = items[0]!.id;

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/complaints/${newest}/status`,
      headers: auth(admin),
      payload: { status: 'RESOLVED', note: 'Fixed on site.' },
    });

    const after = (await list(resident)).json().items as Array<{ id: string }>;
    expect(after.at(-1)!.id).toBe(newest);
  });
});

describe('pagination', () => {
  beforeEach(async () => {
    for (let i = 0; i < 5; i += 1) {
      await createComplaint(app, resident, {
        description: `Reported issue number ${i} that needs attention from maintenance.`,
      });
    }
  });

  it('reports the full total alongside the current page', async () => {
    const res = await list(admin, '?page=1&pageSize=2');
    const body = res.json();

    expect(body.items).toHaveLength(2);
    expect(body.total).toBe(5);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(2);
  });

  it('walks pages without repeating or skipping a complaint', async () => {
    const seen: number[] = [];
    for (const page of [1, 2, 3]) {
      const items = (await list(admin, `?page=${page}&pageSize=2`)).json().items;
      seen.push(...items.map((i: { code: number }) => i.code));
    }

    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });

  it('returns an empty page past the end rather than failing', async () => {
    const res = await list(admin, '?page=99&pageSize=2');
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toHaveLength(0);
  });

  it('caps the page size', async () => {
    const res = await list(admin, '?pageSize=5000');
    expect(res.statusCode).toBe(400);
  });
});

describe('complaint detail', () => {
  it('returns the timeline in chronological order with the permitted next states', async () => {
    const complaint = await createComplaint(app, resident);
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/complaints/${complaint.id}/status`,
      headers: auth(admin),
      payload: { status: 'IN_PROGRESS' },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/complaints/${complaint.id}`,
      headers: auth(resident),
    });
    const body = res.json();

    expect(body.events.map((e: { type: string }) => e.type)).toEqual([
      'CREATED',
      'STATUS_CHANGED',
    ]);
    expect(body.allowedStatusTargets).toEqual(['RESOLVED', 'OPEN']);
    expect(body.events[1].actor.role).toBe('ADMIN');
  });

  it('returns 404 for an unknown id', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/complaints/does-not-exist',
      headers: auth(admin),
    });

    expect(res.statusCode).toBe(404);
  });
});
