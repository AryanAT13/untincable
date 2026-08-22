'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { Alert, Button, Card, Field, Input, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/complaints';
import { createNotice, deleteNotice, listNotices, type Notice } from '@/lib/notices';

export default function NoticesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const [showExpired, setShowExpired] = useState(false);
  const [composing, setComposing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['notices', showExpired],
    queryFn: () => listNotices(showExpired),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notices'] });

  const publish = useMutation({
    mutationFn: createNotice,
    onSuccess: async () => {
      setComposing(false);
      await refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  const remove = useMutation({
    mutationFn: deleteNotice,
    onSuccess: refresh,
    onError: (err: Error) => setError(err.message),
  });

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const expires = String(form.get('expiresAt') ?? '');
    setError(null);
    publish.mutate({
      title: String(form.get('title')),
      body: String(form.get('body')),
      isImportant: form.get('isImportant') === 'on',
      expiresAt: expires ? `${expires}T23:59:59.999Z` : undefined,
    });
  }

  return (
    <AppShell>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">Notice board</h1>
        {isAdmin && (
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={showExpired}
                onChange={(event) => setShowExpired(event.target.checked)}
                className="size-4 rounded border-slate-300"
              />
              Show expired
            </label>
            <Button onClick={() => setComposing((open) => !open)}>
              {composing ? 'Cancel' : 'Post a notice'}
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {composing && (
        <Card className="mb-4">
          <form onSubmit={onSubmit} className="space-y-4">
            <Field label="Title">
              <Input name="title" required minLength={3} maxLength={160} autoFocus />
            </Field>

            <Field label="Notice">
              <textarea
                name="body"
                required
                minLength={10}
                maxLength={8000}
                rows={5}
                className="w-full rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-300 focus:ring-2 focus:ring-slate-900 focus:outline-none"
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Expires on (optional)">
                <Input name="expiresAt" type="date" />
              </Field>
              <label className="flex items-end gap-2 pb-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  name="isImportant"
                  className="size-4 rounded border-slate-300"
                />
                Important — pins it and emails every resident
              </label>
            </div>

            <Button type="submit" disabled={publish.isPending}>
              {publish.isPending ? 'Publishing…' : 'Publish notice'}
            </Button>
          </form>
        </Card>
      )}

      {isLoading && <Spinner />}

      {data?.items.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">There are no notices at the moment.</p>
        </Card>
      )}

      <ul className="space-y-3">
        {data?.items.map((notice) => (
          <li key={notice.id}>
            <NoticeCard
              notice={notice}
              isAdmin={isAdmin}
              onDelete={() => remove.mutate(notice.id)}
              deleting={remove.isPending}
            />
          </li>
        ))}
      </ul>
    </AppShell>
  );
}

function NoticeCard({
  notice,
  isAdmin,
  onDelete,
  deleting,
}: {
  notice: Notice;
  isAdmin: boolean;
  onDelete: () => void;
  deleting: boolean;
}) {
  return (
    <Card className={notice.isImportant ? 'ring-2 ring-amber-300' : undefined}>
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        {notice.isImportant && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 ring-1 ring-amber-300 ring-inset">
            Pinned · Important
          </span>
        )}
        {notice.isExpired && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-300 ring-inset">
            Expired
          </span>
        )}
      </div>

      <h2 className="font-medium text-slate-900">{notice.title}</h2>
      <p className="mt-1.5 text-sm whitespace-pre-wrap text-slate-700">{notice.body}</p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">
          {notice.postedBy.name} · {formatDateTime(notice.createdAt)}
          {notice.expiresAt && ` · expires ${formatDateTime(notice.expiresAt)}`}
        </p>
        {isAdmin && (
          <Button variant="ghost" onClick={onDelete} disabled={deleting}>
            Remove
          </Button>
        )}
      </div>
    </Card>
  );
}
