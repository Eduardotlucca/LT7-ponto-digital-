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

export function isApiBackendUnavailableError(err: unknown): boolean {
  if (!(err instanceof ApiError)) {
    return false;
  }
  if (
    err.code === 'INVALID_API_RESPONSE' ||
    err.code === 'API_UNREACHABLE' ||
    err.code === 'API_ROUTE_NOT_FOUND'
  ) {
    return true;
  }
  return err.status === 404 || err.status === 502 || err.status === 503 || err.status === 504;
}

export function resolveApiUrl(
  path: string,
  apiBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL
): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const rawBase = (apiBaseUrl ?? '').trim();
  const normalizedBase =
    rawBase.toLowerCase() === 'undefined' || rawBase.toLowerCase() === 'null'
      ? ''
      : rawBase.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  if (!normalizedBase) {
    return normalizedPath;
  }

  let effectiveBase = normalizedBase;
  if (!/^https?:\/\//i.test(effectiveBase) && !effectiveBase.startsWith('/')) {
    const isLocalHost =
      /^localhost(:\d+)?$/i.test(effectiveBase) || /^127\.0\.0\.1(:\d+)?$/i.test(effectiveBase);
    effectiveBase = `${isLocalHost ? 'http' : 'https'}://${effectiveBase}`;
  }

  return `${effectiveBase}${normalizedPath}`;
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

  let response: Response;
  try {
    response = await fetch(resolveApiUrl(path), {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(
      'Não foi possível ligar ao servidor de API. Verifique se o backend Node.js está ativo ou se VITE_API_BASE_URL está configurado.',
      503,
      'API_UNREACHABLE'
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.toLowerCase().includes('application/json');
  const payload = isJson
    ? ((await response.json().catch(() => ({}))) as Record<string, unknown>)
    : {};

  if (!response.ok) {
    if (!isJson && (response.status === 404 || response.status === 405 || response.status >= 500)) {
      throw new ApiError(
        'O servidor de API não devolveu JSON válido. Verifique se o backend Node.js está ativo ou se VITE_API_BASE_URL está configurado.',
        response.status === 404 ? 404 : 502,
        'INVALID_API_RESPONSE'
      );
    }

    throw new ApiError(
      typeof payload.error === 'string'
        ? payload.error
        : `Erro na comunicação com o servidor (${response.status}).`,
      response.status,
      typeof payload.code === 'string' ? payload.code : undefined
    );
  }

  if (!isJson) {
    throw new ApiError(
      'O servidor de API não devolveu JSON válido. Verifique se o backend Node.js está ativo ou se VITE_API_BASE_URL está configurado.',
      502,
      'INVALID_API_RESPONSE'
    );
  }

  return payload as T;
}
