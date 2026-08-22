import { api } from './api';

export type Settings = {
  societyName: string;
  timezone: string;
  overdueDaysHigh: number;
  overdueDaysMedium: number;
  overdueDaysLow: number;
  recurrenceWindowDays: number;
  updatedAt: string;
};

export const getSettings = () => api<Settings>('/api/v1/settings');

export const updateSettings = (body: Partial<Settings>) =>
  api<Settings>('/api/v1/settings', { method: 'PATCH', body: JSON.stringify(body) });
