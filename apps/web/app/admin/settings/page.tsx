'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { Alert, Button, Card, Field, Input, Spinner } from '@/components/ui';
import { getSettings, updateSettings } from '@/lib/settings';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const { data, isLoading } = useQuery({ queryKey: ['settings'], queryFn: getSettings });

  const save = useMutation({
    mutationFn: updateSettings,
    onMutate: () => {
      setError(null);
      setSaved(false);
    },
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      await queryClient.invalidateQueries({ queryKey: ['complaints'] });
    },
    onError: (err: Error) => setError(err.message),
  });

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      societyName: String(form.get('societyName')),
      overdueDaysHigh: Number(form.get('overdueDaysHigh')),
      overdueDaysMedium: Number(form.get('overdueDaysMedium')),
      overdueDaysLow: Number(form.get('overdueDaysLow')),
    });
  }

  return (
    <AppShell role="ADMIN">
      <h1 className="mb-1 text-xl font-semibold text-slate-900">Society settings</h1>
      <p className="mb-4 text-sm text-slate-600">
        Overdue thresholds apply to complaints raised after a change. Existing complaints keep the
        deadline they were originally given, so past SLA decisions stay accurate.
      </p>

      {isLoading && <Spinner />}

      {data && (
        <Card className="max-w-xl">
          <form onSubmit={onSubmit} className="space-y-4">
            {error && <Alert>{error}</Alert>}
            {saved && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">
                Settings saved.
              </p>
            )}

            <Field label="Society name">
              <Input name="societyName" defaultValue={data.societyName} required minLength={2} />
            </Field>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-700">
                Days before a complaint is overdue
              </legend>
              <div className="grid grid-cols-3 gap-3">
                <Field label="High">
                  <Input
                    name="overdueDaysHigh"
                    type="number"
                    min={1}
                    max={365}
                    defaultValue={data.overdueDaysHigh}
                    required
                  />
                </Field>
                <Field label="Medium">
                  <Input
                    name="overdueDaysMedium"
                    type="number"
                    min={1}
                    max={365}
                    defaultValue={data.overdueDaysMedium}
                    required
                  />
                </Field>
                <Field label="Low">
                  <Input
                    name="overdueDaysLow"
                    type="number"
                    min={1}
                    max={365}
                    defaultValue={data.overdueDaysLow}
                    required
                  />
                </Field>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                A higher priority must not be allowed more days than a lower one.
              </p>
            </fieldset>

            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save settings'}
            </Button>
          </form>
        </Card>
      )}
    </AppShell>
  );
}
