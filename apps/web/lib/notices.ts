import { api } from './api';

export type Notice = {
  id: string;
  title: string;
  body: string;
  isImportant: boolean;
  expiresAt: string | null;
  isExpired: boolean;
  createdAt: string;
  updatedAt: string;
  postedBy: { id: string; name: string };
};

export const listNotices = (includeExpired = false) =>
  api<{ items: Notice[] }>(`/api/v1/notices${includeExpired ? '?includeExpired=true' : ''}`);

export const createNotice = (body: {
  title: string;
  body: string;
  isImportant: boolean;
  expiresAt?: string;
}) => api<Notice>('/api/v1/notices', { method: 'POST', body: JSON.stringify(body) });

export const updateNotice = (id: string, body: Partial<Omit<Notice, 'id'>>) =>
  api<Notice>(`/api/v1/notices/${id}`, { method: 'PATCH', body: JSON.stringify(body) });

export const deleteNotice = (id: string) =>
  api<void>(`/api/v1/notices/${id}`, { method: 'DELETE' });
