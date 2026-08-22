'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { AgeBar, LegendItem, SplitBar, StatTile, criticalColour, seriesColour } from '@/components/charts';
import { Card, Spinner } from '@/components/ui';
import { formatDate, humanise } from '@/lib/complaints';
import { formatHours, getDashboard } from '@/lib/dashboard';

export default function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboard,
    refetchInterval: 60_000,
  });

  return (
    <AppShell role="ADMIN">
      <h1 className="mb-4 text-xl font-semibold text-slate-900">Dashboard</h1>

      {isLoading && <Spinner />}
      {error && <Card>Could not load the dashboard. Please refresh the page.</Card>}

      {data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatTile label="All complaints" value={data.totals.all} />
            <StatTile label="Open" value={data.totals.open} />
            <StatTile label="In progress" value={data.totals.inProgress} />
            <StatTile label="Resolved" value={data.totals.resolved} />
            <StatTile label="Overdue" value={data.totals.overdue} tone="critical" />
            <StatTile label="Flagged" value={data.totals.escalated} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Complaints by category</h2>
                <div className="flex gap-3">
                  <LegendItem colour={seriesColour} label="Within deadline" />
                  <LegendItem colour={criticalColour} label="Overdue" />
                </div>
              </div>
              <p className="mb-4 text-xs text-slate-500">
                Every complaint raised, split by whether it is still inside its deadline.
              </p>

              {data.byCategory.length === 0 ? (
                <p className="text-sm text-slate-600">No complaints yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.byCategory.map((row) => (
                    <SplitBar
                      key={row.category}
                      label={humanise(row.category)}
                      within={row.count - row.overdue}
                      overdue={row.overdue}
                      max={Math.max(...data.byCategory.map((c) => c.count))}
                    />
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <h2 className="mb-1 text-sm font-semibold text-slate-900">
                How long open complaints have been waiting
              </h2>
              <p className="mb-4 text-xs text-slate-500">
                Unresolved complaints only, by how long ago they were raised.
              </p>

              <div className="space-y-2.5">
                {data.aging.map((row, index) => (
                  <AgeBar
                    key={row.bucket}
                    label={row.bucket}
                    value={row.count}
                    index={index}
                    max={Math.max(1, ...data.aging.map((b) => b.count))}
                  />
                ))}
              </div>

              <div className="mt-5 border-t border-slate-200 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  Resolution time, last 30 days
                </h3>
                <div className="grid grid-cols-3 gap-3">
                  <Figure label="Median" value={formatHours(data.resolution.medianHours)} />
                  <Figure label="90th percentile" value={formatHours(data.resolution.p90Hours)} />
                  <Figure
                    label="Met deadline"
                    value={
                      data.resolution.withinDeadlinePercent === null
                        ? '—'
                        : `${data.resolution.withinDeadlinePercent}%`
                    }
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Based on {data.resolution.resolvedLast30Days} resolved complaint
                  {data.resolution.resolvedLast30Days === 1 ? '' : 's'}.
                </p>
              </div>
            </Card>
          </div>

          <Card>
            <h2 className="mb-1 text-sm font-semibold text-slate-900">Recurring problem areas</h2>
            <p className="mb-4 text-xs text-slate-500">
              A tower reporting the same category more than once in the last {data.windowDays} days.
              These are the issues that keep coming back rather than one-off faults.
            </p>

            {data.recurring.length === 0 ? (
              <p className="text-sm text-slate-600">
                Nothing is recurring in the last {data.windowDays} days.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                      <th className="pb-2 font-medium">Tower</th>
                      <th className="pb-2 font-medium">Category</th>
                      <th className="pb-2 text-right font-medium">Reports</th>
                      <th className="pb-2 text-right font-medium">Still open</th>
                      <th className="pb-2 text-right font-medium">Last reported</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recurring.map((row) => (
                      <tr key={`${row.tower}-${row.category}`} className="border-b border-slate-100">
                        <td className="py-2 font-medium text-slate-900">{row.tower}</td>
                        <td className="py-2 text-slate-700">{humanise(row.category)}</td>
                        <td className="py-2 text-right tabular-nums text-slate-900">{row.count}</td>
                        <td className="py-2 text-right tabular-nums text-slate-700">
                          {row.openCount}
                        </td>
                        <td className="py-2 text-right text-slate-500">
                          {formatDate(row.lastReportedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <p className="text-xs text-slate-500">
            <Link href="/admin" className="underline">
              Open the complaint queue
            </Link>{' '}
            to act on any of this.
          </p>
        </div>
      )}
    </AppShell>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold text-slate-900">{value}</p>
    </div>
  );
}
