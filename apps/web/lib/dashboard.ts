import { api } from './api';
import type { Category, ComplaintStatus } from './complaints';

export type Dashboard = {
  totals: {
    all: number;
    open: number;
    inProgress: number;
    resolved: number;
    overdue: number;
    escalated: number;
  };
  byStatus: Array<{ status: ComplaintStatus; count: number }>;
  byCategory: Array<{ category: Category; count: number; overdue: number }>;
  aging: Array<{ bucket: string; count: number }>;
  resolution: {
    resolvedLast30Days: number;
    medianHours: number | null;
    p90Hours: number | null;
    withinDeadlinePercent: number | null;
  };
  recurring: Array<{
    tower: string;
    category: Category;
    count: number;
    openCount: number;
    lastReportedAt: string;
  }>;
  windowDays: number;
};

export type RelatedComplaint = {
  id: string;
  code: number;
  title: string;
  status: ComplaintStatus;
  createdAt: string;
  resolvedAt: string | null;
  isMine: boolean;
  relation: 'FOLLOW_UP_CHAIN' | 'SAME_CATEGORY_AND_TOWER';
};

export const getDashboard = () => api<Dashboard>('/api/v1/dashboard');

export const getRelated = (id: string) =>
  api<{ items: RelatedComplaint[]; windowDays: number }>(`/api/v1/dashboard/related/${id}`);

export function formatHours(hours: number | null): string {
  if (hours === null) return '—';
  if (hours < 24) return `${hours.toFixed(hours < 10 ? 1 : 0)} h`;
  return `${(hours / 24).toFixed(1)} d`;
}
