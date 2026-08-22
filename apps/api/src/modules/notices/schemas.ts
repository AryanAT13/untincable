import { z } from 'zod';

export const createNoticeBody = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(10).max(8000),
  isImportant: z.boolean().default(false),
  expiresAt: z.coerce.date().optional(),
});

export const updateNoticeBody = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  body: z.string().trim().min(10).max(8000).optional(),
  isImportant: z.boolean().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
});

export const listNoticesQuery = z.object({
  includeExpired: z.stringbool().default(false),
});

export const noticeResponse = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  isImportant: z.boolean(),
  expiresAt: z.date().nullable(),
  isExpired: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
  postedBy: z.object({ id: z.string(), name: z.string() }),
});

export const noticeListResponse = z.object({ items: z.array(noticeResponse) });

export type CreateNoticeInput = z.infer<typeof createNoticeBody>;
export type UpdateNoticeInput = z.infer<typeof updateNoticeBody>;
