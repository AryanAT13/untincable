import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAuth, requireRole } from '../../lib/auth.js';
import { errorResponse } from '../../lib/schemas.js';
import { settingsResponse, updateSettingsBody } from './schemas.js';
import { getSettings, toResponse, updateSettings } from './service.js';

export async function settingsRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Settings'],
        summary: 'Read the society configuration',
        security: [{ bearerAuth: [] }],
        response: { 200: settingsResponse },
      },
    },
    async () => toResponse(await getSettings()),
  );

  routes.patch(
    '/',
    {
      onRequest: requireRole('ADMIN'),
      schema: {
        tags: ['Settings'],
        summary: 'Update the society configuration',
        description:
          'Overdue thresholds apply to complaints raised after the change. Existing complaints ' +
          'keep the deadline they were originally given.',
        security: [{ bearerAuth: [] }],
        body: updateSettingsBody,
        response: { 200: settingsResponse, 400: errorResponse, 403: errorResponse },
      },
    },
    async (req) => toResponse(await updateSettings(req.body)),
  );
}
