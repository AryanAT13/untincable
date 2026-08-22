'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

// Enabled unless explicitly switched off, so the assessment deployment always
// offers a way in. A real society deployment would set this to "false".
const DEMO_LOGINS = process.env.NEXT_PUBLIC_DEMO_MODE !== 'false';

const DEMO_ACCOUNTS = [
  { label: 'Sign in as administrator', email: 'admin@society.test', hint: 'queue, dashboard, notices' },
  { label: 'Sign in as resident', email: 'resident@society.test', hint: 'flat B-402, several complaints' },
] as const;

const DEMO_PASSWORD = 'Password123!';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signIn(email: string, password: string) {
    setError(null);
    setPending(true);

    try {
      const user = await login(email, password);
      router.replace(user.role === 'ADMIN' ? '/admin' : '/resident');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.');
      setPending(false);
    }
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void signIn(String(form.get('email')), String(form.get('password')));
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <h1 className="mb-1 text-2xl font-semibold text-slate-900">Society Maintenance Tracker</h1>
      <p className="mb-6 text-sm text-slate-600">Sign in to raise and follow up on complaints.</p>

      <Card>
        <form onSubmit={onSubmit} className="space-y-4">
          {error && <Alert>{error}</Alert>}

          <Field label="Email address">
            <Input name="email" type="email" autoComplete="email" required autoFocus />
          </Field>

          <Field label="Password">
            <Input name="password" type="password" autoComplete="current-password" required />
          </Field>

          <Button type="submit" disabled={pending} className="w-full">
            {pending ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </Card>

      <p className="mt-4 text-center text-sm text-slate-600">
        New resident?{' '}
        <Link href="/register" className="font-medium text-slate-900 underline">
          Create an account
        </Link>
      </p>

      {DEMO_LOGINS && (
        <Card className="mt-6 bg-slate-50">
          <h2 className="text-sm font-semibold text-slate-900">Reviewing this project?</h2>
          <p className="mt-1 mb-3 text-xs text-slate-600">
            The society is pre-populated with eight weeks of history, including overdue and
            recurring complaints.
          </p>
          <div className="space-y-2">
            {DEMO_ACCOUNTS.map((account) => (
              <Button
                key={account.email}
                variant="secondary"
                className="w-full justify-between gap-3"
                disabled={pending}
                onClick={() => signIn(account.email, DEMO_PASSWORD)}
              >
                <span className="whitespace-nowrap">{account.label}</span>
                <span className="hidden truncate text-xs font-normal text-slate-500 sm:inline">
                  {account.hint}
                </span>
              </Button>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Every demo account uses the password{' '}
            <code className="rounded bg-white px-1 py-0.5 font-mono ring-1 ring-slate-200">
              {DEMO_PASSWORD}
            </code>
            .
          </p>
        </Card>
      )}
    </div>
  );
}
