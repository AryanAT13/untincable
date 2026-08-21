import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAuth } from '../../lib/auth.js';
import { unauthorized } from '../../lib/errors.js';
import { errorResponse } from '../../lib/schemas.js';
import { loginBody, publicUser, registerBody, sessionResponse } from './schemas.js';
import { authenticate, findUserById, registerResident, toPublicUser } from './service.js';

export async function authRoutes(app: FastifyInstance) {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.post(
    '/register',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Register a resident account',
        description:
          'Public registration always creates a RESIDENT. Administrator accounts are provisioned by the seed script.',
        body: registerBody,
        response: { 201: sessionResponse, 409: errorResponse },
      },
      config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    },
    async (req, reply) => {
      const user = await registerResident(req.body);
      const token = app.jwt.sign({ sub: user.id, role: user.role });
      return reply.code(201).send({ token, user: toPublicUser(user) });
    },
  );

  routes.post(
    '/login',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Exchange credentials for an access token',
        body: loginBody,
        response: { 200: sessionResponse, 401: errorResponse },
      },
      config: { rateLimit: { max: 10, timeWindow: '5 minutes' } },
    },
    async (req) => {
      const user = await authenticate(req.body);
      return { token: app.jwt.sign({ sub: user.id, role: user.role }), user: toPublicUser(user) };
    },
  );

  routes.get(
    '/me',
    {
      onRequest: requireAuth,
      schema: {
        tags: ['Auth'],
        summary: 'Return the authenticated user',
        security: [{ bearerAuth: [] }],
        response: { 200: publicUser, 401: errorResponse },
      },
    },
    async (req) => {
      const user = await findUserById(req.user.sub);
      if (!user) throw unauthorized('This account no longer exists');
      return toPublicUser(user);
    },
  );
}
