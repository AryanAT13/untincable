import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { prisma } from '../../db.js';
import { requireRole } from '../../lib/auth.js';
import { conflict, notFound } from '../../lib/errors.js';
import { errorResponse } from '../../lib/schemas.js';

const residentSummary = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  tower: z.string().nullable(),
  flatNumber: z.string().nullable(),
  phone: z.string().nullable(),
  isVerified: z.boolean(),
  complaintCount: z.number(),
  createdAt: z.date(),
});

export async function residentRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const adminOnly = requireRole('ADMIN');

  routes.get(
    '/',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Residents'],
        summary: 'List residents and their verification state',
        description:
          'Registration is open, so a resident claims a flat rather than proving one. Unverified ' +
          'residents appear first so an administrator can confirm the claim.',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ unverifiedOnly: z.stringbool().default(false) }),
        response: { 200: z.object({ items: z.array(residentSummary) }), 403: errorResponse },
      },
    },
    async (req) => {
      const rows = await prisma.user.findMany({
        where: { role: 'RESIDENT', ...(req.query.unverifiedOnly ? { isVerified: false } : {}) },
        orderBy: [{ isVerified: 'asc' }, { tower: 'asc' }, { flatNumber: 'asc' }],
        select: {
          id: true,
          name: true,
          email: true,
          tower: true,
          flatNumber: true,
          phone: true,
          isVerified: true,
          createdAt: true,
          _count: { select: { complaints: true } },
        },
      });

      return {
        items: rows.map(({ _count, ...resident }) => ({
          ...resident,
          complaintCount: _count.complaints,
        })),
      };
    },
  );

  routes.patch(
    '/:id/verification',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Residents'],
        summary: 'Confirm or withdraw a resident\'s flat',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.string().min(1) }),
        body: z.object({ isVerified: z.boolean() }),
        response: { 200: residentSummary, 403: errorResponse, 404: errorResponse },
      },
    },
    async (req) => {
      const existing = await prisma.user.findUnique({
        where: { id: req.params.id },
        select: { role: true },
      });

      if (!existing) throw notFound('Resident not found');
      if (existing.role !== 'RESIDENT') {
        throw conflict('Only a resident account has a flat to confirm', {
          reason: 'NOT_A_RESIDENT',
        });
      }

      const resident = await prisma.user.update({
        where: { id: req.params.id },
        data: { isVerified: req.body.isVerified },
        select: {
          id: true,
          name: true,
          email: true,
          tower: true,
          flatNumber: true,
          phone: true,
          isVerified: true,
          createdAt: true,
          _count: { select: { complaints: true } },
        },
      });

      const { _count, ...rest } = resident;
      return { ...rest, complaintCount: _count.complaints };
    },
  );
}
