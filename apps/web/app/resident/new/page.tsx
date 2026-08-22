'use client';

import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { PhotoPicker } from '@/components/photo-picker';
import { Alert, Button, Card, Field, Select, Spinner } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { CATEGORIES, createComplaint, humanise, type Category } from '@/lib/complaints';
import { uploadPhoto } from '@/lib/photos';

function NewComplaintForm() {
  const router = useRouter();
  const followUpOfId = useSearchParams().get('followUpOf') ?? undefined;
  const [error, setError] = useState<string | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [stage, setStage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: { category: Category; description: string }) => {
      setStage('Submitting complaint…');
      const complaint = await createComplaint({ ...input, followUpOfId });

      // Photos need the complaint to exist, so they upload straight afterwards.
      // A photo that fails must not discard a complaint that was accepted.
      const failed: string[] = [];
      for (const [index, photo] of photos.entries()) {
        setStage(`Uploading photo ${index + 1} of ${photos.length}…`);
        try {
          await uploadPhoto(complaint.id, photo);
        } catch {
          failed.push(photo.name);
        }
      }

      return { complaint, failed };
    },
    onSuccess: ({ complaint, failed }) => {
      const query = failed.length ? `?photosFailed=${failed.length}` : '';
      router.replace(`/complaints/${complaint.id}${query}`);
    },
    onError: (err) => {
      setStage(null);
      setError(err instanceof ApiError ? err.message : 'Could not submit the complaint.');
    },
  });

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    mutation.mutate({
      category: String(form.get('category')) as Category,
      description: String(form.get('description')),
    });
  }

  return (
    <>
      <h1 className="mb-1 text-xl font-semibold text-slate-900">
        {followUpOfId ? 'Raise a follow-up' : 'Raise a complaint'}
      </h1>
      <p className="mb-4 text-sm text-slate-600">
        {followUpOfId
          ? 'This will be linked to the resolved complaint it follows up on.'
          : 'Describe the problem and where it is. An administrator will set the priority.'}
      </p>

      <Card>
        <form onSubmit={onSubmit} className="space-y-4">
          {error && <Alert>{error}</Alert>}

          <Field label="Category">
            <Select name="category" required defaultValue="">
              <option value="" disabled>
                Choose a category
              </option>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {humanise(category)}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="What is the problem?"
            hint="At least 10 characters. Include the exact location if that helps."
          >
            <textarea
              name="description"
              required
              minLength={10}
              maxLength={4000}
              rows={5}
              placeholder="Water is leaking from the bathroom ceiling and the floor stays wet."
              className="w-full rounded-lg bg-white px-3 py-2 text-sm text-slate-900 ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-slate-900 focus:outline-none"
            />
          </Field>

          <Field label="Photos (optional)">
            <PhotoPicker files={photos} onChange={setPhotos} disabled={mutation.isPending} />
          </Field>

          <div className="flex items-center gap-2">
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? (stage ?? 'Submitting…') : 'Submit complaint'}
            </Button>
            <Link
              href="/resident"
              className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </>
  );
}

export default function NewComplaintPage() {
  return (
    <AppShell role="RESIDENT">
      <Suspense fallback={<Spinner />}>
        <NewComplaintForm />
      </Suspense>
    </AppShell>
  );
}
