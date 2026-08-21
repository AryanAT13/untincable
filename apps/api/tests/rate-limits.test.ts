import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { resetDatabase } from './helpers.js';

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  await resetDatabase();
  app = await buildApp({ rateLimit: true });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

it('rate limits repeated login attempts and returns the standard envelope', async () => {
  const attempt = () =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'nobody@society.test', password: 'Password123!' },
    });

  const codes: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    codes.push((await attempt()).statusCode);
  }

  expect(codes).toContain(429);

  const limited = await attempt();
  expect(limited.statusCode).toBe(429);
  expect(limited.json().error.code).toBe('RATE_LIMITED');
});
