import { api } from './api';

export type Resident = {
  id: string;
  name: string;
  email: string;
  tower: string | null;
  flatNumber: string | null;
  phone: string | null;
  isVerified: boolean;
  complaintCount: number;
  createdAt: string;
};

export const listResidents = (unverifiedOnly = false) =>
  api<{ items: Resident[] }>(
    `/api/v1/residents${unverifiedOnly ? '?unverifiedOnly=true' : ''}`,
  );

export const setResidentVerification = (id: string, isVerified: boolean) =>
  api<Resident>(`/api/v1/residents/${id}/verification`, {
    method: 'PATCH',
    body: JSON.stringify({ isVerified }),
  });
