import { api } from './api';
import type { SessionUser } from './api';

export type EmailStatus = 'PENDING' | 'SENT' | 'FAILED';

export type EmailLogEntry = {
  id: string;
  to: string;
  subject: string;
  template: string;
  status: EmailStatus;
  attempts: number;
  lastError: string | null;
  providerId: string | null;
  nextAttemptAt: string;
  createdAt: string;
  sentAt: string | null;
  recipient: { id: string; name: string } | null;
};

export type EmailLogPage = {
  items: EmailLogEntry[];
  page: number;
  pageSize: number;
  total: number;
  driver: 'brevo' | 'console';
  counts: { pending: number; sent: number; failed: number };
};

export function listEmails(status: EmailStatus | '' = '', page = 1) {
  const params = new URLSearchParams({ page: String(page), pageSize: '25' });
  if (status) params.set('status', status);
  return api<EmailLogPage>(`/api/v1/notifications/emails?${params}`);
}

export const drainEmails = () =>
  api<{ claimed: number; sent: number; failed: number }>('/api/v1/notifications/emails/drain', {
    method: 'POST',
  });

export const updatePreferences = (body: {
  notifyStatusChange?: boolean;
  notifyImportantNotice?: boolean;
}) =>
  api<SessionUser>('/api/v1/notifications/preferences', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
