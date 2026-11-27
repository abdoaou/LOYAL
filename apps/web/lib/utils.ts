import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function money(cents: number | null | undefined, currency = 'USD') {
  if (cents == null) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
}

export class ApiRequestError extends Error {
  code?: string;
  status?: number;
  details?: unknown;
}

export async function api<T>(audience: 'staff' | 'customer' | 'public' | 'admin', path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/bff/${audience}/${path.replace(/^\//, '')}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (response.status === 204) return undefined as T;
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('text/csv')) return (await response.text()) as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new ApiRequestError(data?.error?.message || 'The request failed.');
    error.code = data?.error?.code;
    error.status = response.status;
    error.details = data?.error?.details;
    throw error;
  }
  return data as T;
}
