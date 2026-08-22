import { z } from 'zod';
import {
  ComplaintCategory,
  ComplaintEventType,
  ComplaintStatus,
  Priority,
  Role,
} from '../../generated/prisma/enums.js';

export const categorySchema = z.enum(ComplaintCategory);
export const statusSchema = z.enum(ComplaintStatus);
export const prioritySchema = z.enum(Priority);

/**
 * The brief specifies a complaint as a category, a description and an optional
 * photo, so a title is optional here and derived from the description when
 * omitted. It exists only to keep the admin queue scannable.
 */
export const createComplaintBody = z.object({
  category: categorySchema,
  description: z.string().trim().min(10).max(4000),
  title: z.string().trim().min(3).max(120).optional(),
  followUpOfId: z.string().min(1).optional(),
});

export const changeStatusBody = z.object({
  status: statusSchema,
  note: z.string().trim().max(2000).optional(),
});

export const changePriorityBody = z.object({
  priority: prioritySchema,
  note: z.string().trim().max(2000).optional(),
});

export const addNoteBody = z.object({
  note: z.string().trim().min(1).max(2000),
});

export const escalateBody = z.object({
  note: z.string().trim().max(2000).optional(),
});

export const listComplaintsQuery = z.object({
  status: statusSchema.optional(),
  category: categorySchema.optional(),
  overdue: z.stringbool().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const actorSummary = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(Role),
});

export const complaintSummary = z.object({
  id: z.string(),
  code: z.number(),
  title: z.string(),
  category: categorySchema,
  status: statusSchema,
  priority: prioritySchema,
  tower: z.string().nullable(),
  flatNumber: z.string().nullable(),
  dueAt: z.date(),
  isOverdue: z.boolean(),
  escalatedAt: z.date().nullable(),
  resolvedAt: z.date().nullable(),
  createdAt: z.date(),
  overdueByDays: z.number(),
  photoCount: z.number(),
  raisedBy: actorSummary,
});

export const complaintEventSchema = z.object({
  id: z.string(),
  type: z.enum(ComplaintEventType),
  fromValue: z.string().nullable(),
  toValue: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.date(),
  actor: actorSummary.nullable(),
});

export const photoSchema = z.object({
  id: z.string(),
  url: z.string(),
  thumbnailUrl: z.string(),
  width: z.number(),
  height: z.number(),
  bytes: z.number(),
  format: z.string(),
  createdAt: z.date(),
});

export const uploadSignatureResponse = z.object({
  cloudName: z.string(),
  apiKey: z.string(),
  uploadUrl: z.string(),
  publicId: z.string(),
  timestamp: z.number(),
  transformation: z.string(),
  signature: z.string(),
  maxBytes: z.number(),
  allowedFormats: z.array(z.string()),
});

export const attachPhotoBody = z.object({
  publicId: z.string().min(1).max(300),
});

const linkedComplaint = z.object({
  id: z.string(),
  code: z.number(),
  title: z.string(),
  status: statusSchema,
  createdAt: z.date(),
});

export const complaintDetail = complaintSummary.extend({
  description: z.string(),
  allowedStatusTargets: z.array(statusSchema),
  photos: z.array(photoSchema),
  events: z.array(complaintEventSchema),
  followUpOf: linkedComplaint.nullable(),
  followUps: z.array(linkedComplaint),
});

export const complaintPage = z.object({
  items: z.array(complaintSummary),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

export type CreateComplaintInput = z.infer<typeof createComplaintBody>;
export type ListComplaintsQuery = z.infer<typeof listComplaintsQuery>;
