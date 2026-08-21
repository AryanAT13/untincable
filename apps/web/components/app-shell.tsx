'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { Button, Spinner } from './ui';
import type { Role } from '@/lib/api';

/** Omit `role` to allow any authenticated user. */
export function AppShell({ role, children }: { role?: Role; children: ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    if (!user) router.replace('/login');
    else if (role && user.role !== role) {
      router.replace(user.role === 'ADMIN' ? '/admin' : '/resident');
    }
  }, [isLoading, user, role, router]);

  if (isLoading || !user || (role && user.role !== role)) return <Spinner />;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <Link
              href={user.role === 'ADMIN' ? '/admin' : '/resident'}
              className="truncate text-sm font-semibold text-slate-900 hover:underline"
            >
              Society Maintenance Tracker
            </Link>
            <p className="truncate text-xs text-slate-500">
              {user.name}
              {user.tower && user.flatNumber && ` · ${user.tower}-${user.flatNumber}`} ·{' '}
              {user.role === 'ADMIN' ? 'Administrator' : 'Resident'}
            </p>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              logout();
              router.replace('/login');
            }}
          >
            Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  );
}
