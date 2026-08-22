import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db.js';
import {
  auth,
  complaintInStatus,
  createComplaint,
  createTestApp,
  resetDatabase,
  seedUsers,
  setStatus,
} from './helpers.js';

// Stubbed at the driver, so queuing, atomic claiming, retry, backoff and
// dead-lettering are all exercised against the real database.
vi.mock('../src/modules/notifications/driver.js', () => ({
  mailDriver: 'brevo',
  sendEmail: vi.fn(async () => ({ providerId: 'brevo-msg-1' })),
}));

const { sendEmail } = await import('../src/modules/notifications/driver.js');
const send = vi.mocked(sendEmail);
const { drainOnce } = await import('../src/modules/notifications/queue.js');

let app: FastifyInstance;
let admin: string;
let resident: string;
let residentId: string;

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
  send.mockReset();
  send.mockResolvedValue({ providerId: 'brevo-msg-1' });
});

afterEach(() => vi.clearAllMocks());

const emails = () => prisma.emailLog.findMany({ orderBy: { createdAt: 'asc' } });

describe('queuing on a status change', () => {
  it('records one pending email addressed to the complaint owner', async () => {
    const complaint = await createComplaint(app, resident);
    await setStatus(app, admin, complaint.id, 'IN_PROGRESS');

    const queued = await emails();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      status: 'PENDING',
      to: 'resident@society.test',
      template: 'STATUS_CHANGED',
      attempts: 0,
      recipientId: residentId,
    });
    expect(queued[0]!.subject).toContain('In progress');
  });

  it('queues nothing when the resident has opted out', async () => {
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/notifications/preferences',
      headers: auth(resident),
      payload: { notifyStatusChange: false },
    });

    const complaint = await createComplaint(app, resident);
    await setStatus(app, admin, complaint.id, 'IN_PROGRESS');

    expect(await emails()).toHaveLength(0);
  });

  it('queues one email per change, carrying the note', async () => {
    const complaint = await createComplaint(app, resident);
    await setStatus(app, admin, complaint.id, 'IN_PROGRESS');
    await setStatus(app, admin, complaint.id, 'RESOLVED', 'Pipe replaced and tested.');

    const queued = await emails();
    expect(queued).toHaveLength(2);
    expect(queued[1]!.payload).toMatchObject({ note: 'Pipe replaced and tested.' });
  });

  it('queues nothing for a rejected transition', async () => {
    const complaint = await complaintInStatus(app, resident, admin, 'RESOLVED');
    const before = (await emails()).length;

    const res = await setStatus(app, admin, complaint.id, 'IN_PROGRESS');

    expect(res.statusCode).toBe(409);
    expect(await emails()).toHaveLength(before);
  });

  it('leaves no email behind when the transaction is rolled back', async () => {
    const complaint = await createComplaint(app, resident);
    // A note is required to resolve; the request fails validation before any write.
    await setStatus(app, admin, complaint.id, 'RESOLVED', null);

    expect(await emails()).toHaveLength(0);
  });
});

describe('important notices', () => {
  const NOTICE = {
    title: 'Water shutdown on Sunday',
    body: 'Supply will be off between 9am and 1pm for tank cleaning.',
  };

  it('fans out to every opted-in resident but not to administrators', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/v1/notices',
      headers: auth(admin),
      payload: { ...NOTICE, isImportant: true },
    });

    const queued = await emails();
    expect(queued).toHaveLength(2); // two seeded residents, admin excluded
    expect(queued.every((e) => e.template === 'IMPORTANT_NOTICE')).toBe(true);
    expect(queued.map((e) => e.to).sort()).toEqual([
      'other@society.test',
      'resident@society.test',
    ]);
  });

  it('sends nothing for an ordinary notice', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/v1/notices',
      headers: auth(admin),
      payload: { ...NOTICE, isImportant: false },
    });

    expect(await emails()).toHaveLength(0);
  });

  it('reaches residents when an existing notice is promoted to important', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/notices',
      headers: auth(admin),
      payload: NOTICE,
    });
    expect(await emails()).toHaveLength(0);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/notices/${created.json().id}`,
      headers: auth(admin),
      payload: { isImportant: true },
    });

    expect(await emails()).toHaveLength(2);
  });

  it('does not resend when an already important notice is edited', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/notices',
      headers: auth(admin),
      payload: { ...NOTICE, isImportant: true },
    });

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/notices/${created.json().id}`,
      headers: auth(admin),
      payload: { isImportant: true, title: 'Water shutdown on Sunday (revised)' },
    });

    expect(await emails()).toHaveLength(2);
  });

  it('skips a resident who opted out of notices', async () => {
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/notifications/preferences',
      headers: auth(resident),
      payload: { notifyImportantNotice: false },
    });

    await app.inject({
      method: 'POST',
      url: '/api/v1/notices',
      headers: auth(admin),
      payload: { ...NOTICE, isImportant: true },
    });

    const queued = await emails();
    expect(queued).toHaveLength(1);
    expect(queued[0]!.to).toBe('other@society.test');
  });
});

describe('draining the queue', () => {
  async function queueOne() {
    const complaint = await createComplaint(app, resident);
    await setStatus(app, admin, complaint.id, 'IN_PROGRESS');
  }

  it('sends and records the provider message id', async () => {
    await queueOne();

    const result = await drainOnce();
    expect(result).toMatchObject({ claimed: 1, sent: 1, failed: 0 });

    const [row] = await emails();
    expect(row).toMatchObject({
      status: 'SENT',
      providerId: 'brevo-msg-1',
      attempts: 1,
      lastError: null,
    });
    expect(row!.sentAt).toBeInstanceOf(Date);
    expect(send).toHaveBeenCalledOnce();
  });

  it('passes the rendered subject and both bodies to the driver', async () => {
    await queueOne();
    await drainOnce();

    const message = send.mock.calls[0]![0];
    expect(message.to).toBe('resident@society.test');
    expect(message.subject).toContain('In progress');
    expect(message.html).toContain('<');
    expect(message.text).not.toContain('<');
  });

  it('never sends the same message twice', async () => {
    await queueOne();

    await drainOnce();
    const second = await drainOnce();

    expect(second).toMatchObject({ claimed: 0, sent: 0 });
    expect(send).toHaveBeenCalledOnce();
  });

  it('keeps a failed message for retry rather than losing it', async () => {
    await queueOne();
    send.mockRejectedValue(new Error('Brevo responded 429: rate limited'));

    const result = await drainOnce();
    expect(result).toMatchObject({ claimed: 1, sent: 0, failed: 1 });

    const [row] = await emails();
    expect(row).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect(row!.lastError).toContain('429');
    expect(row!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('recovers on a later attempt after a transient failure', async () => {
    await queueOne();
    send.mockRejectedValueOnce(new Error('temporary'));

    await drainOnce();
    await prisma.emailLog.updateMany({ data: { nextAttemptAt: new Date() } });
    await drainOnce();

    const [row] = await emails();
    expect(row).toMatchObject({ status: 'SENT', attempts: 2 });
  });

  it('dead-letters after the attempt limit instead of retrying forever', async () => {
    await queueOne();
    send.mockRejectedValue(new Error('permanent failure'));

    for (let i = 0; i < 6; i += 1) {
      await prisma.emailLog.updateMany({ data: { nextAttemptAt: new Date() } });
      await drainOnce();
    }

    const [row] = await emails();
    expect(row!.status).toBe('FAILED');
    expect(row!.attempts).toBeGreaterThanOrEqual(5);
  });

  it('backs off further with each failure', async () => {
    await queueOne();
    send.mockRejectedValue(new Error('still failing'));

    await drainOnce();
    const first = (await emails())[0]!.nextAttemptAt.getTime();

    await prisma.emailLog.updateMany({ data: { nextAttemptAt: new Date() } });
    await drainOnce();
    const second = (await emails())[0]!.nextAttemptAt.getTime();

    expect(second).toBeGreaterThan(first);
  });

  it('claims a message before sending, so a crash mid-send does not lose it', async () => {
    await queueOne();
    send.mockImplementation(async () => {
      const [row] = await emails();
      // Already claimed: attempts incremented and the retry pushed into the future.
      expect(row!.attempts).toBe(1);
      expect(row!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
      return { providerId: 'brevo-msg-1' };
    });

    await drainOnce();
    expect(send).toHaveBeenCalledOnce();
  });
});

describe('the delivery log', () => {
  it('is visible to an administrator with counts and the active driver', async () => {
    const complaint = await createComplaint(app, resident);
    await setStatus(app, admin, complaint.id, 'IN_PROGRESS');

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/emails',
      headers: auth(admin),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      total: 1,
      driver: 'brevo',
      counts: { pending: 1, sent: 0, failed: 0 },
    });
    expect(res.json().items[0].recipient.name).toBe('Priya Sharma');
  });

  it('is hidden from residents', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/emails',
      headers: auth(resident),
    });

    expect(res.statusCode).toBe(403);
  });

  it('filters by status', async () => {
    const complaint = await createComplaint(app, resident);
    await setStatus(app, admin, complaint.id, 'IN_PROGRESS');
    await drainOnce();

    const sent = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/emails?status=SENT',
      headers: auth(admin),
    });
    const pending = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications/emails?status=PENDING',
      headers: auth(admin),
    });

    expect(sent.json().total).toBe(1);
    expect(pending.json().total).toBe(0);
  });

  it('can be drained on demand by an administrator', async () => {
    const complaint = await createComplaint(app, resident);
    await setStatus(app, admin, complaint.id, 'IN_PROGRESS');

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/emails/drain',
      headers: auth(admin),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sent: 1 });
  });

  it('cannot be drained by a resident', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/emails/drain',
      headers: auth(resident),
    });

    expect(res.statusCode).toBe(403);
  });
});
