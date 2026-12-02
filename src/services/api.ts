import {
  SESSION_HEADER_NAME,
  SESSION_REPLACED_CODE,
  SESSION_REPLACED_MESSAGE_PT,
  SESSION_REQUIRED_CODE,
  SESSION_REQUIRED_MESSAGE_PT,
} from '../../shared/sessionControl';
import { auth } from '../config/firebase';
import { DEVICE_PLATFORM_HEADER_NAME, resolveClientDeviceType } from '../utils/experienceMode';
import { loadStoredImpersonationSession } from './impersonation';
import { getStoredDeviceSessionId } from './session';

export interface ApiResponseDiagnosticMeta {
  status: number;
  statusText: string;
  responseUrl: string;
  responseHeaders: Record<string, string>;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;
  responseHeaders?: Record<string, string>;
  responseUrl?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
    retryAfterSeconds?: number,
    responseMeta?: Partial<ApiResponseDiagnosticMeta>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.responseHeaders = responseMeta?.responseHeaders;
    this.responseUrl = responseMeta?.responseUrl;
  }
}

export function isApiBackendUnavailableError(err: unknown): boolean {
  if (!(err instanceof ApiError)) {
    return false;
  }
  if (
    err.code === 'SESSION_VALIDATION_UNAVAILABLE' ||
    err.code === 'AUTH_BACKEND_UNAVAILABLE' ||
    err.code === 'MODULE_PERMISSIONS_UNAVAILABLE'
  ) {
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

function isSameOriginDevEnvironment(): boolean {
  if (typeof window === 'undefined') {
    return Boolean(import.meta.env.DEV);
  }
  const host = window.location.hostname.toLowerCase();
  return (
    Boolean(import.meta.env.DEV) ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /^ais-(dev|pre)-/i.test(host)
  );
}

function buildBackendUnavailableMessage(kind: 'unreachable' | 'invalid_json'): string {
  if (isSameOriginDevEnvironment() && !resolveApiUrl('/api/health').startsWith('http')) {
    return kind === 'unreachable'
      ? 'Não foi possível ligar ao servidor Node.js local na porta 3000.'
      : 'O servidor Node.js local não devolveu JSON válido para este pedido de API.';
  }
  return kind === 'unreachable'
    ? 'Não foi possível ligar ao servidor de API. Verifique se o backend Node.js está ativo ou se VITE_API_BASE_URL está configurado.'
    : 'O servidor de API não devolveu JSON válido. Verifique se o backend Node.js está ativo ou se VITE_API_BASE_URL está configurado.';
}

let lastServerClockOffsetMs: number | null = null;
let lastServerClockSyncLocalMs = 0;
let inFlightClockSync: Promise<number | null> | null = null;
const SERVER_CLOCK_SYNC_TTL_MS = 5 * 60_000;

export function getEstimatedServerNowMs(localNowMs: number = Date.now()): number {
  return localNowMs + (lastServerClockOffsetMs ?? 0);
}

export function hasServerClockSync(): boolean {
  return lastServerClockOffsetMs !== null;
}

export function resetServerClockSync(): void {
  lastServerClockOffsetMs = null;
  lastServerClockSyncLocalMs = 0;
  inFlightClockSync = null;
}

function applyMeasuredServerTime(
  serverMs: number,
  requestStartMs: number,
  requestEndMs: number
): void {
  if (!Number.isFinite(serverMs) || serverMs <= 1e11) {
    return;
  }
  const clientMidpointMs = Math.round((requestStartMs + requestEndMs) / 2);
  lastServerClockOffsetMs = serverMs - clientMidpointMs;
  lastServerClockSyncLocalMs = requestEndMs;
}

function updateServerClockOffset(
  response: Response,
  requestStartMs: number,
  requestEndMs: number
): void {
  const headerMsRaw = response.headers.get('x-server-time-ms');
  const parsedHeaderMs = headerMsRaw ? Number(headerMsRaw) : Number.NaN;
  const dateHeader = response.headers.get('date');
  const parsedDateMs = dateHeader ? Date.parse(dateHeader) : Number.NaN;

  const serverMs =
    Number.isFinite(parsedHeaderMs) && parsedHeaderMs > 1e11
      ? parsedHeaderMs
      : Number.isFinite(parsedDateMs) && parsedDateMs > 1e11
        ? parsedDateMs
        : Number.NaN;

  applyMeasuredServerTime(serverMs, requestStartMs, requestEndMs);
}

export async function syncServerClock(force = false): Promise<number | null> {
  const now = Date.now();
  if (
    !force &&
    lastServerClockOffsetMs !== null &&
    now - lastServerClockSyncLocalMs < SERVER_CLOCK_SYNC_TTL_MS
  ) {
    return lastServerClockOffsetMs;
  }

  if (inFlightClockSync) {
    return inFlightClockSync;
  }

  inFlightClockSync = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId =
      controller && typeof setTimeout === 'function'
        ? setTimeout(() => controller.abort(), 4_000)
        : null;
    const requestStartMs = Date.now();

    try {
      const response = await fetch(resolveApiUrl('/api/health'), {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      const requestEndMs = Date.now();
      updateServerClockOffset(response, requestStartMs, requestEndMs);

      const contentType = response.headers.get('content-type') ?? '';
      if (response.ok && contentType.toLowerCase().includes('application/json')) {
        const data = (await response.json().catch(() => null)) as { timestamp?: unknown } | null;
        if (data && typeof data.timestamp === 'string') {
          const bodyServerMs = Date.parse(data.timestamp);
          if (Number.isFinite(bodyServerMs)) {
            applyMeasuredServerTime(bodyServerMs, requestStartMs, requestEndMs);
          }
        }
      }

      return lastServerClockOffsetMs;
    } catch {
      return lastServerClockOffsetMs;
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      inFlightClockSync = null;
    }
  })();

  return inFlightClockSync;
}

export function getServerSynchronizedTimestampIso(
  deviceCapturedAtIso: string,
  deviceNowMs: number = Date.now()
): {
  capturedAtIso: string;
  clientNowIso: string;
  syncedWithServer: boolean;
} {
  const parsedGpsMs = Date.parse(deviceCapturedAtIso);
  const safeDeviceCapturedMs =
    Number.isFinite(parsedGpsMs) && parsedGpsMs <= deviceNowMs ? parsedGpsMs : deviceNowMs;
  const offsetMs = lastServerClockOffsetMs ?? 0;

  return {
    capturedAtIso: new Date(safeDeviceCapturedMs + offsetMs).toISOString(),
    clientNowIso: new Date(deviceNowMs + offsetMs).toISOString(),
    syncedWithServer: lastServerClockOffsetMs !== null,
  };
}

export function resolveApiUrl(
  path: string,
  apiBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL
): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const rawBase = (apiBaseUrl ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  const lowerBase = rawBase.toLowerCase();
  const normalizedBase =
    lowerBase === 'undefined' || lowerBase === 'null' || rawBase.startsWith('MY_')
      ? ''
      : rawBase.replace(/\/+$/, '');
  const rawNormalizedPath = path.startsWith('/') ? path : `/${path}`;
  const normalizedPath = rawNormalizedPath.replace(/\/{2,}/g, '/');

  if (!normalizedBase) {
    return normalizedPath;
  }

  let effectiveBase = normalizedBase;
  if (!/^https?:\/\//i.test(effectiveBase) && !effectiveBase.startsWith('/')) {
    const isLocalHost =
      /^localhost(:\d+)?$/i.test(effectiveBase) || /^127\.0\.0\.1(:\d+)?$/i.test(effectiveBase);
    effectiveBase = `${isLocalHost ? 'http' : 'https'}://${effectiveBase}`;
  } else if (
    /^http:\/\//i.test(effectiveBase) &&
    typeof window !== 'undefined' &&
    window.location?.protocol === 'https:' &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(effectiveBase)
  ) {
    effectiveBase = effectiveBase.replace(/^http:\/\//i, 'https://');
  }

  if (normalizedPath === '/api' || normalizedPath.startsWith('/api/')) {
    effectiveBase = effectiveBase.replace(/\/api(?:\/health)?$/i, '');
  }

  return `${effectiveBase}${normalizedPath}`;
}

const lastResponseMetaByPath = new Map<string, ApiResponseDiagnosticMeta>();
type SessionReplacedHandler = (message: string) => void;
const sessionReplacedHandlers = new Set<SessionReplacedHandler>();

export function registerSessionReplacedHandler(handler: SessionReplacedHandler): () => void {
  sessionReplacedHandlers.add(handler);
  return () => {
    sessionReplacedHandlers.delete(handler);
  };
}

export function notifySessionReplaced(message: string): void {
  const safeMessage = message || SESSION_REPLACED_MESSAGE_PT;
  for (const handler of sessionReplacedHandlers) {
    handler(safeMessage);
  }
}

function extractResponseHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    result[lowerKey] =
      lowerKey === 'set-cookie' || lowerKey === 'authorization' ? '[REDACTED]' : value;
  });
  return result;
}

export function getLastApiResponseMeta(path: string): ApiResponseDiagnosticMeta | undefined {
  return lastResponseMetaByPath.get(path);
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const currentUser = auth.currentUser;
  const token = currentUser ? await currentUser.getIdToken() : null;
  const activeImpersonation = loadStoredImpersonationSession();
  const activeSessionId = currentUser ? getStoredDeviceSessionId(currentUser.uid) : null;

  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (activeSessionId) {
    headers.set(SESSION_HEADER_NAME, activeSessionId);
  }
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
    headers.set(DEVICE_PLATFORM_HEADER_NAME, resolveClientDeviceType());
  }
  if (activeImpersonation) {
    headers.set('x-lt7-impersonation', 'true');
  }

  const targetUrl = resolveApiUrl(path);
  const requestStartMs = Date.now();
  let response: Response;
  try {
    response = await fetch(targetUrl, {
      ...options,
      headers,
    });
  } catch {
    lastResponseMetaByPath.delete(path);
    throw new ApiError(buildBackendUnavailableMessage('unreachable'), 503, 'API_UNREACHABLE');
  }
  updateServerClockOffset(response, requestStartMs, Date.now());

  const responseMeta: ApiResponseDiagnosticMeta = {
    status: response.status,
    statusText: response.statusText,
    responseUrl: response.url || targetUrl,
    responseHeaders: extractResponseHeaders(response.headers),
  };
  lastResponseMetaByPath.set(path, responseMeta);

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.toLowerCase().includes('application/json');
  const payload = isJson
    ? ((await response.json().catch(() => ({}))) as Record<string, unknown>)
    : {};

  if (!response.ok) {
    if (!isJson && (response.status === 404 || response.status === 405 || response.status >= 500)) {
      throw new ApiError(
        buildBackendUnavailableMessage('invalid_json'),
        response.status === 404 ? 404 : 502,
        'INVALID_API_RESPONSE',
        undefined,
        responseMeta
      );
    }

    const errCode = typeof payload.code === 'string' ? payload.code : undefined;
    const errMessage =
      typeof payload.error === 'string'
        ? payload.error
        : `Erro na comunicação com o servidor (${response.status}).`;

    if (
      response.status === 401 &&
      (errCode === SESSION_REPLACED_CODE || errCode === SESSION_REQUIRED_CODE)
    ) {
      const msg =
        errMessage ||
        (errCode === SESSION_REQUIRED_CODE
          ? SESSION_REQUIRED_MESSAGE_PT
          : SESSION_REPLACED_MESSAGE_PT);
      notifySessionReplaced(msg);
    }

    throw new ApiError(
      errMessage,
      response.status,
      errCode,
      typeof payload.retryAfterSeconds === 'number' ? payload.retryAfterSeconds : undefined,
      responseMeta
    );
  }

  if (!isJson) {
    throw new ApiError(
      buildBackendUnavailableMessage('invalid_json'),
      502,
      'INVALID_API_RESPONSE',
      undefined,
      responseMeta
    );
  }

  return payload as T;
}
