'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setPending(true);

    const optional = (key: string) => {
      const value = String(form.get(key) ?? '').trim();
      return value === '' ? undefined : value;
    };

    try {
      await register({
        email: String(form.get('email')),
        password: String(form.get('password')),
        name: String(form.get('name')),
        tower: optional('tower'),
        flatNumber: optional('flatNumber'),
        phone: optional('phone'),
      });
      router.replace('/resident');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to create the account. Please try again.',
      );
      setPending(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <h1 className="mb-1 text-2xl font-semibold text-slate-900">Create your account</h1>
      <p className="mb-6 text-sm text-slate-600">
        Residents only. An administrator will confirm your flat before your complaints are
        prioritised.
      </p>

      <Card>
        <form onSubmit={onSubmit} className="space-y-4">
          {error && <Alert>{error}</Alert>}

          <Field label="Full name">
            <Input name="name" required autoFocus minLength={2} />
          </Field>

          <Field label="Email address">
            <Input name="email" type="email" autoComplete="email" required />
          </Field>

          <Field label="Password" hint="At least 8 characters.">
            <Input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Tower">
              <Input name="tower" placeholder="B" maxLength={10} />
            </Field>
            <Field label="Flat number">
              <Input name="flatNumber" placeholder="402" maxLength={10} />
            </Field>
          </div>

          <Field label="Phone (optional)">
            <Input name="phone" type="tel" autoComplete="tel" />
          </Field>

          <Button type="submit" disabled={pending} className="w-full">
            {pending ? 'Creating account…' : 'Create account'}
          </Button>
        </form>
      </Card>

      <p className="mt-4 text-center text-sm text-slate-600">
        Already registered?{' '}
        <Link href="/login" className="font-medium text-slate-900 underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
