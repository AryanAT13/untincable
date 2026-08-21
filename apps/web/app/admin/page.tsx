'use client';

import { AppShell } from '@/components/app-shell';
import { Card } from '@/components/ui';

export default function AdminPage() {
  return (
    <AppShell role="ADMIN">
      <h1 className="mb-4 text-xl font-semibold text-slate-900">Complaint queue</h1>

      <Card>
        <p className="text-sm text-slate-600">
          Triage, priorities, overdue detection and the dashboard arrive in the next phase.
        </p>
      </Card>
    </AppShell>
  );
}
