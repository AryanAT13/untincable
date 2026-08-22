import { prisma } from '../../db.js';
import { notFound } from '../../lib/errors.js';
import { enqueueEmails } from '../notifications/queue.js';
import type { Role } from '../../generated/prisma/enums.js';
import type { CreateNoticeInput, UpdateNoticeInput } from './schemas.js';

type Actor = { id: string; role: Role };

const noticeSelect = {
  id: true,
  title: true,
  body: true,
  isImportant: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true } },
} as const;

type NoticeRow = {
  id: string;
  title: string;
  body: string;
  isImportant: boolean;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; name: string };
};

function toResponse(row: NoticeRow, now = new Date()) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    isImportant: row.isImportant,
    expiresAt: row.expiresAt,
    isExpired: row.expiresAt !== null && row.expiresAt < now,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    postedBy: row.createdBy,
  };
}

/**
 * Important notices are pinned above the rest, then newest first. Residents never
 * see expired notices; an admin can ask for them to review what was published.
 */
export async function listNotices(actor: Actor, includeExpired: boolean) {
  const showExpired = includeExpired && actor.role === 'ADMIN';

  const rows = await prisma.notice.findMany({
    where: showExpired ? {} : { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    select: noticeSelect,
    orderBy: [{ isImportant: 'desc' }, { createdAt: 'desc' }],
  });

  return { items: rows.map((row) => toResponse(row)) };
}

export async function createNotice(actor: Actor, input: CreateNoticeInput) {
  return prisma.$transaction(async (tx) => {
    const notice = await tx.notice.create({
      data: { ...input, createdById: actor.id },
      select: noticeSelect,
    });

    if (input.isImportant) await fanOutNotice(tx, notice);

    return toResponse(notice);
  });
}

/** Only residents, and only those who have not opted out. */
async function fanOutNotice(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  notice: { id: string; title: string; body: string },
) {
  const recipients = await tx.user.findMany({
    where: { role: 'RESIDENT', notifyImportantNotice: true },
    select: { id: true, name: true, email: true },
  });

  await enqueueEmails(
    tx,
    recipients.map((recipient) => ({
      dedupeKey: `notice:${notice.id}:${recipient.id}`,
      recipientId: recipient.id,
      to: recipient.email,
      template: 'IMPORTANT_NOTICE' as const,
      payload: {
        recipientName: recipient.name,
        noticeTitle: notice.title,
        noticeBody: notice.body,
      },
    })),
  );
}

export async function updateNotice(id: string, input: UpdateNoticeInput) {
  const existing = await prisma.notice.findUnique({
    where: { id },
    select: { id: true, isImportant: true },
  });
  if (!existing) throw notFound('Notice not found');

  return prisma.$transaction(async (tx) => {
    const notice = await tx.notice.update({ where: { id }, data: input, select: noticeSelect });

    // Promoting an existing notice to important should reach residents too. The
    // dedupe key is per notice and recipient, so re-promoting sends nothing new.
    if (!existing.isImportant && notice.isImportant) await fanOutNotice(tx, notice);

    return toResponse(notice);
  });
}

export async function deleteNotice(id: string) {
  if (!(await prisma.notice.findUnique({ where: { id }, select: { id: true } }))) {
    throw notFound('Notice not found');
  }

  await prisma.notice.delete({ where: { id } });
}
