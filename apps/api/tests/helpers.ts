import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';

const TABLES = [
  'ComplaintEvent',
  'ComplaintPhoto',
  'Complaint',
  'Notice',
  'EmailLog',
  'User',
  'Settings',
];

export async function resetDatabase() {
  const list = TABLES.map((t) => `"${t}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

export async function createTestApp(): Promise<FastifyInstance> {
  const app = await buildApp();
  await app.ready();
  return app;
}

export async function registerResident(
  app: FastifyInstance,
  overrides: Record<string, unknown> = {},
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: {
      email: `resident-${Math.random().toString(36).slice(2, 10)}@society.test`,
      password: 'Password123!',
      name: 'Test Resident',
      tower: 'B',
      flatNumber: '402',
      ...overrides,
    },
  });

  if (res.statusCode !== 201) {
    throw new Error(`registerResident failed: ${res.statusCode} ${res.body}`);
  }

  return res.json() as { token: string; user: { id: string; email: string; role: string } };
}

export async function createAdmin(app: FastifyInstance, email = 'admin@society.test') {
  const bcrypt = await import('bcryptjs');
  const user = await prisma.user.create({
    data: {
      email,
      name: 'Society Admin',
      role: 'ADMIN',
      isVerified: true,
      passwordHash: await bcrypt.default.hash('Password123!', 10),
    },
  });

  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password: 'Password123!' },
  });

  return { user, token: (res.json() as { token: string }).token };
}

export const auth = (token: string) => ({ authorization: `Bearer ${token}` });
