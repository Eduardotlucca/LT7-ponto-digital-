import { auth } from '../config/firebase';
import { loadStoredImpersonationSession } from './impersonation';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function resolveApiUrl(
  path: string,
  apiBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL
): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const trimmedBase = (apiBaseUrl ?? '').trim().replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  if (!trimmedBase) {
    return normalizedPath;
  }

  return `${trimmedBase}${normalizedPath}`;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const currentUser = auth.currentUser;
  const token = currentUser ? await currentUser.getIdToken() : null;
  const activeImpersonation = loadStoredImpersonationSession();

  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (activeImpersonation) {
    headers.set('x-lt7-impersonation', 'true');
  }

  const response = await fetch(resolveApiUrl(path), {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      typeof payload.error === 'string'
        ? payload.error
        : `Erro na comunicação com o servidor (${response.status}).`,
      response.status,
      typeof payload.code === 'string' ? payload.code : undefined
    );
  }

  return payload as T;
}
