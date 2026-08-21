import type { ComplaintEvent } from '@/lib/complaints';
import { formatDateTime, humanise } from '@/lib/complaints';

function describe(event: ComplaintEvent): string {
  switch (event.type) {
    case 'CREATED':
      return 'Complaint raised';
    case 'STATUS_CHANGED':
      return `Status changed from ${humanise(event.fromValue ?? '')} to ${humanise(event.toValue ?? '')}`;
    case 'PRIORITY_CHANGED':
      return `Priority changed from ${humanise(event.fromValue ?? '')} to ${humanise(event.toValue ?? '')}`;
    case 'NOTE_ADDED':
      return 'Note added';
    case 'PHOTO_ADDED':
      return 'Photo attached';
    case 'ESCALATED':
      return 'Flagged for attention by an administrator';
    case 'FOLLOW_UP_LINKED':
      return `Follow-up raised as complaint #${event.toValue}`;
    default:
      return humanise(event.type);
  }
}

const DOT_STYLES: Partial<Record<ComplaintEvent['type'], string>> = {
  CREATED: 'bg-slate-400',
  STATUS_CHANGED: 'bg-blue-500',
  PRIORITY_CHANGED: 'bg-amber-500',
  ESCALATED: 'bg-purple-500',
  FOLLOW_UP_LINKED: 'bg-red-500',
};

/**
 * Renders the append-only event log. Becoming overdue is not an event, so it is
 * shown from the stored deadline instead.
 */
export function ComplaintTimeline({
  events,
  dueAt,
  isOverdue,
}: {
  events: ComplaintEvent[];
  dueAt: string;
  isOverdue: boolean;
}) {
  return (
    <ol className="space-y-4">
      {events.map((event) => (
        <li key={event.id} className="flex gap-3">
          <span
            aria-hidden
            className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT_STYLES[event.type] ?? 'bg-slate-300'}`}
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-900">{describe(event)}</p>
            {event.note && (
              <p className="mt-1 rounded-md bg-slate-50 px-2.5 py-1.5 text-sm whitespace-pre-wrap text-slate-700">
                {event.note}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              {formatDateTime(event.createdAt)}
              {event.actor &&
                ` · ${event.actor.name}${event.actor.role === 'ADMIN' ? ' (administrator)' : ''}`}
            </p>
          </div>
        </li>
      ))}

      {isOverdue && (
        <li className="flex gap-3">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-red-600" />
          <div>
            <p className="text-sm font-medium text-red-800">
              Passed its resolution deadline of {formatDateTime(dueAt)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Derived from the deadline, not recorded as an event
            </p>
          </div>
        </li>
      )}
    </ol>
  );
}
