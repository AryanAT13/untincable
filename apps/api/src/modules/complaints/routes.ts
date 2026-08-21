import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../lib/auth.js';
import { errorResponse } from '../../lib/schemas.js';
import {
  addNoteBody,
  changePriorityBody,
  changeStatusBody,
  complaintDetail,
  complaintPage,
  complaintSummary,
  createComplaintBody,
  escalateBody,
  listComplaintsQuery,
} from './schemas.js';
import {
  addNote,
  changePriority,
  changeStatus,
  createComplaint,
  escalate,
  getComplaint,
  listComplaints,
  type Actor,
} from './service.js';

const idParams = z.object({ id: z.string().min(1) });

const actorOf = (req: FastifyRequest): Actor => ({ id: req.user.sub, role: req.user.role });

export async function complaintRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const adminOnly = requireRole('ADMIN');

  routes.post(
    '/',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Complaints'],
        summary: 'Raise a complaint',
        description:
          'Set followUpOfId to raise a follow-up against a resolved complaint, which is how a ' +
          'recurring problem is reported since a resolved complaint cannot be reopened.',
        security: [{ bearerAuth: [] }],
        body: createComplaintBody,
        response: { 201: complaintSummary, 404: errorResponse, 409: errorResponse },
      },
      config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
    },
    async (req, reply) => reply.code(201).send(await createComplaint(actorOf(req), req.body)),
  );

  routes.get(
    '/',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Complaints'],
        summary: 'List complaints',
        description:
          'Residents receive only their own complaints. Administrators receive every complaint ' +
          'and may filter by status, category and creation date.',
        security: [{ bearerAuth: [] }],
        querystring: listComplaintsQuery,
        response: { 200: complaintPage },
      },
    },
    async (req) => listComplaints(actorOf(req), req.query),
  );

  routes.get(
    '/:id',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Complaints'],
        summary: 'Read one complaint with its full history',
        description:
          'A resident requesting another resident\'s complaint receives 404 rather than 403, so ' +
          'identifiers cannot be probed for existence.',
        security: [{ bearerAuth: [] }],
        params: idParams,
        response: { 200: complaintDetail, 404: errorResponse },
      },
    },
    async (req) => getComplaint(actorOf(req), req.params.id),
  );

  routes.patch(
    '/:id/status',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Complaints'],
        summary: 'Change status',
        description:
          'Permitted transitions only. Resolving requires a note. A resolved complaint is ' +
          'terminal and returns 409 with the follow-up route.',
        security: [{ bearerAuth: [] }],
        params: idParams,
        body: changeStatusBody,
        response: {
          200: complaintSummary,
          400: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    async (req) => changeStatus(actorOf(req), req.params.id, req.body.status, req.body.note),
  );

  routes.patch(
    '/:id/priority',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Complaints'],
        summary: 'Change priority',
        description:
          'Recomputes the SLA deadline from the date the complaint was raised, so raising or ' +
          'lowering priority cannot be used to move a deadline further away.',
        security: [{ bearerAuth: [] }],
        params: idParams,
        body: changePriorityBody,
        response: { 200: complaintSummary, 404: errorResponse, 409: errorResponse },
      },
    },
    async (req) => changePriority(actorOf(req), req.params.id, req.body.priority, req.body.note),
  );

  routes.post(
    '/:id/notes',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Complaints'],
        summary: 'Add a note without changing state',
        security: [{ bearerAuth: [] }],
        params: idParams,
        body: addNoteBody,
        response: { 204: z.null(), 404: errorResponse },
      },
    },
    async (req, reply) => {
      await addNote(actorOf(req), req.params.id, req.body.note);
      return reply.code(204).send(null);
    },
  );

  routes.post(
    '/:id/escalate',
    {
      onRequest: adminOnly,
      schema: {
        tags: ['Complaints'],
        summary: 'Flag a complaint for attention',
        description:
          'A deliberate administrator action, kept distinct from the automatically derived SLA ' +
          'breach so the record shows who decided what.',
        security: [{ bearerAuth: [] }],
        params: idParams,
        body: escalateBody,
        response: { 200: complaintSummary, 404: errorResponse, 409: errorResponse },
      },
    },
    async (req) => escalate(actorOf(req), req.params.id, req.body.note),
  );
}
