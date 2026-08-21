'use client';

import { useState } from 'react';
import { Button, Card, Field, Select } from './ui';
import {
  PRIORITIES,
  humanise,
  type ComplaintDetail,
  type ComplaintStatus,
  type Priority,
} from '@/lib/complaints';

export type AdminAction = { kind: 'status' | 'priority' | 'note' | 'escalate'; value?: string; note?: string };

const NOTE_REQUIRED_TARGETS: ComplaintStatus[] = ['RESOLVED', 'OPEN'];

const noteBox =
  'w-full rounded-lg bg-white px-3 py-2 text-sm text-slate-900 ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-slate-900 focus:outline-none';

export function AdminActions({
  complaint,
  pending,
  onAction,
}: {
  complaint: ComplaintDetail;
  pending: boolean;
  onAction: (action: AdminAction) => void;
}) {
  const [target, setTarget] = useState<ComplaintStatus | ''>('');
  const [statusNote, setStatusNote] = useState('');

  const noteRequired = target !== '' && NOTE_REQUIRED_TARGETS.includes(target);
  const closed = complaint.status === 'RESOLVED';

  if (closed) {
    return (
      <Card>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Closed</h2>
        <p className="text-xs text-slate-600">
          This complaint is resolved and therefore closed. Its status and priority can no longer
          change; a recurrence is filed as a linked follow-up.
        </p>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Update status</h2>
        <div className="space-y-3">
          <Field label="Move to">
            <Select
              value={target}
              onChange={(event) => setTarget(event.target.value as ComplaintStatus | '')}
            >
              <option value="">Choose a status</option>
              {complaint.allowedStatusTargets.map((status) => (
                <option key={status} value={status}>
                  {humanise(status)}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label={noteRequired ? 'Note (required)' : 'Note (optional)'}
            hint={noteRequired ? 'Explain what was done, or why the work stalled.' : undefined}
          >
            <textarea
              rows={3}
              value={statusNote}
              maxLength={2000}
              onChange={(event) => setStatusNote(event.target.value)}
              className={noteBox}
            />
          </Field>

          <Button
            disabled={pending || target === '' || (noteRequired && statusNote.trim() === '')}
            onClick={() => {
              onAction({ kind: 'status', value: target, note: statusNote.trim() || undefined });
              setTarget('');
              setStatusNote('');
            }}
          >
            Apply
          </Button>
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Priority</h2>
        <p className="mb-3 text-xs text-slate-600">
          Changing priority recomputes the deadline from the date the complaint was raised.
        </p>
        <div className="flex gap-2">
          {PRIORITIES.map((priority) => (
            <Button
              key={priority}
              variant={complaint.priority === priority ? 'primary' : 'secondary'}
              disabled={pending || complaint.priority === priority}
              onClick={() => onAction({ kind: 'priority', value: priority as Priority })}
            >
              {humanise(priority)}
            </Button>
          ))}
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Other actions</h2>
        <div className="space-y-2">
          <Button
            variant="secondary"
            className="w-full"
            disabled={pending || complaint.escalatedAt !== null}
            onClick={() => onAction({ kind: 'escalate' })}
          >
            {complaint.escalatedAt ? 'Already flagged' : 'Flag for attention'}
          </Button>
          <NoteForm pending={pending} onAdd={(note) => onAction({ kind: 'note', note })} />
        </div>
      </Card>
    </>
  );
}

function NoteForm({ pending, onAdd }: { pending: boolean; onAdd: (note: string) => void }) {
  const [note, setNote] = useState('');

  return (
    <div className="space-y-2">
      <textarea
        rows={2}
        value={note}
        maxLength={2000}
        placeholder="Add a note without changing status"
        onChange={(event) => setNote(event.target.value)}
        className={noteBox}
      />
      <Button
        variant="secondary"
        className="w-full"
        disabled={pending || note.trim() === ''}
        onClick={() => {
          onAdd(note.trim());
          setNote('');
        }}
      >
        Add note
      </Button>
    </div>
  );
}
