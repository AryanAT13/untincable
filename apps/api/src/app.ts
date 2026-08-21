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
import { healthRoutes } from './modules/health/routes.js';

export async function buildApp() {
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
  await app.register(cors, { origin: corsOrigins });
  await app.register(rateLimit, { max: 200, timeWindow: '1 minute' });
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

  return app;
}
