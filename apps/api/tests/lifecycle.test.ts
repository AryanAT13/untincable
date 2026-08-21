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

type Status = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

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

describe('status transition matrix', () => {
  // Expectations are written out rather than derived from the TRANSITIONS table,
  // so the test pins behaviour instead of restating the implementation.
  const expected: Array<[Status, Status, number]> = [
    ['OPEN', 'OPEN', 409],
    ['OPEN', 'IN_PROGRESS', 200],
    ['OPEN', 'RESOLVED', 200],
    ['IN_PROGRESS', 'OPEN', 200],
    ['IN_PROGRESS', 'IN_PROGRESS', 409],
    ['IN_PROGRESS', 'RESOLVED', 200],
    ['RESOLVED', 'OPEN', 409],
    ['RESOLVED', 'IN_PROGRESS', 409],
    ['RESOLVED', 'RESOLVED', 409],
  ];

  for (const [from, to, status] of expected) {
    it(`${from} -> ${to} responds ${status}`, async () => {
      const complaint = await complaintInStatus(app, resident, admin, from);
      const res = await setStatus(app, admin, complaint.id, to);
      expect(res.statusCode).toBe(status);
    });
  }

  it('names the permitted targets when a transition is rejected', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'OPEN');
    const res = await setStatus(app, admin, complaint.id, 'OPEN');

    expect(res.json().error.details).toMatchObject({ reason: 'NO_OP_TRANSITION' });
  });

  it('points at the follow-up route when a resolved complaint is targeted', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'RESOLVED');
    const res = await setStatus(app, admin, complaint.id, 'IN_PROGRESS');

    expect(res.statusCode).toBe(409);
    expect(res.json().error.details).toMatchObject({ reason: 'TERMINAL_STATUS' });
    expect(res.json().error.details.followUpRoute).toContain('followUpOfId');
  });
});

describe('note requirements', () => {
  it('rejects resolving without a note', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'IN_PROGRESS');
    const res = await setStatus(app, admin, complaint.id, 'RESOLVED', null);

    expect(res.statusCode).toBe(400);
    expect(res.json().error.details).toMatchObject({ reason: 'NOTE_REQUIRED' });
  });

  it('rejects a whitespace-only note as absent', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'IN_PROGRESS');
    const res = await setStatus(app, admin, complaint.id, 'RESOLVED', '   ');

    expect(res.statusCode).toBe(400);
  });

  it('allows starting work without a note', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'OPEN');
    const res = await setStatus(app, admin, complaint.id, 'IN_PROGRESS', null);

    expect(res.statusCode).toBe(200);
  });

  it('rejects sending a complaint back to OPEN without a reason', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'IN_PROGRESS');
    const res = await setStatus(app, admin, complaint.id, 'OPEN', null);

    expect(res.statusCode).toBe(400);
  });
});

describe('authorisation', () => {
  it('forbids a resident from changing status', async () => {
    const complaint = await createComplaint(app, resident);
    const res = await setStatus(app, resident, complaint.id, 'IN_PROGRESS');

    expect(res.statusCode).toBe(403);
  });

  it('forbids a resident from changing priority', async () => {
    const complaint = await createComplaint(app, resident);
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/v1/complaints/${complaint.id}/priority`,
      headers: auth(resident),
      payload: { priority: 'HIGH' },
    });

    expect(res.statusCode).toBe(403);
  });

  it('forbids a resident from escalating', async () => {
    const complaint = await createComplaint(app, resident);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/complaints/${complaint.id}/escalate`,
      headers: auth(resident),
      payload: {},
    });

    expect(res.statusCode).toBe(403);
  });

  it('hides another resident\'s complaint behind a 404, not a 403', async () => {
    const other = (await registerResident(app, { email: 'other@society.test' })).token;
    const complaint = await createComplaint(app, other);

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/complaints/${complaint.id}`,
      headers: auth(resident),
    });

    expect(res.statusCode).toBe(404);
  });

  it('omits other residents\' complaints from a resident\'s list', async () => {
    const other = (await registerResident(app, { email: 'other@society.test' })).token;
    await createComplaint(app, other);
    await createComplaint(app, resident);

    const mine = await app.inject({
      method: 'GET',
      url: '/api/v1/complaints',
      headers: auth(resident),
    });

    expect(mine.json().total).toBe(1);
  });

  it('shows every complaint to an administrator', async () => {
    const other = (await registerResident(app, { email: 'other@society.test' })).token;
    await createComplaint(app, other);
    await createComplaint(app, resident);

    const all = await app.inject({
      method: 'GET',
      url: '/api/v1/complaints',
      headers: auth(admin),
    });

    expect(all.json().total).toBe(2);
  });
});

describe('follow-ups', () => {
  it('links a follow-up to the resolved complaint and records it on the parent', async () => {
    const parent = await complaintInStatus(app, resident, admin, 'RESOLVED');
    const child = await createComplaint(app, resident, {
      followUpOfId: parent.id,
      description: 'The ceiling has started leaking again in the same spot.',
    });

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/complaints/${child.id}`,
      headers: auth(resident),
    });
    expect(detail.json().followUpOf).toMatchObject({ id: parent.id, code: parent.code });

    const parentDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/complaints/${parent.id}`,
      headers: auth(resident),
    });
    const types = parentDetail.json().events.map((e: { type: string }) => e.type);
    expect(types).toContain('FOLLOW_UP_LINKED');
    expect(parentDetail.json().followUps).toHaveLength(1);
  });

  it('refuses a follow-up on a complaint that is still open', async () => {
    const parent = await createComplaint(app, resident);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/complaints',
      headers: auth(resident),
      payload: {
        category: 'PLUMBING',
        description: 'Following up on the leak that was reported earlier this week.',
        followUpOfId: parent.id,
      },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.details).toMatchObject({ reason: 'PARENT_NOT_RESOLVED' });
  });

  it('refuses a follow-up on another resident\'s complaint', async () => {
    const other = (await registerResident(app, { email: 'other@society.test' })).token;
    const parent = await complaintInStatus(app, other, admin, 'RESOLVED');

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/complaints',
      headers: auth(resident),
      payload: {
        category: 'PLUMBING',
        description: 'Trying to attach myself to a complaint that is not mine.',
        followUpOfId: parent.id,
      },
    });

    expect(res.statusCode).toBe(404);
  });
});
