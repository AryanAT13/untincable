import type { ComplaintStatus, Priority } from '@/lib/complaints';
import { humanise } from '@/lib/complaints';

const base =
  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset';

const STATUS_STYLES: Record<ComplaintStatus, string> = {
  OPEN: 'bg-slate-100 text-slate-700 ring-slate-300',
  IN_PROGRESS: 'bg-blue-50 text-blue-800 ring-blue-200',
  RESOLVED: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
};

const PRIORITY_STYLES: Record<Priority, string> = {
  LOW: 'bg-slate-100 text-slate-600 ring-slate-300',
  MEDIUM: 'bg-amber-50 text-amber-800 ring-amber-200',
  HIGH: 'bg-red-50 text-red-800 ring-red-200',
};

export const StatusBadge = ({ status }: { status: ComplaintStatus }) => (
  <span className={`${base} ${STATUS_STYLES[status]}`}>{humanise(status)}</span>
);

export const PriorityBadge = ({ priority }: { priority: Priority }) => (
  <span className={`${base} ${PRIORITY_STYLES[priority]}`}>{humanise(priority)} priority</span>
);

export const OverdueBadge = () => (
  <span className={`${base} bg-red-600 text-white ring-red-700`}>Overdue</span>
);

export const EscalatedBadge = () => (
  <span className={`${base} bg-purple-50 text-purple-800 ring-purple-200`}>Escalated</span>
);
