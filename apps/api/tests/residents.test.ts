import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { auth, createComplaint, createTestApp, resetDatabase, seedUsers } from './helpers.js';

let app: FastifyInstance;
let admin: string;
let resident: string;
let residentId: string;
let adminId: string;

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
  residentId = users.resident.id;
  adminId = users.admin.id;
});

const list = (token: string, query = '') =>
  app.inject({ method: 'GET', url: `/api/v1/residents${query}`, headers: auth(token) });

const setVerified = (token: string, id: string, isVerified: boolean) =>
  app.inject({
    method: 'PATCH',
    url: `/api/v1/residents/${id}/verification`,
    headers: auth(token),
    payload: { isVerified },
  });

describe('the resident directory', () => {
  it('lists residents with their complaint counts', async () => {
    await createComplaint(app, resident);
    await createComplaint(app, resident, { category: 'LIFT' });

    const items = (await list(admin)).json().items;
    const priya = items.find((r: { id: string }) => r.id === residentId);

    expect(priya).toMatchObject({ name: 'Priya Sharma', tower: 'B', complaintCount: 2 });
  });

  it('excludes administrators', async () => {
    const items = (await list(admin)).json().items;
    expect(items.some((r: { id: string }) => r.id === adminId)).toBe(false);
  });

  it('never exposes a password hash', async () => {
    expect((await list(admin)).body).not.toContain('passwordHash');
  });

  it('is hidden from residents', async () => {
    expect((await list(resident)).statusCode).toBe(403);
  });

  it('can be narrowed to residents awaiting confirmation', async () => {
    await prisma.user.update({ where: { id: residentId }, data: { isVerified: false } });

    const all = (await list(admin)).json().items;
    const pending = (await list(admin, '?unverifiedOnly=true')).json().items;

    expect(all.length).toBeGreaterThan(pending.length);
    expect(pending.every((r: { isVerified: boolean }) => !r.isVerified)).toBe(true);
  });

  it('puts unconfirmed residents first, since those need action', async () => {
    await prisma.user.update({ where: { id: residentId }, data: { isVerified: false } });

    const items = (await list(admin)).json().items;
    expect(items[0].isVerified).toBe(false);
  });
});

describe('confirming a flat', () => {
  it('marks a resident as verified', async () => {
    await prisma.user.update({ where: { id: residentId }, data: { isVerified: false } });

    const res = await setVerified(admin, residentId, true);

    expect(res.statusCode).toBe(200);
    expect(res.json().isVerified).toBe(true);
  });

  it('can be withdrawn again', async () => {
    const res = await setVerified(admin, residentId, false);
    expect(res.json().isVerified).toBe(false);
  });

  it('is reflected in the resident\'s own session', async () => {
    await prisma.user.update({ where: { id: residentId }, data: { isVerified: false } });
    await setVerified(admin, residentId, true);

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: auth(resident),
    });

    expect(me.json().isVerified).toBe(true);
  });

  it('cannot be done by a resident, including to themselves', async () => {
    expect((await setVerified(resident, residentId, true)).statusCode).toBe(403);
  });

  it('rejects an administrator account, which has no flat to confirm', async () => {
    const res = await setVerified(admin, adminId, true);

    expect(res.statusCode).toBe(409);
    expect(res.json().error.details).toMatchObject({ reason: 'NOT_A_RESIDENT' });
  });

  it('returns 404 for an unknown account', async () => {
    expect((await setVerified(admin, 'no-such-user', true)).statusCode).toBe(404);
  });
});
