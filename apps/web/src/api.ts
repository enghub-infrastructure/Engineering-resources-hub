import type { QueryClient } from '@tanstack/react-query';

export interface ApiEnvelope<T> {
  data: T;
  meta?: { page: number; pageSize: number; total: number; totalPages: number };
  error?: { code?: string; message?: string; details?: unknown };
}

export class ApiRequestError extends Error {
  constructor(message: string, readonly code?: string, readonly details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

const apiOrigin = (import.meta.env.VITE_API_ORIGIN ?? '').replace(/\/$/, '');
export const apiUrl = (path: string) => `${apiOrigin}${path.startsWith('/api/v1/') ? path : `/api/v1${path.startsWith('/') ? path : `/${path}`}`}`;

async function readEnvelope<T>(response: Response): Promise<ApiEnvelope<T>> {
  const body = await response.json().catch(() => null) as ApiEnvelope<T> | null;
  if (!response.ok) throw new ApiRequestError(body?.error?.message ?? 'The request could not be completed.', body?.error?.code, body?.error?.details);
  return response.status === 204 ? { data: undefined as T } : body as ApiEnvelope<T>;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<ApiEnvelope<T>> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  const routePath = path.startsWith('/api/v1/') ? path.slice('/api/v1'.length) : path;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    if (!headers.has('X-CSRF-Token') && !['/auth/login', '/auth/register', '/auth/verify-email', '/auth/resend-verification', '/auth/forgot-password', '/auth/reset-password'].includes(routePath)) {
      const csrfResponse = await fetch(apiUrl('/auth/csrf'), { credentials: 'include' });
      const csrfEnvelope = await readEnvelope<{ csrfToken: string }>(csrfResponse);
      headers.set('X-CSRF-Token', csrfEnvelope.data.csrfToken);
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  }
  return readEnvelope<T>(await fetch(apiUrl(path), { ...init, method, headers, credentials: 'include' }));
}

export async function apiUpload<T>(path: string, body: FormData, onProgress: (percent: number) => void): Promise<ApiEnvelope<T>> {
  const csrfResponse = await fetch(apiUrl('/auth/csrf'), { credentials: 'include' });
  const csrfEnvelope = await readEnvelope<{ csrfToken: string }>(csrfResponse);

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', apiUrl(path));
    request.withCredentials = true;
    request.setRequestHeader('X-CSRF-Token', csrfEnvelope.data.csrfToken);
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    request.addEventListener('load', () => {
      void readEnvelope<T>(new Response(request.responseText, {
        status: request.status,
        headers: { 'Content-Type': request.getResponseHeader('Content-Type') ?? 'application/json' },
      })).then(resolve, reject);
    });
    request.addEventListener('error', () => reject(new Error('The upload could not reach the server. Check your connection and try again.')));
    request.addEventListener('abort', () => reject(new Error('The upload was cancelled.')));
    request.send(body);
  });
}

export async function apiMutation<T>(path: string, init: RequestInit, queryClient?: QueryClient, queryPrefixes: readonly (readonly unknown[])[] = []) {
  const result = await apiRequest<T>(path, init);
  if (queryClient && queryPrefixes.length) {
    await Promise.all(queryPrefixes.map((queryKey) => queryClient.invalidateQueries({ queryKey: [...queryKey] })));
  }
  return result;
}

