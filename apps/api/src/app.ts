import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyError } from 'fastify';
import Fastify from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { corsOrigins, env } from './env.js';
import { AppError } from './lib/errors.js';
import { authRoutes } from './modules/auth/routes.js';
import { complaintRoutes } from './modules/complaints/routes.js';
import { dashboardRoutes } from './modules/dashboard/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { noticeRoutes } from './modules/notices/routes.js';
import { notificationRoutes } from './modules/notifications/routes.js';
import { residentRoutes } from './modules/residents/routes.js';
import { settingsRoutes } from './modules/settings/routes.js';

export async function buildApp(options: { rateLimit?: boolean } = {}) {
  // Off by default under test, where the suite legitimately makes hundreds of
  // requests. rateLimit-limits.test.ts turns it back on to cover the 429 path.
  const rateLimitEnabled = options.rateLimit ?? env.NODE_ENV !== 'test';

  const app = Fastify({
    trustProxy: true,
    logger: {
      level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
      transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
      redact: ['req.headers.authorization', 'req.body.password'],
    },
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // The API returns JSON and serves Swagger UI; CSP protects documents, not payloads.
  await app.register(helmet, { contentSecurityPolicy: false });
  // Methods and headers are listed explicitly: the default set omits PATCH, which
  // silently breaks every status and priority update from a browser.
  await app.register(cors, {
    origin: corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86_400,
  });
  if (rateLimitEnabled) {
    await app.register(rateLimit, { max: 200, timeWindow: '1 minute' });
  }
  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: env.JWT_EXPIRES_IN },
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Society Maintenance Tracker API',
        version: '1.0.0',
        description:
          'Residents raise and track maintenance complaints; administrators triage them through a ' +
          'recorded status lifecycle, publish notices, and monitor overdue work.',
      },
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
      tags: [
        { name: 'System', description: 'Liveness and diagnostics' },
        { name: 'Auth', description: 'Registration, login and the current session' },
        { name: 'Complaints', description: 'Raising, tracking and triaging complaints' },
        { name: 'Photos', description: 'Signed direct-to-Cloudinary complaint photos' },
        { name: 'Dashboard', description: 'Reporting and recurring-problem detection' },
        { name: 'Notices', description: 'The society notice board' },
        { name: 'Notifications', description: 'Email delivery log and per-resident preferences' },
        { name: 'Residents', description: 'Resident directory and flat verification' },
        { name: 'Settings', description: 'Society configuration and SLA thresholds' },
      ],
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: { docExpansion: 'list', persistAuthorization: true },
  });

  app.setErrorHandler((error: FastifyError, req, reply) => {
    // Read these before the type guards below narrow `error` away from FastifyError.
    const rawStatus = error.statusCode ?? 500;
    const rawMessage = error.message;

    if (error instanceof AppError) {
      return reply
        .code(error.statusCode)
        .send({ error: { code: error.code, message: error.message, details: error.details } });
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'The request body or query string is invalid',
          details: error.validation.map((issue) => ({
            field: issue.instancePath.replace(/^\//, '') || undefined,
            message: issue.message,
          })),
        },
      });
    }

    if (isResponseSerializationError(error)) {
      req.log.error({ err: error }, 'response did not match its declared schema');
      return reply
        .code(500)
        .send({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    }

    if (rawStatus === 429) {
      return reply
        .code(429)
        .send({ error: { code: 'RATE_LIMITED', message: 'Too many requests, please slow down' } });
    }

    req.log.error({ err: error }, 'unhandled error');
    const status = rawStatus < 500 ? rawStatus : 500;
    return reply.code(status).send({
      error: {
        code: status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
        message: status === 500 ? 'Internal server error' : rawMessage,
      },
    });
  });

  app.setNotFoundHandler((req, reply) =>
    reply
      .code(404)
      .send({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.url} not found` } }),
  );

  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(complaintRoutes, { prefix: '/api/v1/complaints' });
  await app.register(dashboardRoutes, { prefix: '/api/v1/dashboard' });
  await app.register(noticeRoutes, { prefix: '/api/v1/notices' });
  await app.register(notificationRoutes, { prefix: '/api/v1/notifications' });
  await app.register(residentRoutes, { prefix: '/api/v1/residents' });
  await app.register(settingsRoutes, { prefix: '/api/v1/settings' });

  return app;
}
