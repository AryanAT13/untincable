'use client';

import { AppShell } from '@/components/app-shell';
import { Card } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function ResidentPage() {
  const { user } = useAuth();

  return (
    <AppShell role="RESIDENT">
      <h1 className="mb-4 text-xl font-semibold text-slate-900">My complaints</h1>

      {user && !user.isVerified && (
        <Card className="mb-4 bg-amber-50 ring-amber-200">
          <p className="text-sm text-amber-900">
            Your flat is awaiting confirmation by an administrator. You can still raise complaints.
          </p>
        </Card>
      )}

      <Card>
        <p className="text-sm text-slate-600">
          Complaint reporting and tracking arrive in the next phase.
        </p>
      </Card>
    </AppShell>
  );
}
