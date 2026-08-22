import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { auth, createTestApp, resetDatabase, seedUsers } from './helpers.js';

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

const post = (token: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/v1/notices', headers: auth(token), payload });

const list = (token: string, query = '') =>
  app.inject({ method: 'GET', url: `/api/v1/notices${query}`, headers: auth(token) });

const NOTICE = { title: 'Water tank cleaning', body: 'Supply will be off from 10am to 2pm.' };

describe('publishing notices', () => {
  it('lets an administrator publish one', async () => {
    const res = await post(admin, NOTICE);

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ title: NOTICE.title, isImportant: false, isExpired: false });
    expect(res.json().postedBy.name).toBe('Society Admin');
  });

  it('forbids a resident from publishing', async () => {
    expect((await post(resident, NOTICE)).statusCode).toBe(403);
  });

  it('forbids a resident from editing or deleting', async () => {
    const id = (await post(admin, NOTICE)).json().id;

    const edit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/notices/${id}`,
      headers: auth(resident),
      payload: { title: 'Hijacked notice' },
    });
    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/v1/notices/${id}`,
      headers: auth(resident),
    });

    expect(edit.statusCode).toBe(403);
    expect(remove.statusCode).toBe(403);
  });

  it('rejects a body too short to be a notice', async () => {
    expect((await post(admin, { title: 'Hi', body: 'short' })).statusCode).toBe(400);
  });

  it('requires authentication to read the board', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/notices' });
    expect(res.statusCode).toBe(401);
  });
});

describe('ordering', () => {
  it('pins important notices above the rest regardless of age', async () => {
    await post(admin, { ...NOTICE, title: 'Ordinary and newest' });
    await post(admin, { ...NOTICE, title: 'Important but older', isImportant: true });

    const titles = (await list(resident)).json().items.map((n: { title: string }) => n.title);
    expect(titles[0]).toBe('Important but older');
  });

  it('orders newest first within the same importance', async () => {
    await post(admin, { ...NOTICE, title: 'First' });
    await post(admin, { ...NOTICE, title: 'Second' });

    const titles = (await list(resident)).json().items.map((n: { title: string }) => n.title);
    expect(titles).toEqual(['Second', 'First']);
  });
});

describe('expiry', () => {
  it('hides an expired notice from residents', async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    await post(admin, { ...NOTICE, title: 'Expired', expiresAt: past });
    await post(admin, { ...NOTICE, title: 'Current' });

    const titles = (await list(resident)).json().items.map((n: { title: string }) => n.title);
    expect(titles).toEqual(['Current']);
  });

  it('lets an administrator review expired notices', async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    await post(admin, { ...NOTICE, title: 'Expired', expiresAt: past });

    const withExpired = await list(admin, '?includeExpired=true');
    expect(withExpired.json().items).toHaveLength(1);
    expect(withExpired.json().items[0].isExpired).toBe(true);

    expect((await list(admin)).json().items).toHaveLength(0);
  });

  it('ignores includeExpired for a resident', async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    await post(admin, { ...NOTICE, title: 'Expired', expiresAt: past });

    expect((await list(resident, '?includeExpired=true')).json().items).toHaveLength(0);
  });

  it('keeps a notice whose expiry is still in the future', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    await post(admin, { ...NOTICE, expiresAt: future });

    const items = (await list(resident)).json().items;
    expect(items).toHaveLength(1);
    expect(items[0].isExpired).toBe(false);
  });
});

describe('editing and removal', () => {
  it('promotes a notice to important', async () => {
    const id = (await post(admin, NOTICE)).json().id;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/v1/notices/${id}`,
      headers: auth(admin),
      payload: { isImportant: true },
    });

    expect(res.json().isImportant).toBe(true);
  });

  it('clears an expiry by setting it to null', async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const id = (await post(admin, { ...NOTICE, expiresAt: past })).json().id;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/v1/notices/${id}`,
      headers: auth(admin),
      payload: { expiresAt: null },
    });

    expect(res.json().expiresAt).toBeNull();
    expect((await list(resident)).json().items).toHaveLength(1);
  });

  it('removes a notice', async () => {
    const id = (await post(admin, NOTICE)).json().id;

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/notices/${id}`,
      headers: auth(admin),
    });

    expect(res.statusCode).toBe(204);
    expect((await list(admin)).json().items).toHaveLength(0);
  });

  it('returns 404 for an unknown notice', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/notices/nope',
      headers: auth(admin),
    });

    expect(res.statusCode).toBe(404);
  });
});
