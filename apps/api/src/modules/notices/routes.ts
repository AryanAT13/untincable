import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../lib/auth.js';
import { errorResponse } from '../../lib/schemas.js';
import {
  createNoticeBody,
  listNoticesQuery,
  noticeListResponse,
  noticeResponse,
  updateNoticeBody,
} from './schemas.js';
import { createNotice, deleteNotice, listNotices, updateNotice } from './service.js';

const idParams = z.object({ id: z.string().min(1) });

const actorOf = (req: FastifyRequest) => ({ id: req.user.sub, role: req.user.role });

export async function noticeRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const adminOnly = requireRole('ADMIN');

  routes.get(
    '/',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Notices'],
        summary: 'Read the notice board',
        description:
          'Important notices are pinned above the rest. Expired notices are hidden from ' +
          'residents; an administrator may include them with includeExpired.',
        security: [{ bearerAuth: [] }],
        querystring: listNoticesQuery,
        response: { 200: noticeListResponse },
      },
    },
    async (req) => listNotices(actorOf(req), req.query.includeExpired),
  );

  routes.post(
    '/',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Notices'],
        summary: 'Publish a notice',
        description: 'Marking a notice important pins it and emails every opted-in resident.',
        security: [{ bearerAuth: [] }],
        body: createNoticeBody,
        response: { 201: noticeResponse, 403: errorResponse },
      },
    },
    async (req, reply) => reply.code(201).send(await createNotice(actorOf(req), req.body)),
  );

  routes.patch(
    '/:id',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Notices'],
        summary: 'Edit a notice',
        security: [{ bearerAuth: [] }],
        params: idParams,
        body: updateNoticeBody,
        response: { 200: noticeResponse, 403: errorResponse, 404: errorResponse },
      },
    },
    async (req) => updateNotice(req.params.id, req.body),
  );

  routes.delete(
    '/:id',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Notices'],
        summary: 'Remove a notice',
        security: [{ bearerAuth: [] }],
        params: idParams,
        response: { 204: z.null(), 403: errorResponse, 404: errorResponse },
      },
    },
    async (req, reply) => {
      await deleteNotice(req.params.id);
      return reply.code(204).send(null);
    },
  );
}
