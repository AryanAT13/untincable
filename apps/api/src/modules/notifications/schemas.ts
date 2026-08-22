import { z } from 'zod';

export const emailStatusSchema = z.enum(['PENDING', 'SENT', 'FAILED']);

export const listEmailsQuery = z.object({
  status: emailStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const emailLogEntry = z.object({
  id: z.string(),
  to: z.string(),
  subject: z.string(),
  template: z.string(),
  status: emailStatusSchema,
  attempts: z.number(),
  lastError: z.string().nullable(),
  providerId: z.string().nullable(),
  nextAttemptAt: z.date(),
  createdAt: z.date(),
  sentAt: z.date().nullable(),
  recipient: z.object({ id: z.string(), name: z.string() }).nullable(),
});

export const emailLogPage = z.object({
  items: z.array(emailLogEntry),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
  driver: z.enum(['brevo', 'console']),
  counts: z.object({ pending: z.number(), sent: z.number(), failed: z.number() }),
});

export const preferencesBody = z.object({
  notifyStatusChange: z.boolean().optional(),
  notifyImportantNotice: z.boolean().optional(),
});
