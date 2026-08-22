'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { Button, Spinner } from './ui';
import type { Role } from '@/lib/api';

/** Omit `role` to allow any authenticated user. */
export function AppShell({ role, children }: { role?: Role; children: ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (isLoading) return;
    if (!user) router.replace('/login');
    else if (role && user.role !== role) {
      router.replace(user.role === 'ADMIN' ? '/admin' : '/resident');
    }
  }, [isLoading, user, role, router]);

  if (isLoading || !user || (role && user.role !== role)) return <Spinner />;

  const links = [
    { href: user.role === 'ADMIN' ? '/admin' : '/resident', label: 'Complaints' },
    { href: '/notices', label: 'Notices' },
    ...(user.role === 'ADMIN'
      ? [
          { href: '/admin/dashboard', label: 'Dashboard' },
          { href: '/admin/residents', label: 'Residents' },
          { href: '/admin/emails', label: 'Email log' },
          { href: '/admin/settings', label: 'Settings' },
        ]
      : []),
    { href: '/account', label: 'Account' },
  ];

  return (
    <div className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4">
          <div className="flex items-center justify-between gap-4 py-3">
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
              className="shrink-0"
              onClick={() => {
                logout();
                router.replace('/login');
              }}
            >
              Sign out
            </Button>
          </div>

          {/* Scrolls sideways rather than wrapping, so the header height is stable
              on a phone and every destination stays reachable. */}
          <nav
            aria-label="Main"
            className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {links.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-sm whitespace-nowrap transition ${
                    active
                      ? 'bg-slate-100 font-medium text-slate-900'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  );
}
