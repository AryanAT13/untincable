'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { Button, Card, Field, Select, Spinner } from '@/components/ui';
import { formatDateTime } from '@/lib/complaints';
import { drainEmails, listEmails, type EmailStatus } from '@/lib/notifications';

const STATUS_STYLES: Record<EmailStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-800 ring-amber-200',
  SENT: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  FAILED: 'bg-red-50 text-red-800 ring-red-200',
};

export default function EmailLogPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<EmailStatus | ''>('');
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ['emails', status, page],
    queryFn: () => listEmails(status, page),
    refetchInterval: 15_000,
  });

  const drain = useMutation({
    mutationFn: drainEmails,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['emails'] }),
  });

  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <AppShell role="ADMIN">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">Email delivery log</h1>
        <Button onClick={() => drain.mutate()} disabled={drain.isPending}>
          {drain.isPending ? 'Processing…' : 'Process queue now'}
        </Button>
      </div>
      <p className="mb-4 text-sm text-slate-600">
        Every message the system queued, with its delivery attempts and the provider&apos;s
        message id. A message marked sent but never received was filtered by the recipient&apos;s
        mail provider, which is a different problem from one that failed to send.
      </p>

      {data && (
        <>
          <div className="mb-4 grid grid-cols-3 gap-3">
            <Stat label="Pending" value={data.counts.pending} />
            <Stat label="Sent" value={data.counts.sent} />
            <Stat label="Failed" value={data.counts.failed} />
          </div>

          <Card className="mb-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Status">
                <Select
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value as EmailStatus | '');
                    setPage(1);
                  }}
                >
                  <option value="">All</option>
                  <option value="PENDING">Pending</option>
                  <option value="SENT">Sent</option>
                  <option value="FAILED">Failed</option>
                </Select>
              </Field>
              <div className="flex items-end">
                <p className="pb-2 text-xs text-slate-500">
                  Sending through <strong>{data.driver}</strong>
                  {data.driver === 'console' &&
                    ' — no credentials configured, so messages are written to the server log instead of sent'}
                </p>
              </div>
            </div>
          </Card>
        </>
      )}

      {isLoading && <Spinner />}

      {data?.items.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">
            No messages yet. Changing a complaint&apos;s status or posting an important notice
            queues one.
          </p>
        </Card>
      )}

      <ul className="space-y-2">
        {data?.items.map((email) => (
          <li key={email.id}>
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[email.status]}`}
                >
                  {email.status.toLowerCase()}
                </span>
                <span className="text-xs text-slate-500">
                  {email.attempts} attempt{email.attempts === 1 ? '' : 's'}
                </span>
                <span className="text-xs text-slate-500">{email.template.toLowerCase()}</span>
              </div>

              <p className="mt-1.5 text-sm font-medium text-slate-900">{email.subject}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                to {email.recipient?.name ?? email.to} ({email.to}) · queued{' '}
                {formatDateTime(email.createdAt)}
                {email.sentAt && ` · sent ${formatDateTime(email.sentAt)}`}
              </p>

              {email.providerId && (
                <p className="mt-1 font-mono text-xs text-slate-400">id {email.providerId}</p>
              )}
              {email.lastError && (
                <p className="mt-1.5 rounded-md bg-red-50 px-2 py-1.5 text-xs text-red-800">
                  {email.lastError}
                </p>
              )}
              {email.status === 'PENDING' && email.attempts > 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  Next attempt {formatDateTime(email.nextAttemptAt)}
                </p>
              )}
            </Card>
          </li>
        ))}
      </ul>

      {lastPage > 1 && (
        <div className="mt-4 flex items-center justify-between gap-4">
          <button
            type="button"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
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
            onClick={() => setPage((p) => p + 1)}
            className="h-10 rounded-lg px-4 text-sm font-medium text-slate-700 ring-1 ring-slate-300 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </AppShell>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold text-slate-900">{value}</p>
    </div>
  );
}
