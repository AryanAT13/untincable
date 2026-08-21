import { z } from 'zod';
import { roleSchema } from '../../lib/schemas.js';

export const registerBody = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().trim().min(2).max(80),
  tower: z.string().trim().min(1).max(10).optional(),
  flatNumber: z.string().trim().min(1).max(10).optional(),
  phone: z.string().trim().min(7).max(20).optional(),
});

export const loginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const publicUser = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role: roleSchema,
  tower: z.string().nullable(),
  flatNumber: z.string().nullable(),
  phone: z.string().nullable(),
  isVerified: z.boolean(),
  notifyStatusChange: z.boolean(),
  notifyImportantNotice: z.boolean(),
  createdAt: z.date(),
});

export const sessionResponse = z.object({
  token: z.string(),
  user: publicUser,
});

export type RegisterInput = z.infer<typeof registerBody>;
export type LoginInput = z.infer<typeof loginBody>;
