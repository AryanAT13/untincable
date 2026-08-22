'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { Alert, Card, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { updatePreferences } from '@/lib/notifications';

export default function AccountPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: updatePreferences,
    onMutate: () => setError(null),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session'] }),
    onError: (err: Error) => setError(err.message),
  });

  if (!user) {
    return (
      <AppShell>
        <Spinner />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <h1 className="mb-4 text-xl font-semibold text-slate-900">My account</h1>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Details</h2>
          <dl className="space-y-2 text-sm">
            <Row label="Name" value={user.name} />
            <Row label="Email" value={user.email} />
            <Row
              label="Flat"
              value={user.tower && user.flatNumber ? `${user.tower}-${user.flatNumber}` : 'Not set'}
            />
            <Row label="Role" value={user.role === 'ADMIN' ? 'Administrator' : 'Resident'} />
            <Row label="Flat confirmed" value={user.isVerified ? 'Yes' : 'Awaiting an administrator'} />
          </dl>
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-900">Email notifications</h2>
          <p className="mb-3 text-xs text-slate-600">
            Turning one off stops future messages; anything already queued still goes out.
          </p>

          {error && (
            <div className="mb-3">
              <Alert>{error}</Alert>
            </div>
          )}

          <div className="space-y-3">
            <Toggle
              label="When one of my complaints changes status"
              checked={user.notifyStatusChange}
              disabled={save.isPending}
              onChange={(notifyStatusChange) => save.mutate({ notifyStatusChange })}
            />
            <Toggle
              label="When an important notice is posted"
              checked={user.notifyImportantNotice}
              disabled={save.isPending}
              onChange={(notifyImportantNotice) => save.mutate({ notifyImportantNotice })}
            />
          </div>
        </Card>
      </div>
    </AppShell>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-900">{value}</dd>
    </div>
  );
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 text-sm text-slate-700">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 rounded border-slate-300"
      />
      {label}
    </label>
  );
}
