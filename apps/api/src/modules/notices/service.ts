import { prisma } from '../../db.js';
import { notFound } from '../../lib/errors.js';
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
  const notice = await prisma.notice.create({
    data: { ...input, createdById: actor.id },
    select: noticeSelect,
  });

  return toResponse(notice);
}

export async function updateNotice(id: string, input: UpdateNoticeInput) {
  if (!(await prisma.notice.findUnique({ where: { id }, select: { id: true } }))) {
    throw notFound('Notice not found');
  }

  return toResponse(
    await prisma.notice.update({ where: { id }, data: input, select: noticeSelect }),
  );
}

export async function deleteNotice(id: string) {
  if (!(await prisma.notice.findUnique({ where: { id }, select: { id: true } }))) {
    throw notFound('Notice not found');
  }

  await prisma.notice.delete({ where: { id } });
}
