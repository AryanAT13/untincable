import bcrypt from 'bcryptjs';
import { prisma } from '../../db.js';
import type { User } from '../../generated/prisma/client.js';
import { conflict, unauthorized } from '../../lib/errors.js';
import type { LoginInput, RegisterInput } from './schemas.js';

const BCRYPT_ROUNDS = 10;

export function toPublicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tower: user.tower,
    flatNumber: user.flatNumber,
    phone: user.phone,
    isVerified: user.isVerified,
    notifyStatusChange: user.notifyStatusChange,
    notifyImportantNotice: user.notifyImportantNotice,
    createdAt: user.createdAt,
  };
}

export async function registerResident(input: RegisterInput): Promise<User> {
  const email = input.email.toLowerCase();

  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw conflict('An account with this email address already exists');
  }

  return prisma.user.create({
    data: {
      email,
      name: input.name,
      passwordHash: await bcrypt.hash(input.password, BCRYPT_ROUNDS),
      role: 'RESIDENT',
      tower: input.tower ?? null,
      flatNumber: input.flatNumber ?? null,
      phone: input.phone ?? null,
    },
  });
}

export async function authenticate(input: LoginInput): Promise<User> {
  const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
  const passwordMatches = user && (await bcrypt.compare(input.password, user.passwordHash));

  if (!user || !passwordMatches) {
    throw unauthorized('Incorrect email address or password');
  }

  return user;
}

export async function findUserById(id: string): Promise<User | null> {
  return prisma.user.findUnique({ where: { id } });
}
