import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { createTestApp } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const ORIGIN = 'http://localhost:3000';

const preflight = (method: string, url = '/api/v1/complaints/some-id/status') =>
  app.inject({
    method: 'OPTIONS',
    url,
    headers: { origin: ORIGIN, 'access-control-request-method': method },
  });

/**
 * app.inject() does not enforce CORS, so without these the browser-only failure
 * of a rejected PATCH preflight would pass every other test.
 */
describe('CORS preflight', () => {
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    it(`permits ${method} from an allowed origin`, async () => {
      const res = await preflight(method);

      expect(res.statusCode).toBeLessThan(300);
      expect(res.headers['access-control-allow-methods']).toContain(method);
      expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    });
  }

  it('permits the Authorization header, without which no request can authenticate', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/complaints',
      headers: {
        origin: ORIGIN,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    expect(String(res.headers['access-control-allow-headers']).toLowerCase()).toContain(
      'authorization',
    );
  });

  it('does not echo an origin that is not configured', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://not-our-frontend.example' },
    });

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
