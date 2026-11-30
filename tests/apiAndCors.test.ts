import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAllowedCorsOrigins,
  derivePairedAiStudioOrigin,
  isOriginAllowed,
  parseValidHttpOrigin,
} from '../shared/corsConfig';
import {
  ApiError,
  apiRequest,
  getServerSynchronizedTimestampIso,
  hasServerClockSync,
  isApiBackendUnavailableError,
  resetServerClockSync,
  resolveApiUrl,
  syncServerClock,
} from '../src/services/api';
import { logApiRequestDiagnostics } from '../src/utils/apiDiagnostics';

describe('Configuração de API cliente e CORS externo', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetServerClockSync();
  });

  it('normaliza VITE_API_BASE_URL inclusive strings placeholder e domínios sem protocolo', () => {
    expect(resolveApiUrl('/api/health', '')).toBe('/api/health');
    expect(resolveApiUrl('/api/health', 'undefined')).toBe('/api/health');
    expect(resolveApiUrl('/api/health', 'null')).toBe('/api/health');
    expect(resolveApiUrl('/api/health', 'MY_API_URL')).toBe('/api/health');
    expect(resolveApiUrl('/api/health', 'https://api.lt7ponto.pt///')).toBe(
      'https://api.lt7ponto.pt/api/health'
    );
    expect(resolveApiUrl('/api/health', 'api.lt7ponto.pt/')).toBe(
      'https://api.lt7ponto.pt/api/health'
    );
    expect(resolveApiUrl('api/health', 'localhost:3000')).toBe('http://localhost:3000/api/health');
    expect(
      resolveApiUrl('/api/time-entries/prepare', 'https://lt7-ponto-digital-api.onrender.com/api')
    ).toBe('https://lt7-ponto-digital-api.onrender.com/api/time-entries/prepare');
    expect(
      resolveApiUrl('/api/time-entries/prepare', 'https://lt7-ponto-digital-api.onrender.com/api/')
    ).toBe('https://lt7-ponto-digital-api.onrender.com/api/time-entries/prepare');
    expect(resolveApiUrl('/api/time-entries/prepare', '/api')).toBe('/api/time-entries/prepare');
    expect(
      resolveApiUrl(
        '/api/time-entries/prepare',
        '"https://lt7-ponto-digital-api.onrender.com/api/health"'
      )
    ).toBe('https://lt7-ponto-digital-api.onrender.com/api/time-entries/prepare');
  });

  it('deteta respostas HTML de fallback SPA (INVALID_API_RESPONSE) sem mascarar erros 401/403', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<!doctype html><html></html>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
      )
    );

    await expect(apiRequest('/api/auth/verify-session', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INVALID_API_RESPONSE',
      status: 502,
    });

    try {
      await apiRequest('/api/auth/verify-session', { method: 'POST' });
    } catch (err) {
      expect(isApiBackendUnavailableError(err)).toBe(true);
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<!doctype html>Not Found</html>', {
            status: 404,
            headers: { 'content-type': 'text/html' },
          })
      )
    );

    try {
      await apiRequest('/api/workday/calculate', { method: 'POST' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect(isApiBackendUnavailableError(err)).toBe(true);
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'Sessão expirada' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          })
      )
    );

    try {
      await apiRequest('/api/auth/verify-session', { method: 'POST' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(401);
      expect(isApiBackendUnavailableError(err)).toBe(false);
    }
  });

  it('converte falha de rede do fetch em ApiError API_UNREACHABLE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    try {
      await apiRequest('/api/health');
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe('API_UNREACHABLE');
      expect(isApiBackendUnavailableError(err)).toBe(true);
    }
  });

  it('gera allowlist CORS explícita incluindo par ais-dev/ais-pre e rejeita wildcards', () => {
    expect(parseValidHttpOrigin('*')).toBeNull();
    expect(parseValidHttpOrigin('https://lt7-ponto-digital.pages.dev/alguma-rota')).toBe(
      'https://lt7-ponto-digital.pages.dev'
    );

    expect(
      derivePairedAiStudioOrigin(
        'https://ais-dev-a5he3qlchug5ueqmuwwden-253684557558.europe-west2.run.app'
      )
    ).toBe('https://ais-pre-a5he3qlchug5ueqmuwwden-253684557558.europe-west2.run.app');

    const origins = buildAllowedCorsOrigins({
      APP_URL: 'https://ais-dev-a5he3qlchug5ueqmuwwden-253684557558.europe-west2.run.app',
      FRONTEND_URL: 'https://app.lt7ponto.pt',
      RENDER_EXTERNAL_URL: 'https://lt7-ponto-digital-api.onrender.com',
      CORS_ALLOWED_ORIGINS:
        '*, https://lt7-ponto-digital.pages.dev/, https://develop.lt7-ponto-digital.pages.dev, ftp://invalid.example.com',
      PORT: '8080',
    });

    expect(origins).toContain(
      'https://ais-dev-a5he3qlchug5ueqmuwwden-253684557558.europe-west2.run.app'
    );
    expect(origins).toContain(
      'https://ais-pre-a5he3qlchug5ueqmuwwden-253684557558.europe-west2.run.app'
    );
    expect(origins).toContain('https://app.lt7ponto.pt');
    expect(origins).toContain('https://lt7-ponto-digital-api.onrender.com');
    expect(origins).toContain('https://lt7-ponto-digital.pages.dev');
    expect(origins).toContain('https://develop.lt7-ponto-digital.pages.dev');
    expect(origins).not.toContain('*');

    expect(
      isOriginAllowed(
        'https://ais-pre-a5he3qlchug5ueqmuwwden-253684557558.europe-west2.run.app',
        origins
      )
    ).toBe(true);
    expect(isOriginAllowed('https://lt7-ponto-digital.pages.dev', origins)).toBe(true);
    expect(isOriginAllowed('https://app.lt7ponto.pt', origins)).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', origins)).toBe(false);
    expect(isOriginAllowed('https://custom.lt7ponto.pt', origins, 'custom.lt7ponto.pt')).toBe(true);
  });

  it('sincroniza relógio local com /api/health e corrige timestamp GPS quando o dispositivo está adiantado', async () => {
    const serverTimeMs = Date.parse('2026-11-30T10:00:00.000Z');
    const skewedDeviceNowMs = serverTimeMs + 10 * 60_000; // telemóvel 10 min adiantado
    vi.spyOn(Date, 'now').mockReturnValue(skewedDeviceNowMs);

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ status: 'ok', timestamp: new Date(serverTimeMs).toISOString() }),
            {
              status: 200,
              headers: {
                'content-type': 'application/json',
                'x-server-time-ms': String(serverTimeMs),
              },
            }
          )
      )
    );

    expect(hasServerClockSync()).toBe(false);
    const offset = await syncServerClock(true);
    expect(hasServerClockSync()).toBe(true);
    expect(offset).toBe(-10 * 60_000);

    // Mesmo se o sensor GPS devolver 30s no futuro face ao relógio local, fica limitado e alinhado ao servidor
    const futureHalGpsIso = new Date(skewedDeviceNowMs + 30_000).toISOString();
    const synced = getServerSynchronizedTimestampIso(futureHalGpsIso, skewedDeviceNowMs);
    expect(synced.syncedWithServer).toBe(true);
    expect(synced.capturedAtIso).toBe(new Date(serverTimeMs).toISOString());
    expect(synced.clientNowIso).toBe(new Date(serverTimeMs).toISOString());

    // Leitura capturada 5s antes no telemóvel traduz-se em -5s no servidor
    const validDeviceGpsIso = new Date(skewedDeviceNowMs - 5_000).toISOString();
    const syncedValid = getServerSynchronizedTimestampIso(validDeviceGpsIso, skewedDeviceNowMs);
    expect(syncedValid.capturedAtIso).toBe(new Date(serverTimeMs - 5_000).toISOString());
    expect(syncedValid.clientNowIso).toBe(new Date(serverTimeMs).toISOString());
  });

  it('regista diagnósticos de URL, cabeçalhos de pedido e resposta sanitizados e deteta erro 404 de rota', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const attemptSnapshot = logApiRequestDiagnostics({
      path: '/api/time-entries/prepare',
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-token-123',
        'X-Custom-Debug': 'clock-in',
      },
      context: 'ClockInPage.submitPunchDirectly',
      outcome: 'attempt',
      apiBaseUrl: 'https://lt7-ponto-digital-api.onrender.com/api',
    });

    expect(attemptSnapshot.targetUrl).toBe(
      'https://lt7-ponto-digital-api.onrender.com/api/time-entries/prepare'
    );
    expect(attemptSnapshot.routingMode).toBe('external-base-url');
    expect(attemptSnapshot.headers.authorization).toBe('Bearer [REDACTED]');
    expect(attemptSnapshot.headers['x-custom-debug']).toBe('clock-in');
    expect(infoSpy).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: 'Endpoint de API não encontrado.',
              code: 'API_ROUTE_NOT_FOUND',
            }),
            {
              status: 404,
              statusText: 'Not Found',
              headers: {
                'content-type': 'application/json; charset=utf-8',
                server: 'cloudflare',
                'x-server-time-ms': '1796058880367',
                'set-cookie': 'session=secret',
              },
            }
          )
      )
    );

    let capturedErr: unknown;
    try {
      await apiRequest('/api/time-entries/prepare', { method: 'POST' });
    } catch (err) {
      capturedErr = err;
    }

    const errorSnapshot = logApiRequestDiagnostics({
      path: '/api/time-entries/prepare',
      method: 'POST',
      context: 'ClockInPage.submitPunchDirectly',
      outcome: 'error',
      apiBaseUrl: '',
      error: capturedErr,
    });

    expect(errorSnapshot.targetUrl).toBe('/api/time-entries/prepare');
    expect(errorSnapshot.routingMode).toBe('same-origin-proxy');
    expect(errorSnapshot.responseStatus).toBe(404);
    expect(errorSnapshot.responseHeaders).toMatchObject({
      'content-type': 'application/json; charset=utf-8',
      server: 'cloudflare',
      'x-server-time-ms': '1796058880367',
      'set-cookie': '[REDACTED]',
    });
    expect(errorSnapshot.errorDetails).toEqual({
      name: 'ApiError',
      message: 'Endpoint de API não encontrado.',
      status: 404,
      code: 'API_ROUTE_NOT_FOUND',
      isRouteNotFound: true,
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
