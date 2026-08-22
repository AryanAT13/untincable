'use client';

import { useEffect, useMemo, useRef } from 'react';
import { ACCEPTED_TYPES, MAX_PHOTOS } from '@/lib/photos';

/** Holds the chosen files and their previews; the parent decides when to upload. */
export function PhotoPicker({
  files,
  onChange,
  disabled,
  max = MAX_PHOTOS,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
  max?: number;
}) {
  const input = useRef<HTMLInputElement>(null);

  // Derived rather than stored in state, so the effect only has to revoke.
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => previews.forEach(URL.revokeObjectURL), [previews]);

  const room = max - files.length;

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {files.map((file, index) => (
          <div key={`${file.name}-${index}`} className="relative">
            {previews[index] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previews[index]}
                alt={file.name}
                className="size-20 rounded-lg object-cover ring-1 ring-slate-300"
              />
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(files.filter((_, i) => i !== index))}
              aria-label={`Remove ${file.name}`}
              className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-slate-900 text-xs text-white hover:bg-slate-700"
            >
              ×
            </button>
          </div>
        ))}

        {room > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => input.current?.click()}
            className="flex size-20 flex-col items-center justify-center gap-0.5 rounded-lg text-xs text-slate-500 ring-1 ring-slate-300 ring-dashed hover:bg-slate-50 hover:text-slate-700 disabled:opacity-50"
          >
            <span aria-hidden className="text-lg leading-none">
              +
            </span>
            Add photo
          </button>
        )}
      </div>

      <input
        ref={input}
        type="file"
        accept={ACCEPTED_TYPES}
        capture="environment"
        multiple
        hidden
        onChange={(event) => {
          const chosen = Array.from(event.target.files ?? []).slice(0, room);
          if (chosen.length) onChange([...files, ...chosen]);
          event.target.value = '';
        }}
      />

      <p className="mt-2 text-xs text-slate-500">
        Up to {max} photos, 8 MB each. Large images are resized before upload, and location
        metadata is stripped.
      </p>
    </div>
  );
}

export function PhotoGrid({ photos }: { photos: Array<{ id: string; url: string; thumbnailUrl: string }> }) {
  if (photos.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((photo) => (
        <a key={photo.id} href={photo.url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.thumbnailUrl}
            alt="Photo attached to this complaint"
            loading="lazy"
            className="size-24 rounded-lg object-cover ring-1 ring-slate-300 transition hover:ring-slate-500"
          />
        </a>
      ))}
    </div>
  );
}
