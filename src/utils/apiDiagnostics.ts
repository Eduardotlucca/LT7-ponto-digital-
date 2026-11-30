import { auth } from '../config/firebase';
import {
  ApiError,
  ApiResponseDiagnosticMeta,
  getLastApiResponseMeta,
  resolveApiUrl,
} from '../services/api';
import { loadStoredImpersonationSession } from '../services/impersonation';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'proxy-authorization',
]);

export interface ApiDiagnosticParams {
  path: string;
  method?: string;
  headers?: HeadersInit;
  context?: string;
  outcome?: 'attempt' | 'success' | 'error';
  error?: unknown;
  responseMeta?: Partial<ApiResponseDiagnosticMeta>;
  apiBaseUrl?: string;
}

export interface ApiDiagnosticSnapshot {
  timestampIso: string;
  context: string;
  outcome: 'attempt' | 'success' | 'error';
  method: string;
  rawPath: string;
  targetUrl: string;
  routingMode: 'same-origin-proxy' | 'external-base-url';
  configuredApiBaseUrl: string;
  windowOrigin: string;
  requestHeaders: Record<string, string>;
  headers: Record<string, string>;
  responseStatus?: number;
  responseStatusText?: string;
  responseUrl?: string;
  responseHeaders?: Record<string, string>;
  errorDetails?: {
    name: string;
    message: string;
    status?: number;
    code?: string;
    isRouteNotFound: boolean;
  };
}

function sanitizeHeaderValue(key: string, value: string): string {
  if (SENSITIVE_HEADER_KEYS.has(key.toLowerCase())) {
    const lower = value.trim().toLowerCase();
    if (lower.startsWith('bearer ')) {
      return 'Bearer [REDACTED]';
    }
    return '[REDACTED]';
  }
  return value;
}

function sanitizeHeaderRecord(
  headers?: Record<string, string>
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    sanitized[key.toLowerCase()] = sanitizeHeaderValue(key, value);
  }
  return sanitized;
}

export function buildSanitizedDiagnosticHeaders(
  customHeaders?: HeadersInit
): Record<string, string> {
  const merged = new Headers(customHeaders);

  if (!merged.has('Content-Type')) {
    merged.set('Content-Type', 'application/json');
  }
  if (!merged.has('Authorization') && auth.currentUser) {
    merged.set('Authorization', 'Bearer [ACTIVE_FIREBASE_ID_TOKEN]');
  }
  if (!merged.has('x-lt7-impersonation') && loadStoredImpersonationSession()) {
    merged.set('x-lt7-impersonation', 'true');
  }

  const sanitized: Record<string, string> = {};
  merged.forEach((value, key) => {
    sanitized[key] = sanitizeHeaderValue(key, value);
  });

  return sanitized;
}

export function logApiRequestDiagnostics(params: ApiDiagnosticParams): ApiDiagnosticSnapshot {
  const method = (params.method ?? 'GET').toUpperCase();
  const rawBaseUrl =
    params.apiBaseUrl !== undefined
      ? params.apiBaseUrl
      : ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '');
  const targetUrl = resolveApiUrl(params.path, rawBaseUrl);
  const routingMode: ApiDiagnosticSnapshot['routingMode'] = /^https?:\/\//i.test(targetUrl)
    ? 'external-base-url'
    : 'same-origin-proxy';
  const requestHeaders = buildSanitizedDiagnosticHeaders(params.headers);
  const outcome = params.outcome ?? 'attempt';

  const storedMeta = outcome !== 'attempt' ? getLastApiResponseMeta(params.path) : undefined;
  const errorApiMeta =
    params.error instanceof ApiError
      ? {
          status: params.error.status,
          responseUrl: params.error.responseUrl,
          responseHeaders: params.error.responseHeaders,
        }
      : undefined;

  const responseStatus = params.responseMeta?.status ?? errorApiMeta?.status ?? storedMeta?.status;
  const responseStatusText = params.responseMeta?.statusText ?? storedMeta?.statusText;
  const responseUrl =
    params.responseMeta?.responseUrl ?? errorApiMeta?.responseUrl ?? storedMeta?.responseUrl;
  const responseHeaders = sanitizeHeaderRecord(
    params.responseMeta?.responseHeaders ??
      errorApiMeta?.responseHeaders ??
      storedMeta?.responseHeaders
  );

  let errorDetails: ApiDiagnosticSnapshot['errorDetails'];
  if (params.error !== undefined) {
    if (params.error instanceof ApiError) {
      errorDetails = {
        name: params.error.name,
        message: params.error.message,
        status: params.error.status,
        code: params.error.code,
        isRouteNotFound:
          params.error.status === 404 ||
          params.error.code === 'API_ROUTE_NOT_FOUND' ||
          params.error.message.includes('Endpoint de API não encontrado'),
      };
    } else if (params.error instanceof Error) {
      errorDetails = {
        name: params.error.name,
        message: params.error.message,
        isRouteNotFound: params.error.message.includes('Endpoint de API não encontrado'),
      };
    } else {
      const text = String(params.error);
      errorDetails = {
        name: 'UnknownError',
        message: text,
        isRouteNotFound: text.includes('Endpoint de API não encontrado'),
      };
    }
  }

  const snapshot: ApiDiagnosticSnapshot = {
    timestampIso: new Date().toISOString(),
    context: params.context ?? 'apiRequest',
    outcome,
    method,
    rawPath: params.path,
    targetUrl,
    routingMode,
    configuredApiBaseUrl: rawBaseUrl.trim() || '(unset - same-origin)',
    windowOrigin: typeof window !== 'undefined' ? window.location.origin : '(non-browser)',
    requestHeaders,
    headers: requestHeaders,
    ...(responseStatus !== undefined ? { responseStatus } : {}),
    ...(responseStatusText !== undefined ? { responseStatusText } : {}),
    ...(responseUrl !== undefined ? { responseUrl } : {}),
    ...(responseHeaders !== undefined ? { responseHeaders } : {}),
    ...(errorDetails ? { errorDetails } : {}),
  };

  if (outcome === 'error') {
    console.error('[LT7 API Diagnostics]', snapshot);
  } else {
    console.info('[LT7 API Diagnostics]', snapshot);
  }

  return snapshot;
}
