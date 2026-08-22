import { z } from 'zod';
import { categorySchema, statusSchema } from '../complaints/schemas.js';

export const dashboardResponse = z.object({
  totals: z.object({
    all: z.number(),
    open: z.number(),
    inProgress: z.number(),
    resolved: z.number(),
    overdue: z.number(),
    escalated: z.number(),
  }),
  byStatus: z.array(z.object({ status: statusSchema, count: z.number() })),
  byCategory: z.array(
    z.object({ category: categorySchema, count: z.number(), overdue: z.number() }),
  ),
  aging: z.array(z.object({ bucket: z.string(), count: z.number() })),
  resolution: z.object({
    resolvedLast30Days: z.number(),
    medianHours: z.number().nullable(),
    p90Hours: z.number().nullable(),
    withinDeadlinePercent: z.number().nullable(),
  }),
  recurring: z.array(
    z.object({
      tower: z.string(),
      category: categorySchema,
      count: z.number(),
      openCount: z.number(),
      lastReportedAt: z.date(),
    }),
  ),
  windowDays: z.number(),
});

export const relatedComplaint = z.object({
  id: z.string(),
  code: z.number(),
  title: z.string(),
  status: statusSchema,
  createdAt: z.date(),
  resolvedAt: z.date().nullable(),
  isMine: z.boolean(),
  relation: z.enum(['FOLLOW_UP_CHAIN', 'SAME_CATEGORY_AND_TOWER']),
});

export const relatedResponse = z.object({
  items: z.array(relatedComplaint),
  windowDays: z.number(),
});
