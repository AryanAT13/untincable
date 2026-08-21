import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { auth, createAdmin, createTestApp, registerResident, resetDatabase } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

beforeEach(resetDatabase);

describe('POST /api/v1/auth/register', () => {
  it('creates a resident and returns a usable token', async () => {
    const { token, user } = await registerResident(app, { email: 'new@society.test' });

    expect(user.role).toBe('RESIDENT');
    expect(token).toBeTruthy();

    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(token) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email: 'new@society.test', isVerified: false });
  });

  it('never returns the password hash', async () => {
    const { user } = await registerResident(app);
    expect(JSON.stringify(user)).not.toContain('passwordHash');
  });

  it('lowercases the email address', async () => {
    await registerResident(app, { email: 'MiXeD@Society.TEST' });
    expect(await prisma.user.findUnique({ where: { email: 'mixed@society.test' } })).toBeTruthy();
  });

  it('rejects a duplicate email with 409', async () => {
    await registerResident(app, { email: 'dupe@society.test' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'dupe@society.test', password: 'Password123!', name: 'Someone Else' },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('CONFLICT');
  });

  it('rejects a short password with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'weak@society.test', password: 'short', name: 'Weak Password' },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('cannot be used to create an administrator', async () => {
    const { user } = await registerResident(app, { email: 'escalate@society.test', role: 'ADMIN' });
    expect(user.role).toBe('RESIDENT');

    const stored = await prisma.user.findUnique({ where: { email: 'escalate@society.test' } });
    expect(stored?.role).toBe('RESIDENT');
  });
});

describe('POST /api/v1/auth/login', () => {
  it('returns a token for correct credentials', async () => {
    await registerResident(app, { email: 'login@society.test', password: 'Password123!' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'login@society.test', password: 'Password123!' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeTruthy();
  });

  it('rejects a wrong password with 401 and no hint about the account', async () => {
    await registerResident(app, { email: 'login@society.test' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'login@society.test', password: 'WrongPassword1!' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().error.message).toBe('Incorrect email address or password');
  });

  it('returns the same message for an unknown account', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ghost@society.test', password: 'Password123!' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().error.message).toBe('Incorrect email address or password');
  });
});

describe('GET /api/v1/auth/me', () => {
  it('requires a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a malformed token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: auth('not-a-real-token'),
    });

    expect(res.statusCode).toBe(401);
  });

  it('distinguishes an admin from a resident', async () => {
    const { token } = await createAdmin(app);
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(token) });

    expect(res.statusCode).toBe(200);
    expect(res.json().role).toBe('ADMIN');
  });
});

describe('GET /health', () => {
  it('reports the database as reachable', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', database: 'up' });
  });
});
