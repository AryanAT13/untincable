import { prisma } from '../../db.js';
import type { ComplaintCategory, ComplaintStatus } from '../../generated/prisma/enums.js';
import { getSettings } from '../complaints/sla.js';

type CountRow = { key: string; count: bigint };

const asNumber = (value: bigint | number | null) => (value === null ? 0 : Number(value));

export async function buildDashboard() {
  const settings = await getSettings();
  const now = new Date();
  const windowStart = new Date(now.getTime() - settings.recurrenceWindowDays * 86_400_000);

  const [byStatusRaw, byCategoryRaw, overdue, escalated, aging, resolution, recurring] =
    await Promise.all([
      prisma.complaint.groupBy({ by: ['status'], _count: true }),
      prisma.complaint.groupBy({ by: ['category'], _count: true }),
      prisma.complaint.count({ where: { status: { not: 'RESOLVED' }, dueAt: { lt: now } } }),
      prisma.complaint.count({ where: { escalatedAt: { not: null } } }),

      // Days a still-unresolved complaint has been open, in buckets.
      prisma.$queryRaw<CountRow[]>`
        SELECT bucket AS key, count(*) AS count FROM (
          SELECT CASE
            WHEN now() - "createdAt" < interval '3 days'  THEN '0-2 days'
            WHEN now() - "createdAt" < interval '8 days'  THEN '3-7 days'
            WHEN now() - "createdAt" < interval '15 days' THEN '8-14 days'
            ELSE '15+ days'
          END AS bucket
          FROM "Complaint" WHERE status <> 'RESOLVED'
        ) buckets GROUP BY bucket`,

      prisma.$queryRaw<
        Array<{ resolved: bigint; median: number | null; p90: number | null; within: bigint }>
      >`
        SELECT count(*)                                                          AS resolved,
               percentile_cont(0.5) WITHIN GROUP (
                 ORDER BY EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 3600) AS median,
               percentile_cont(0.9) WITHIN GROUP (
                 ORDER BY EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 3600) AS p90,
               count(*) FILTER (WHERE "resolvedAt" <= "dueAt")                   AS within
          FROM "Complaint"
         WHERE "resolvedAt" IS NOT NULL
           AND "resolvedAt" >= now() - interval '30 days'`,

      // A tower reporting the same category repeatedly is the "keeps coming back"
      // signal the objective asks for.
      prisma.$queryRaw<
        Array<{
          tower: string;
          category: ComplaintCategory;
          count: bigint;
          openCount: bigint;
          lastReportedAt: Date;
        }>
      >`
        SELECT tower,
               category,
               count(*)                                        AS count,
               count(*) FILTER (WHERE status <> 'RESOLVED')     AS "openCount",
               max("createdAt")                                AS "lastReportedAt"
          FROM "Complaint"
         WHERE tower IS NOT NULL AND "createdAt" >= ${windowStart}
         GROUP BY tower, category
        HAVING count(*) >= 2
         ORDER BY count(*) DESC, max("createdAt") DESC
         LIMIT 8`,
    ]);

  const statusCounts = new Map(byStatusRaw.map((row) => [row.status, row._count]));
  const categoryOverdue = await prisma.complaint.groupBy({
    by: ['category'],
    where: { status: { not: 'RESOLVED' }, dueAt: { lt: now } },
    _count: true,
  });
  const overdueByCategory = new Map(categoryOverdue.map((row) => [row.category, row._count]));

  const open = statusCounts.get('OPEN') ?? 0;
  const inProgress = statusCounts.get('IN_PROGRESS') ?? 0;
  const resolved = statusCounts.get('RESOLVED') ?? 0;
  const stats = resolution[0];
  const resolvedLast30Days = asNumber(stats?.resolved ?? 0);

  return {
    totals: { all: open + inProgress + resolved, open, inProgress, resolved, overdue, escalated },

    byStatus: (['OPEN', 'IN_PROGRESS', 'RESOLVED'] as ComplaintStatus[]).map((status) => ({
      status,
      count: statusCounts.get(status) ?? 0,
    })),

    byCategory: byCategoryRaw
      .map((row) => ({
        category: row.category,
        count: row._count,
        overdue: overdueByCategory.get(row.category) ?? 0,
      }))
      .sort((a, b) => b.count - a.count),

    aging: ['0-2 days', '3-7 days', '8-14 days', '15+ days'].map((bucket) => ({
      bucket,
      count: asNumber(aging.find((row) => row.key === bucket)?.count ?? 0),
    })),

    resolution: {
      resolvedLast30Days,
      medianHours: stats?.median === null ? null : Math.round((stats?.median ?? 0) * 10) / 10,
      p90Hours: stats?.p90 === null ? null : Math.round((stats?.p90 ?? 0) * 10) / 10,
      withinDeadlinePercent:
        resolvedLast30Days === 0
          ? null
          : Math.round((asNumber(stats?.within ?? 0) / resolvedLast30Days) * 1000) / 10,
    },

    recurring: recurring.map((row) => ({
      tower: row.tower,
      category: row.category,
      count: asNumber(row.count),
      openCount: asNumber(row.openCount),
      lastReportedAt: row.lastReportedAt,
    })),

    windowDays: settings.recurrenceWindowDays,
  };
}

type Actor = { id: string; role: 'RESIDENT' | 'ADMIN' };

/**
 * Complaints that look like the same recurring problem: the explicit follow-up
 * chain, plus others in the same category and tower inside the recurrence window.
 * A resident sees only their own, so this never becomes a way to read a
 * neighbour's complaints.
 */
export async function relatedComplaints(actor: Actor, id: string) {
  const settings = await getSettings();

  const complaint = await prisma.complaint.findUnique({
    where: { id },
    select: {
      id: true,
      category: true,
      tower: true,
      createdById: true,
      followUpOfId: true,
      followUps: { select: { id: true } },
    },
  });

  if (!complaint) return null;
  if (actor.role !== 'ADMIN' && complaint.createdById !== actor.id) return null;

  const chainIds = [
    ...(complaint.followUpOfId ? [complaint.followUpOfId] : []),
    ...complaint.followUps.map((child) => child.id),
  ];

  const windowStart = new Date(Date.now() - settings.recurrenceWindowDays * 86_400_000);
  const visibility = actor.role === 'ADMIN' ? {} : { createdById: actor.id };

  const [chain, siblings] = await Promise.all([
    chainIds.length
      ? prisma.complaint.findMany({
          where: { id: { in: chainIds }, ...visibility },
          select: relatedSelect,
        })
      : Promise.resolve([]),
    complaint.tower
      ? prisma.complaint.findMany({
          where: {
            id: { not: id, notIn: chainIds },
            category: complaint.category,
            tower: complaint.tower,
            createdAt: { gte: windowStart },
            ...visibility,
          },
          select: relatedSelect,
          orderBy: { createdAt: 'desc' },
          take: 10,
        })
      : Promise.resolve([]),
  ]);

  const items = [
    ...chain.map((row) => ({ ...row, relation: 'FOLLOW_UP_CHAIN' as const })),
    ...siblings.map((row) => ({ ...row, relation: 'SAME_CATEGORY_AND_TOWER' as const })),
  ].map(({ createdById, ...row }) => ({ ...row, isMine: createdById === actor.id }));

  return { items, windowDays: settings.recurrenceWindowDays };
}

const relatedSelect = {
  id: true,
  code: true,
  title: true,
  status: true,
  createdAt: true,
  resolvedAt: true,
  createdById: true,
} as const;
