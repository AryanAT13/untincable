import { api } from './api';
import type { Photo } from './photos';

export type ComplaintStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH';

export const CATEGORIES = [
  'PLUMBING',
  'ELECTRICAL',
  'WATER_SUPPLY',
  'LIFT',
  'HOUSEKEEPING',
  'SECURITY',
  'PARKING',
  'PEST_CONTROL',
  'COMMON_AREA',
  'OTHER',
] as const;

export type Category = (typeof CATEGORIES)[number];

export const STATUSES: ComplaintStatus[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED'];
export const PRIORITIES: Priority[] = ['LOW', 'MEDIUM', 'HIGH'];

export type EventType =
  | 'CREATED'
  | 'STATUS_CHANGED'
  | 'PRIORITY_CHANGED'
  | 'NOTE_ADDED'
  | 'PHOTO_ADDED'
  | 'ESCALATED'
  | 'FOLLOW_UP_LINKED';

export type ComplaintEvent = {
  id: string;
  type: EventType;
  fromValue: string | null;
  toValue: string | null;
  note: string | null;
  createdAt: string;
  actor: { id: string; name: string; role: 'RESIDENT' | 'ADMIN' } | null;
};

export type ComplaintSummary = {
  id: string;
  code: number;
  title: string;
  category: Category;
  status: ComplaintStatus;
  priority: Priority;
  tower: string | null;
  flatNumber: string | null;
  dueAt: string;
  isOverdue: boolean;
  escalatedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  overdueByDays: number;
  photoCount: number;
  raisedBy: { id: string; name: string; role: 'RESIDENT' | 'ADMIN' };
};

type LinkedComplaint = {
  id: string;
  code: number;
  title: string;
  status: ComplaintStatus;
  createdAt: string;
};

export type ComplaintDetail = ComplaintSummary & {
  description: string;
  allowedStatusTargets: ComplaintStatus[];
  photos: Photo[];
  events: ComplaintEvent[];
  followUpOf: LinkedComplaint | null;
  followUps: LinkedComplaint[];
};

export type Page<T> = { items: T[]; page: number; pageSize: number; total: number };

export type ComplaintFilters = {
  status?: ComplaintStatus | '';
  category?: Category | '';
  overdue?: 'true' | 'false' | '';
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export function listComplaints(filters: ComplaintFilters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const query = params.toString();
  return api<Page<ComplaintSummary>>(`/api/v1/complaints${query ? `?${query}` : ''}`);
}

export const getComplaint = (id: string) => api<ComplaintDetail>(`/api/v1/complaints/${id}`);

export const createComplaint = (body: {
  category: Category;
  description: string;
  followUpOfId?: string;
}) => api<ComplaintSummary>('/api/v1/complaints', { method: 'POST', body: JSON.stringify(body) });

export const changeStatus = (id: string, status: ComplaintStatus, note?: string) =>
  api<ComplaintSummary>(`/api/v1/complaints/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, note }),
  });

export const changePriority = (id: string, priority: Priority, note?: string) =>
  api<ComplaintSummary>(`/api/v1/complaints/${id}/priority`, {
    method: 'PATCH',
    body: JSON.stringify({ priority, note }),
  });

export const addNote = (id: string, note: string) =>
  api<void>(`/api/v1/complaints/${id}/notes`, { method: 'POST', body: JSON.stringify({ note }) });

export const escalate = (id: string, note?: string) =>
  api<ComplaintSummary>(`/api/v1/complaints/${id}/escalate`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });

/** WATER_SUPPLY -> "Water supply" */
export function humanise(value: string): string {
  const words = value.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatDate = (iso: string) => dateOnly.format(new Date(iso));

export function formatDaysFromNow(iso: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
  if (days === 0) return 'today';
  if (days > 0) return `in ${days} day${days === 1 ? '' : 's'}`;
  return `${Math.abs(days)} day${days === -1 ? '' : 's'} ago`;
}
