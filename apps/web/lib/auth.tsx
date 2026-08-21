'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { ApiError, api, tokenStore, type SessionUser } from './api';

export type RegisterInput = {
  email: string;
  password: string;
  name: string;
  tower?: string;
  flatNumber?: string;
  phone?: string;
};

type Session = { token: string; user: SessionUser };

type AuthValue = {
  user: SessionUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<SessionUser>;
  register: (input: RegisterInput) => Promise<SessionUser>;
  logout: () => void;
};

const AuthContext = createContext<AuthValue | null>(null);

async function fetchSession() {
  try {
    return await api<SessionUser>('/api/v1/auth/me');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) tokenStore.clear();
    throw err;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const token = useSyncExternalStore(
    tokenStore.subscribe,
    tokenStore.get,
    tokenStore.getServerSnapshot,
  );

  const { data, isLoading } = useQuery({
    queryKey: ['session', token],
    queryFn: fetchSession,
    enabled: typeof token === 'string',
    retry: false,
  });

  function applySession(session: Session) {
    tokenStore.set(session.token);
    queryClient.setQueryData(['session', session.token], session.user);
    return session.user;
  }

  const value: AuthValue = {
    user: data ?? null,
    isLoading: token === undefined || (typeof token === 'string' && isLoading),
    login: async (email, password) =>
      applySession(
        await api<Session>('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        }),
      ),
    register: async (input) =>
      applySession(
        await api<Session>('/api/v1/auth/register', {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      ),
    logout: () => {
      tokenStore.clear();
      queryClient.clear();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
