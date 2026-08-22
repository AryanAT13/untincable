import { prisma } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type {
  ComplaintCategory,
  ComplaintStatus,
  Priority,
  Role,
} from '../../generated/prisma/enums.js';
import {
  MAX_PHOTOS_PER_COMPLAINT,
  assertAcceptable,
  deliveryUrls,
  fetchResource,
  folderFor,
  signUpload,
} from '../../lib/cloudinary.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { enqueueEmails } from '../notifications/queue.js';
import { allowedTargets, assertTransition } from './lifecycle.js';
import type { CreateComplaintInput, ListComplaintsQuery } from './schemas.js';
import { dueDateFor, getSettings, isOverdue, overdueByDays } from './sla.js';

export type Actor = { id: string; role: Role };

const summarySelect = {
  id: true,
  code: true,
  title: true,
  category: true,
  status: true,
  priority: true,
  tower: true,
  flatNumber: true,
  dueAt: true,
  escalatedAt: true,
  resolvedAt: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true, role: true } },
  _count: { select: { photos: true } },
} as const;

const linkedSelect = { id: true, code: true, title: true, status: true, createdAt: true } as const;

const photoSelect = {
  id: true,
  url: true,
  thumbnailUrl: true,
  width: true,
  height: true,
  bytes: true,
  format: true,
  createdAt: true,
} as const;

type SummaryRow = {
  id: string;
  code: number;
  title: string;
  category: ComplaintCategory;
  status: ComplaintStatus;
  priority: Priority;
  tower: string | null;
  flatNumber: string | null;
  dueAt: Date;
  escalatedAt: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
  createdBy: { id: string; name: string; role: Role };
  _count: { photos: number };
};

function toSummary(row: SummaryRow) {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    category: row.category,
    status: row.status,
    priority: row.priority,
    tower: row.tower,
    flatNumber: row.flatNumber,
    dueAt: row.dueAt,
    isOverdue: isOverdue(row),
    escalatedAt: row.escalatedAt,
    resolvedAt: row.resolvedAt,
    createdAt: row.createdAt,
    overdueByDays: overdueByDays(row),
    photoCount: row._count.photos,
    raisedBy: row.createdBy,
  };
}

/** Prefers the first sentence, and never truncates mid-word. */
/**
 * The admin queue: unresolved before resolved, escalated before not, then by
 * deadline ascending. The earliest deadline is the most overdue, and because a
 * higher priority yields a shorter deadline, priority is already encoded here —
 * so no weighted score is needed to put the most urgent work first.
 */
const TRIAGE_ORDER: Prisma.ComplaintOrderByWithRelationInput[] = [
  { resolvedAt: { sort: 'asc', nulls: 'first' } },
  { escalatedAt: { sort: 'desc', nulls: 'last' } },
  { dueAt: 'asc' },
];

/**
 * A resident's own list answers "what have I reported lately", not "what should be
 * worked on next", so it is newest first with anything still open above the closed.
 */
const RESIDENT_ORDER: Prisma.ComplaintOrderByWithRelationInput[] = [
  { resolvedAt: { sort: 'asc', nulls: 'first' } },
  { createdAt: 'desc' },
];

function deriveTitle(description: string): string {
  const trimmed = description.trim();
  const firstSentence = trimmed.split(/(?<=[.!?])\s/, 1)[0]!.trim();
  const candidate = firstSentence.length >= 10 ? firstSentence : trimmed;

  if (candidate.length <= 120) return candidate;

  const clipped = candidate.slice(0, 117);
  const lastSpace = clipped.lastIndexOf(' ');
  return `${lastSpace > 40 ? clipped.slice(0, lastSpace) : clipped}...`;
}

/** Residents see only their own complaints; a mismatch is a 404, not a 403, so ids cannot be probed. */
function assertVisible(actor: Actor, ownerId: string) {
  if (actor.role !== 'ADMIN' && ownerId !== actor.id) throw notFound('Complaint not found');
}

export async function createComplaint(actor: Actor, input: CreateComplaintInput) {
  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { tower: true, flatNumber: true },
  });
  if (!user) throw notFound('Account not found');

  const parent = input.followUpOfId
    ? await prisma.complaint.findUnique({
        where: { id: input.followUpOfId },
        select: { id: true, code: true, status: true, createdById: true },
      })
    : null;

  if (input.followUpOfId) {
    if (!parent) throw notFound('The complaint being followed up does not exist');
    assertVisible(actor, parent.createdById);
    if (parent.status !== 'RESOLVED') {
      throw conflict('Only a resolved complaint can be followed up', {
        reason: 'PARENT_NOT_RESOLVED',
        parentStatus: parent.status,
      });
    }
  }

  const settings = await getSettings();

  return prisma.$transaction(async (tx) => {
    const complaint = await tx.complaint.create({
      data: {
        title: input.title ?? deriveTitle(input.description),
        description: input.description,
        category: input.category,
        dueAt: dueDateFor('MEDIUM', settings),
        tower: user.tower,
        flatNumber: user.flatNumber,
        createdById: actor.id,
        followUpOfId: parent?.id ?? null,
      },
      select: summarySelect,
    });

    await tx.complaintEvent.create({
      data: {
        complaintId: complaint.id,
        type: 'CREATED',
        actorId: actor.id,
        actorRole: actor.role,
        toValue: 'OPEN',
      },
    });

    if (parent) {
      await tx.complaintEvent.create({
        data: {
          complaintId: parent.id,
          type: 'FOLLOW_UP_LINKED',
          actorId: actor.id,
          actorRole: actor.role,
          toValue: String(complaint.code),
        },
      });
    }

    return toSummary(complaint);
  });
}

export async function listComplaints(actor: Actor, query: ListComplaintsQuery) {
  const now = new Date();

  // Collected as AND terms rather than merged keys, so that overdue and status can
  // both constrain status without one overwriting the other. Asking for overdue
  // resolved complaints therefore returns nothing, which is the truthful answer.
  const conditions: Prisma.ComplaintWhereInput[] = [];

  if (actor.role !== 'ADMIN') conditions.push({ createdById: actor.id });
  if (query.status) conditions.push({ status: query.status });
  if (query.category) conditions.push({ category: query.category });
  if (query.from) conditions.push({ createdAt: { gte: query.from } });
  if (query.to) conditions.push({ createdAt: { lte: query.to } });
  if (query.overdue === true) conditions.push({ status: { not: 'RESOLVED' }, dueAt: { lt: now } });
  if (query.overdue === false) {
    conditions.push({ OR: [{ status: 'RESOLVED' }, { dueAt: { gte: now } }] });
  }

  const where: Prisma.ComplaintWhereInput = conditions.length ? { AND: conditions } : {};

  const [rows, total] = await Promise.all([
    prisma.complaint.findMany({
      where,
      select: summarySelect,
      orderBy: actor.role === 'ADMIN' ? TRIAGE_ORDER : RESIDENT_ORDER,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.complaint.count({ where }),
  ]);

  return { items: rows.map(toSummary), page: query.page, pageSize: query.pageSize, total };
}

export async function getComplaint(actor: Actor, id: string) {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    select: {
      ...summarySelect,
      description: true,
      photos: { select: photoSelect, orderBy: { createdAt: 'asc' } },
      followUpOf: { select: linkedSelect },
      followUps: { select: linkedSelect, orderBy: { createdAt: 'asc' } },
      events: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          type: true,
          fromValue: true,
          toValue: true,
          note: true,
          createdAt: true,
          actor: { select: { id: true, name: true, role: true } },
        },
      },
    },
  });

  if (!complaint) throw notFound('Complaint not found');
  assertVisible(actor, complaint.createdBy.id);

  return {
    ...toSummary(complaint),
    description: complaint.description,
    allowedStatusTargets: allowedTargets(complaint.status),
    photos: complaint.photos,
    events: complaint.events,
    followUpOf: complaint.followUpOf,
    followUps: complaint.followUps,
  };
}

export async function changeStatus(
  actor: Actor,
  id: string,
  status: ComplaintStatus,
  note?: string,
) {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      title: true,
      status: true,
      createdBy: {
        select: { id: true, name: true, email: true, notifyStatusChange: true },
      },
    },
  });
  if (!complaint) throw notFound('Complaint not found');

  assertTransition(complaint.status, status, actor.role, note);

  return prisma.$transaction(async (tx) => {
    // Guarding on the observed status makes two concurrent admins safe: the
    // second update matches no rows instead of silently overwriting the first.
    const { count } = await tx.complaint.updateMany({
      where: { id, status: complaint.status },
      data: { status, ...(status === 'RESOLVED' && { resolvedAt: new Date() }) },
    });

    if (count === 0) {
      throw conflict('This complaint was updated by someone else; reload and try again', {
        reason: 'CONCURRENT_UPDATE',
      });
    }

    const event = await tx.complaintEvent.create({
      data: {
        complaintId: id,
        type: 'STATUS_CHANGED',
        actorId: actor.id,
        actorRole: actor.role,
        fromValue: complaint.status,
        toValue: status,
        note: note?.trim() || null,
      },
    });

    // Keyed on the event, so a retry of this request cannot produce a second email.
    if (complaint.createdBy.notifyStatusChange) {
      await enqueueEmails(tx, [
        {
          dedupeKey: `status:${event.id}`,
          recipientId: complaint.createdBy.id,
          to: complaint.createdBy.email,
          template: 'STATUS_CHANGED',
          payload: {
            recipientName: complaint.createdBy.name,
            complaintId: id,
            complaintCode: complaint.code,
            complaintTitle: complaint.title,
            fromStatus: complaint.status,
            toStatus: status,
            note: note?.trim() || null,
          },
        },
      ]);
    }

    return toSummary(
      await tx.complaint.findUniqueOrThrow({ where: { id }, select: summarySelect }),
    );
  });
}

export async function changePriority(
  actor: Actor,
  id: string,
  priority: Priority,
  note?: string,
) {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    select: { id: true, status: true, priority: true, createdAt: true },
  });
  if (!complaint) throw notFound('Complaint not found');

  if (complaint.status === 'RESOLVED') {
    throw conflict('A resolved complaint is closed and its priority cannot change', {
      reason: 'TERMINAL_STATUS',
    });
  }
  if (complaint.priority === priority) {
    throw conflict(`This complaint is already ${priority} priority`, { reason: 'NO_OP_CHANGE' });
  }

  const settings = await getSettings();
  // Measured from when the complaint was raised, not from now, so re-prioritising
  // cannot be used to push a deadline back.
  const dueAt = dueDateFor(priority, settings, complaint.createdAt);

  return prisma.$transaction(async (tx) => {
    await tx.complaint.update({ where: { id }, data: { priority, dueAt } });

    await tx.complaintEvent.create({
      data: {
        complaintId: id,
        type: 'PRIORITY_CHANGED',
        actorId: actor.id,
        actorRole: actor.role,
        fromValue: complaint.priority,
        toValue: priority,
        note: note?.trim() || null,
      },
    });

    return toSummary(
      await tx.complaint.findUniqueOrThrow({ where: { id }, select: summarySelect }),
    );
  });
}

export async function addNote(actor: Actor, id: string, note: string) {
  const complaint = await prisma.complaint.findUnique({ where: { id }, select: { id: true } });
  if (!complaint) throw notFound('Complaint not found');

  await prisma.complaintEvent.create({
    data: {
      complaintId: id,
      type: 'NOTE_ADDED',
      actorId: actor.id,
      actorRole: actor.role,
      note: note.trim(),
    },
  });
}

export async function escalate(actor: Actor, id: string, note?: string) {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    select: { id: true, status: true, escalatedAt: true },
  });
  if (!complaint) throw notFound('Complaint not found');

  if (complaint.status === 'RESOLVED') {
    throw conflict('A resolved complaint cannot be escalated', { reason: 'TERMINAL_STATUS' });
  }
  if (complaint.escalatedAt) {
    throw conflict('This complaint is already escalated', { reason: 'ALREADY_ESCALATED' });
  }

  return prisma.$transaction(async (tx) => {
    await tx.complaint.update({ where: { id }, data: { escalatedAt: new Date() } });

    await tx.complaintEvent.create({
      data: {
        complaintId: id,
        type: 'ESCALATED',
        actorId: actor.id,
        actorRole: actor.role,
        note: note?.trim() || null,
      },
    });

    return toSummary(
      await tx.complaint.findUniqueOrThrow({ where: { id }, select: summarySelect }),
    );
  });
}

/**
 * Photos may be attached by the resident who raised the complaint or by an admin,
 * and only while it is still open — a closed complaint's evidence is fixed.
 */
async function complaintOpenForPhotos(actor: Actor, id: string) {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    select: { id: true, code: true, status: true, createdById: true, _count: { select: { photos: true } } },
  });

  if (!complaint) throw notFound('Complaint not found');
  assertVisible(actor, complaint.createdById);

  if (complaint.status === 'RESOLVED') {
    throw conflict('A resolved complaint is closed and cannot take further photos', {
      reason: 'TERMINAL_STATUS',
    });
  }
  if (complaint._count.photos >= MAX_PHOTOS_PER_COMPLAINT) {
    throw conflict(`A complaint may have at most ${MAX_PHOTOS_PER_COMPLAINT} photos`, {
      reason: 'PHOTO_LIMIT_REACHED',
    });
  }

  return complaint;
}

export async function createUploadSignature(actor: Actor, id: string) {
  const complaint = await complaintOpenForPhotos(actor, id);
  return signUpload(complaint.code);
}

export async function attachPhoto(actor: Actor, id: string, publicId: string) {
  const complaint = await complaintOpenForPhotos(actor, id);

  // Without this an authenticated user could attach an image uploaded against
  // any other complaint, since public ids are otherwise unconstrained input.
  if (!publicId.startsWith(`${folderFor(complaint.code)}/`)) {
    throw forbidden('That image was not uploaded for this complaint');
  }

  const resource = await fetchResource(publicId);
  assertAcceptable(resource);

  const { url, thumbnailUrl } = deliveryUrls(publicId);

  return prisma.$transaction(async (tx) => {
    const photo = await tx.complaintPhoto.create({
      data: {
        complaintId: id,
        publicId,
        url,
        thumbnailUrl,
        width: resource.width,
        height: resource.height,
        bytes: resource.bytes,
        format: resource.format,
        uploadedById: actor.id,
      },
      select: photoSelect,
    });

    await tx.complaintEvent.create({
      data: {
        complaintId: id,
        type: 'PHOTO_ADDED',
        actorId: actor.id,
        actorRole: actor.role,
        toValue: publicId,
      },
    });

    return photo;
  });
}
