'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { AdminActions } from '@/components/admin-actions';
import { EscalatedBadge, OverdueBadge, PriorityBadge, StatusBadge } from '@/components/badges';
import { ComplaintTimeline } from '@/components/complaint-timeline';
import { Alert, Card, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import {
  addNote,
  changePriority,
  changeStatus,
  escalate,
  formatDateTime,
  formatDaysFromNow,
  getComplaint,
  humanise,
  type ComplaintStatus,
  type Priority,
} from '@/lib/complaints';

export default function ComplaintDetailPage() {
  const id = String(useParams().id);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const { data: complaint, isLoading } = useQuery({
    queryKey: ['complaint', id],
    queryFn: () => getComplaint(id),
  });

  const mutation = useMutation({
    mutationFn: async (action: { kind: string; value?: string; note?: string }) => {
      if (action.kind === 'status') await changeStatus(id, action.value as ComplaintStatus, action.note);
      if (action.kind === 'priority') await changePriority(id, action.value as Priority, action.note);
      if (action.kind === 'note') await addNote(id, action.note!);
      if (action.kind === 'escalate') await escalate(id, action.note);
    },
    onMutate: () => setError(null),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['complaint', id] });
      await queryClient.invalidateQueries({ queryKey: ['complaints'] });
    },
    onError: (err: Error) => setError(err.message),
  });

  if (isLoading) {
    return (
      <AppShell>
        <Spinner />
      </AppShell>
    );
  }

  if (!complaint) {
    return (
      <AppShell>
        <Card>
          <p className="text-sm text-slate-600">
            This complaint does not exist, or is not yours to view.
          </p>
        </Card>
      </AppShell>
    );
  }

  const isAdmin = user?.role === 'ADMIN';
  const isOwner = user?.id === complaint.raisedBy.id;

  return (
    <AppShell>
      <Link
        href={isAdmin ? '/admin' : '/resident'}
        className="mb-4 inline-block text-sm text-slate-600 hover:underline"
      >
        ← Back to {isAdmin ? 'the queue' : 'my complaints'}
      </Link>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-slate-500">#{complaint.code}</span>
        <StatusBadge status={complaint.status} />
        <PriorityBadge priority={complaint.priority} />
        {complaint.isOverdue && <OverdueBadge />}
        {complaint.escalatedAt && <EscalatedBadge />}
      </div>

      <h1 className="mb-1 text-xl font-semibold text-slate-900">{complaint.title}</h1>
      <p className="mb-4 text-sm text-slate-500">
        {humanise(complaint.category)}
        {complaint.tower && complaint.flatNumber && ` · Flat ${complaint.tower}-${complaint.flatNumber}`}
        {isAdmin && ` · ${complaint.raisedBy.name}`}
      </p>

      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Card>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Description</h2>
            <p className="text-sm whitespace-pre-wrap text-slate-700">{complaint.description}</p>
          </Card>

          <Card>
            <h2 className="mb-4 text-sm font-semibold text-slate-900">History</h2>
            <ComplaintTimeline
              events={complaint.events}
              dueAt={complaint.dueAt}
              isOverdue={complaint.isOverdue}
            />
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Resolution deadline</h2>
            <p className={`text-sm ${complaint.isOverdue ? 'text-red-700' : 'text-slate-700'}`}>
              {formatDateTime(complaint.dueAt)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {complaint.status === 'RESOLVED'
                ? `Resolved ${complaint.resolvedAt ? formatDateTime(complaint.resolvedAt) : ''}`
                : `Due ${formatDaysFromNow(complaint.dueAt)} · ${humanise(complaint.priority)} priority`}
            </p>
          </Card>

          {complaint.followUpOf && (
            <Card>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Follows up on</h2>
              <Link
                href={`/complaints/${complaint.followUpOf.id}`}
                className="text-sm text-slate-700 hover:underline"
              >
                #{complaint.followUpOf.code} — {complaint.followUpOf.title}
              </Link>
            </Card>
          )}

          {complaint.followUps.length > 0 && (
            <Card>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">
                Reported again as
              </h2>
              <ul className="space-y-1.5">
                {complaint.followUps.map((followUp) => (
                  <li key={followUp.id}>
                    <Link
                      href={`/complaints/${followUp.id}`}
                      className="text-sm text-slate-700 hover:underline"
                    >
                      #{followUp.code} — {followUp.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {isAdmin && (
            <AdminActions
              complaint={complaint}
              pending={mutation.isPending}
              onAction={(action) => mutation.mutate(action)}
            />
          )}

          {!isAdmin && isOwner && complaint.status === 'RESOLVED' && (
            <Card>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Problem came back?</h2>
              <p className="mb-3 text-xs text-slate-600">
                A resolved complaint stays closed so its history is preserved. Raise a linked
                follow-up instead.
              </p>
              <Link
                href={`/resident/new?followUpOf=${complaint.id}`}
                className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
              >
                Raise a follow-up
              </Link>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
