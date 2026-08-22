import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import type { Role } from '../src/generated/prisma/enums.js';

export const TEST_PASSWORD = 'Password123!';

// Hashed once per test file rather than per user: bcrypt is deliberately slow,
// and the suite creates hundreds of accounts.
const PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORD, 10);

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

export async function createComplaint(
  app: FastifyInstance,
  token: string,
  overrides: Record<string, unknown> = {},
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/complaints',
    headers: auth(token),
    payload: {
      category: 'PLUMBING',
      description: 'Water is leaking from the bathroom ceiling and the floor stays wet.',
      ...overrides,
    },
  });

  if (res.statusCode !== 201) {
    throw new Error(`createComplaint failed: ${res.statusCode} ${res.body}`);
  }

  return res.json() as { id: string; code: number; status: string; priority: string; dueAt: string };
}

/** Pass note: null to omit the note entirely; a default would be substituted for undefined. */
export function setStatus(
  app: FastifyInstance,
  token: string,
  id: string,
  status: string,
  note: string | null = 'Attending to this.',
) {
  return app.inject({
    method: 'PATCH',
    url: `/api/v1/complaints/${id}/status`,
    headers: auth(token),
    payload: note === null ? { status } : { status, note },
  });
}

/** Drives a fresh complaint into the requested status through the real API. */
export async function complaintInStatus(
  app: FastifyInstance,
  residentToken: string,
  adminToken: string,
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED',
) {
  const complaint = await createComplaint(app, residentToken);

  if (status === 'IN_PROGRESS' || status === 'RESOLVED') {
    const res = await setStatus(app, adminToken, complaint.id, 'IN_PROGRESS');
    if (res.statusCode !== 200) throw new Error(`could not reach IN_PROGRESS: ${res.body}`);
  }

  if (status === 'RESOLVED') {
    const res = await setStatus(app, adminToken, complaint.id, 'RESOLVED', 'Pipe replaced.');
    if (res.statusCode !== 200) throw new Error(`could not reach RESOLVED: ${res.body}`);
  }

  return complaint;
}

/**
 * Inserts the standard cast in a single round trip and signs tokens locally.
 * Tests about complaints do not need to exercise registration or login over
 * HTTP, and against a remote database those round trips dominate the runtime.
 */
export async function seedUsers(app: FastifyInstance) {
  const [admin, resident, other] = await prisma.$transaction([
    prisma.user.create({
      data: {
        email: 'admin@society.test',
        name: 'Society Admin',
        role: 'ADMIN',
        isVerified: true,
        passwordHash: PASSWORD_HASH,
      },
    }),
    prisma.user.create({
      data: {
        email: 'resident@society.test',
        name: 'Priya Sharma',
        role: 'RESIDENT',
        tower: 'B',
        flatNumber: '402',
        isVerified: true,
        passwordHash: PASSWORD_HASH,
      },
    }),
    prisma.user.create({
      data: {
        email: 'other@society.test',
        name: 'Rohan Mehta',
        role: 'RESIDENT',
        tower: 'A',
        flatNumber: '104',
        isVerified: true,
        passwordHash: PASSWORD_HASH,
      },
    }),
  ]);

  const sign = (user: { id: string; role: Role }) =>
    app.jwt.sign({ sub: user.id, role: user.role });

  return {
    admin,
    resident,
    other,
    adminToken: sign(admin),
    residentToken: sign(resident),
    otherToken: sign(other),
  };
}
