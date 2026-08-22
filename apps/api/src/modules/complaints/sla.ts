import { prisma } from '../../db.js';
import type { Settings } from '../../generated/prisma/client.js';
import type { Priority } from '../../generated/prisma/enums.js';

const THRESHOLD_FIELD = {
  HIGH: 'overdueDaysHigh',
  MEDIUM: 'overdueDaysMedium',
  LOW: 'overdueDaysLow',
} as const satisfies Record<Priority, keyof Settings>;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getSettings(): Promise<Settings> {
  const existing = await prisma.settings.findUnique({ where: { id: 1 } });
  return existing ?? prisma.settings.create({ data: { id: 1 } });
}

/** The deadline a complaint is given. Stored, so it survives later threshold edits. */
export function dueDateFor(priority: Priority, settings: Settings, from = new Date()): Date {
  return new Date(from.getTime() + settings[THRESHOLD_FIELD[priority]] * DAY_MS);
}

/** Derived, never stored: a stored flag goes stale the moment a threshold changes. */
export function isOverdue(
  complaint: { status: string; dueAt: Date },
  now = new Date(),
): boolean {
  return complaint.status !== 'RESOLVED' && now > complaint.dueAt;
}

/** Whole days past the deadline; 0 when not overdue. Drives the queue label. */
export function overdueByDays(complaint: { status: string; dueAt: Date }, now = new Date()): number {
  if (!isOverdue(complaint, now)) return 0;
  return Math.floor((now.getTime() - complaint.dueAt.getTime()) / DAY_MS);
}
