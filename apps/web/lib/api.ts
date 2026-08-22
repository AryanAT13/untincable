const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

const TOKEN_KEY = 'smt.token';

export type Role = 'RESIDENT' | 'ADMIN';

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  tower: string | null;
  flatNumber: string | null;
  phone: string | null;
  isVerified: boolean;
  notifyStatusChange: boolean;
  notifyImportantNotice: boolean;
  createdAt: string;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

/**
 * Read through useSyncExternalStore so components observe the token without
 * effect-driven state. getServerSnapshot returns undefined, which lets callers
 * distinguish "not known yet" from "definitely signed out".
 */
export const tokenStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    window.addEventListener('storage', emit);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', emit);
    };
  },
  get: (): string | null => window.localStorage.getItem(TOKEN_KEY),
  getServerSnapshot: (): undefined => undefined,
  set(token: string) {
    window.localStorage.setItem(TOKEN_KEY, token);
    emit();
  },
  clear() {
    window.localStorage.removeItem(TOKEN_KEY);
    emit();
  },
};

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = typeof window === 'undefined' ? null : tokenStore.get();

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      // Only when a body is actually sent: Fastify rejects an empty body that
      // declares a JSON content type.
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });

  if (res.status === 204) return undefined as T;

  const body = await res.json().catch(() => null);

  if (!res.ok) {
    const error = (body as { error?: { code?: string; message?: string; details?: unknown } })?.error;
    throw new ApiError(
      res.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? `Request failed with status ${res.status}`,
      error?.details,
    );
  }

  return body as T;
}
