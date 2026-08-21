'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { OverdueBadge, StatusBadge } from '@/components/badges';
import { Card, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatDate, humanise, listComplaints } from '@/lib/complaints';

export default function ResidentPage() {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({
    queryKey: ['complaints', 'mine'],
    queryFn: () => listComplaints({ pageSize: 100 }),
  });

  return (
    <AppShell role="RESIDENT">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-slate-900">My complaints</h1>
        <Link
          href="/resident/new"
          className="inline-flex h-10 shrink-0 items-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
        >
          Raise a complaint
        </Link>
      </div>

      {user && !user.isVerified && (
        <Card className="mb-4 bg-amber-50 ring-amber-200">
          <p className="text-sm text-amber-900">
            Your flat is awaiting confirmation by an administrator. You can still raise complaints.
          </p>
        </Card>
      )}

      {isLoading && <Spinner />}
      {error && <Card>Could not load your complaints. Please refresh the page.</Card>}

      {data?.items.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">
            You have not raised any complaints yet.
          </p>
        </Card>
      )}

      <ul className="space-y-3">
        {data?.items.map((complaint) => (
          <li key={complaint.id}>
            <Link
              href={`/complaints/${complaint.id}`}
              className="block rounded-xl bg-white p-4 ring-1 ring-slate-200 transition hover:ring-slate-400"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">#{complaint.code}</span>
                <StatusBadge status={complaint.status} />
                {complaint.isOverdue && <OverdueBadge />}
              </div>
              <p className="mt-1.5 font-medium text-slate-900">{complaint.title}</p>
              <p className="mt-1 text-xs text-slate-500">
                {humanise(complaint.category)} · raised {formatDate(complaint.createdAt)}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
