import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '../generated/prisma/enums.js';
import { forbidden, unauthorized } from './errors.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: Role };
    user: { sub: string; role: Role };
  }
}

export async function requireAuth(req: FastifyRequest, _reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    throw unauthorized('A valid access token is required');
  }
}

export function requireRole(...roles: Role[]) {
  return async function guard(req: FastifyRequest, reply: FastifyReply) {
    await requireAuth(req, reply);
    if (!roles.includes(req.user.role)) {
      throw forbidden(`This action requires the ${roles.join(' or ')} role`);
    }
  };
}
