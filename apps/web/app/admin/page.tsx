'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { EscalatedBadge, OverdueBadge, PriorityBadge, StatusBadge } from '@/components/badges';
import { Card, Field, Select, Spinner } from '@/components/ui';
import {
  CATEGORIES,
  STATUSES,
  formatDate,
  formatDaysFromNow,
  humanise,
  listComplaints,
  type Category,
  type ComplaintFilters,
  type ComplaintStatus,
} from '@/lib/complaints';

const PAGE_SIZE = 20;

export default function AdminPage() {
  const [filters, setFilters] = useState<ComplaintFilters>({ status: '', category: '' });
  const [page, setPage] = useState(1);

  const { data, isLoading, error } = useQuery({
    queryKey: ['complaints', 'all', filters, page],
    queryFn: () => listComplaints({ ...filters, page, pageSize: PAGE_SIZE }),
  });

  function update(patch: ComplaintFilters) {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  }

  const lastPage = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <AppShell role="ADMIN">
      <h1 className="mb-4 text-xl font-semibold text-slate-900">Complaint queue</h1>

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-5">
          <Field label="Status">
            <Select
              value={filters.status ?? ''}
              onChange={(event) => update({ status: event.target.value as ComplaintStatus | '' })}
            >
              <option value="">All statuses</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {humanise(status)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Category">
            <Select
              value={filters.category ?? ''}
              onChange={(event) => update({ category: event.target.value as Category | '' })}
            >
              <option value="">All categories</option>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {humanise(category)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Overdue">
            <Select
              value={filters.overdue ?? ''}
              onChange={(event) =>
                update({ overdue: event.target.value as 'true' | 'false' | '' })
              }
            >
              <option value="">Any</option>
              <option value="true">Overdue only</option>
              <option value="false">Within deadline</option>
            </Select>
          </Field>

          <Field label="Raised from">
            <input
              type="date"
              value={filters.from?.slice(0, 10) ?? ''}
              onChange={(event) =>
                update({ from: event.target.value ? `${event.target.value}T00:00:00.000Z` : '' })
              }
              className="w-full rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-300 focus:ring-2 focus:ring-slate-900 focus:outline-none"
            />
          </Field>

          <Field label="Raised until">
            <input
              type="date"
              value={filters.to?.slice(0, 10) ?? ''}
              onChange={(event) =>
                update({ to: event.target.value ? `${event.target.value}T23:59:59.999Z` : '' })
              }
              className="w-full rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-300 focus:ring-2 focus:ring-slate-900 focus:outline-none"
            />
          </Field>
        </div>
      </Card>

      {isLoading && <Spinner />}
      {error && <Card>Could not load the queue. Please refresh the page.</Card>}

      {data && (
        <>
          <p className="mb-3 text-sm text-slate-600">
            {data.total} complaint{data.total === 1 ? '' : 's'} · flagged first, then by
            resolution deadline, so the most overdue work is at the top
          </p>

          {data.items.length === 0 && (
            <Card>
              <p className="text-sm text-slate-600">No complaints match these filters.</p>
            </Card>
          )}

          <ul className="space-y-3">
            {data.items.map((complaint) => (
              <li key={complaint.id}>
                <Link
                  href={`/complaints/${complaint.id}`}
                  className="block rounded-xl bg-white p-4 ring-1 ring-slate-200 transition hover:ring-slate-400"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-500">#{complaint.code}</span>
                    <StatusBadge status={complaint.status} />
                    <PriorityBadge priority={complaint.priority} />
                    {complaint.isOverdue && <OverdueBadge />}
                    {complaint.escalatedAt && <EscalatedBadge />}
                  </div>
                  <p className="mt-1.5 font-medium text-slate-900">{complaint.title}</p>
                  {complaint.status !== 'RESOLVED' && (
                    <p
                      className={`mt-1 text-xs ${complaint.isOverdue ? 'font-medium text-red-700' : 'text-slate-500'}`}
                    >
                      {complaint.isOverdue
                        ? `Overdue by ${complaint.overdueByDays} day${complaint.overdueByDays === 1 ? '' : 's'}`
                        : `Due ${formatDaysFromNow(complaint.dueAt)}`}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-slate-500">
                    {humanise(complaint.category)}
                    {complaint.tower && complaint.flatNumber
                      ? ` · Flat ${complaint.tower}-${complaint.flatNumber}`
                      : ''}
                    {` · ${complaint.raisedBy.name} · raised ${formatDate(complaint.createdAt)}`}
                  </p>
                </Link>
              </li>
            ))}
          </ul>

          {lastPage > 1 && (
            <div className="mt-4 flex items-center justify-between gap-4">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((current) => current - 1)}
                className="h-10 rounded-lg px-4 text-sm font-medium text-slate-700 ring-1 ring-slate-300 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-sm text-slate-600">
                Page {page} of {lastPage}
              </span>
              <button
                type="button"
                disabled={page >= lastPage}
                onClick={() => setPage((current) => current + 1)}
                className="h-10 rounded-lg px-4 text-sm font-medium text-slate-700 ring-1 ring-slate-300 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
