import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { prisma } from '../../db.js';
import { requireAuth, requireRole } from '../../lib/auth.js';
import { errorResponse } from '../../lib/schemas.js';
import { publicUser } from '../auth/schemas.js';
import { toPublicUser } from '../auth/service.js';
import { mailDriver } from './driver.js';
import { drainOnce } from './queue.js';
import { emailLogPage, listEmailsQuery, preferencesBody } from './schemas.js';

export async function notificationRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const adminOnly = requireRole('ADMIN');

  routes.get(
    '/emails',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Notifications'],
        summary: 'The email delivery log',
        description:
          'Every message the system queued, with attempts, the provider message id and the last ' +
          'error. This is how delivery is verified without access to a recipient inbox, and it ' +
          'distinguishes a message that was filtered from one that was never sent.',
        security: [{ bearerAuth: [] }],
        querystring: listEmailsQuery,
        response: { 200: emailLogPage, 403: errorResponse },
      },
    },
    async (req) => {
      const where = req.query.status ? { status: req.query.status } : {};

      const [items, total, grouped] = await Promise.all([
        prisma.emailLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (req.query.page - 1) * req.query.pageSize,
          take: req.query.pageSize,
          select: {
            id: true,
            to: true,
            subject: true,
            template: true,
            status: true,
            attempts: true,
            lastError: true,
            providerId: true,
            nextAttemptAt: true,
            createdAt: true,
            sentAt: true,
            recipient: { select: { id: true, name: true } },
          },
        }),
        prisma.emailLog.count({ where }),
        prisma.emailLog.groupBy({ by: ['status'], _count: true }),
      ]);

      const counts = { pending: 0, sent: 0, failed: 0 };
      for (const row of grouped) {
        if (row.status === 'PENDING') counts.pending = row._count;
        if (row.status === 'SENT') counts.sent = row._count;
        if (row.status === 'FAILED') counts.failed = row._count;
      }

      return { items, total, page: req.query.page, pageSize: req.query.pageSize, driver: mailDriver, counts };
    },
  );

  routes.post(
    '/emails/drain',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Notifications'],
        summary: 'Process the email queue now',
        description:
          'The queue drains on a timer; this triggers a pass immediately so a reviewer does not ' +
          'have to wait for the interval.',
        security: [{ bearerAuth: [] }],
        response: {
          200: z.object({ claimed: z.number(), sent: z.number(), failed: z.number() }),
          403: errorResponse,
        },
      },
      config: { rateLimit: { max: 20, timeWindow: '5 minutes' } },
    },
    async () => drainOnce(app.log),
  );

  routes.patch(
    '/preferences',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Notifications'],
        summary: 'Choose which emails to receive',
        security: [{ bearerAuth: [] }],
        body: preferencesBody,
        response: { 200: publicUser, 401: errorResponse },
      },
    },
    async (req) =>
      toPublicUser(await prisma.user.update({ where: { id: req.user.sub }, data: req.body })),
  );
}
