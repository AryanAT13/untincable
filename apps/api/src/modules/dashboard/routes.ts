import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../lib/auth.js';
import { notFound } from '../../lib/errors.js';
import { errorResponse } from '../../lib/schemas.js';
import { dashboardResponse, relatedResponse } from './schemas.js';
import { buildDashboard, relatedComplaints } from './service.js';

export async function dashboardRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/',
    {
      onRequest: requireRole('ADMIN'),
      schema: {
        tags: ['Dashboard'],
        summary: 'Operational summary of the complaint queue',
        description:
          'Counts by status and category and the overdue total, plus how long work is taking: ' +
          'aging buckets for unresolved complaints, median and 90th percentile resolution time, ' +
          'the share resolved inside their deadline, and towers reporting the same category ' +
          'repeatedly.',
        security: [{ bearerAuth: [] }],
        response: { 200: dashboardResponse, 403: errorResponse },
      },
    },
    async () => buildDashboard(),
  );

  routes.get(
    '/related/:id',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Dashboard'],
        summary: 'Complaints that look like the same recurring problem',
        description:
          'The explicit follow-up chain, plus complaints in the same category and tower within ' +
          'the recurrence window. A resident sees only their own, so this cannot be used to read ' +
          "a neighbour's complaints.",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.string().min(1) }),
        response: { 200: relatedResponse, 404: errorResponse },
      },
    },
    async (req) => {
      const result = await relatedComplaints(
        { id: req.user.sub, role: req.user.role },
        req.params.id,
      );
      if (!result) throw notFound('Complaint not found');
      return result;
    },
  );
}
