import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { prisma } from '../../db.js';

const healthResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  uptimeSeconds: z.number(),
  database: z.enum(['up', 'down']),
  version: z.string(),
});

export async function healthRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/health',
    {
      schema: {
        tags: ['System'],
        summary: 'Liveness and database connectivity check',
        response: { 200: healthResponse, 503: healthResponse },
      },
      config: { rateLimit: false },
    },
    async (_req, reply) => {
      let database: 'up' | 'down' = 'up';
      try {
        await prisma.$queryRaw`SELECT 1`;
      } catch (err) {
        app.log.error({ err }, 'database health check failed');
        database = 'down';
      }

      const body = {
        status: database === 'up' ? ('ok' as const) : ('degraded' as const),
        uptimeSeconds: Math.round(process.uptime()),
        database,
        version: process.env.npm_package_version ?? '0.1.0',
      };

      return reply.code(database === 'up' ? 200 : 503).send(body);
    },
  );
}
