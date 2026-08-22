'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { Alert, Button, Card, Spinner } from '@/components/ui';
import { formatDate } from '@/lib/complaints';
import { listResidents, setResidentVerification } from '@/lib/residents';

export default function ResidentsPage() {
  const queryClient = useQueryClient();
  const [pendingOnly, setPendingOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['residents', pendingOnly],
    queryFn: () => listResidents(pendingOnly),
  });

  const verify = useMutation({
    mutationFn: ({ id, isVerified }: { id: string; isVerified: boolean }) =>
      setResidentVerification(id, isVerified),
    onMutate: () => setError(null),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['residents'] }),
    onError: (err: Error) => setError(err.message),
  });

  const awaiting = data?.items.filter((r) => !r.isVerified).length ?? 0;

  return (
    <AppShell role="ADMIN">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">Residents</h1>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={pendingOnly}
            onChange={(event) => setPendingOnly(event.target.checked)}
            className="size-4 rounded border-slate-300"
          />
          Awaiting confirmation only
        </label>
      </div>
      <p className="mb-4 text-sm text-slate-600">
        Registration is open, so a resident claims a flat rather than proving one. Confirming the
        claim is what makes a complaint attributable to a real flat.
        {awaiting > 0 && ` ${awaiting} awaiting confirmation.`}
      </p>

      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {isLoading && <Spinner />}

      {data?.items.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">
            {pendingOnly ? 'Every resident has been confirmed.' : 'No residents registered yet.'}
          </p>
        </Card>
      )}

      <ul className="space-y-2">
        {data?.items.map((resident) => (
          <li key={resident.id}>
            <Card className={resident.isVerified ? undefined : 'ring-amber-300'}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{resident.name}</span>
                    {resident.isVerified ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200 ring-inset">
                        Confirmed
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 ring-1 ring-amber-300 ring-inset">
                        Awaiting confirmation
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {resident.tower && resident.flatNumber
                      ? `Flat ${resident.tower}-${resident.flatNumber}`
                      : 'No flat given'}{' '}
                    · {resident.email}
                    {resident.phone && ` · ${resident.phone}`}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {resident.complaintCount} complaint{resident.complaintCount === 1 ? '' : 's'} ·
                    registered {formatDate(resident.createdAt)}
                  </p>
                </div>

                <Button
                  variant={resident.isVerified ? 'ghost' : 'primary'}
                  disabled={verify.isPending}
                  onClick={() =>
                    verify.mutate({ id: resident.id, isVerified: !resident.isVerified })
                  }
                >
                  {resident.isVerified ? 'Withdraw' : 'Confirm flat'}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}
