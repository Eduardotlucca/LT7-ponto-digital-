import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GPS_TIMEOUT_MS,
  GpsCaptureError,
  MAX_ALLOWED_GPS_ACCURACY_METERS,
  buildGpsRecoveryInstructions,
  captureCurrentGpsPosition,
  clearStoredGpsPermissionGrant,
  evaluateGeofenceLocally,
  formatGpsUiStateLabel,
  getInitialGpsOnboardingState,
  hasAttemptedInitialGpsPrompt,
  hasStoredGpsPermissionGrant,
  isGpsAccuracyAcceptable,
  mapGeolocationPositionError,
  markInitialGpsPromptAttempted,
  requestInitialGpsPermissionOnce,
} from '../src/utils/geolocation';
import { buildGoogleMapsUrl, formatCoordinatesPT } from '../src/utils/formatters';
import { WorkplaceRecord } from '../src/types/domain';

function listTsFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsFilesRecursive(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function createMemoryWindowStub(opts?: {
  isSecureContext?: boolean;
  protocol?: string;
  host?: string;
}) {
  const store = new Map<string, string>();
  const refWindow = {
    isSecureContext: opts?.isSecureContext ?? true,
    location: {
      protocol: opts?.protocol ?? 'https:',
      hostname: opts?.host ?? 'app.lt7ponto.pt',
    },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
    self: null as unknown,
    top: null as unknown,
  };
  refWindow.self = refWindow;
  refWindow.top = refWindow;
  return { refWindow, store };
}

describe('Módulo de geolocalização GPS (geolocation)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('usa timeout obrigatório de 15 segundos (15000 ms) e valida o limite de precisão < 30 m', () => {
    expect(DEFAULT_GPS_TIMEOUT_MS).toBe(15000);
    expect(MAX_ALLOWED_GPS_ACCURACY_METERS).toBe(30);

    expect(isGpsAccuracyAcceptable(0)).toBe(true);
    expect(isGpsAccuracyAcceptable(14.5)).toBe(true);
    expect(isGpsAccuracyAcceptable(29.9)).toBe(true);
    expect(isGpsAccuracyAcceptable(30)).toBe(false);
    expect(isGpsAccuracyAcceptable(85)).toBe(false);
    expect(isGpsAccuracyAcceptable(-1)).toBe(false);
    expect(isGpsAccuracyAcceptable(Number.NaN)).toBe(false);
  });

  it('garante que watchPosition não é utilizado em nenhum módulo de execução do projeto', () => {
    const srcFiles = listTsFilesRecursive(path.resolve(process.cwd(), 'src'));
    const sharedFiles = listTsFilesRecursive(path.resolve(process.cwd(), 'shared'));
    const serverFile = path.resolve(process.cwd(), 'server.ts');

    for (const filePath of [...srcFiles, ...sharedFiles, serverFile]) {
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(content).not.toMatch(/\bwatchPosition\s*\(/);
      expect(content).not.toContain('captureRefinedGpsPosition');
    }
  });

  it('gera rótulos PT-PT corretos para os 7 estados visuais de GPS', () => {
    expect(formatGpsUiStateLabel('AWAITING_PERMISSION')).toBe('Aguardando permissão');
    expect(formatGpsUiStateLabel('REQUESTING_PERMISSION')).toBe('Solicitando localização');
    expect(formatGpsUiStateLabel('CAPTURING_GPS')).toBe('Capturando GPS');
    expect(formatGpsUiStateLabel('LOCATION_OBTAINED')).toBe('Localização obtida');
    expect(formatGpsUiStateLabel('LOW_ACCURACY')).toBe('Precisão insuficiente');
    expect(formatGpsUiStateLabel('PERMISSION_DENIED')).toBe('Permissão recusada');
    expect(formatGpsUiStateLabel('LOCATION_ERROR')).toBe('Erro de localização');
  });

  it('fornece instruções específicas para Android/Chrome, iPhone/Safari e iframe incorporado', () => {
    const android = buildGpsRecoveryInstructions('ANDROID_CHROME', false);
    expect(android.title).toContain('Android');
    expect(android.steps.length).toBeGreaterThanOrEqual(3);
    expect(android.steps.some((s) => s.includes('PWA'))).toBe(true);
    expect(android.iframeNote).toBeNull();

    const ios = buildGpsRecoveryInstructions('IOS_SAFARI', true);
    expect(ios.title).toContain('iPhone');
    expect(ios.steps.some((s) => s.includes('Localização Precisa'))).toBe(true);
    expect(ios.iframeNote).toContain('janela incorporada');
  });

  it('mapeia corretamente erros W3C de geolocalização (permissão negada, GPS indisponível, timeout 15s)', () => {
    const denied = mapGeolocationPositionError(
      { code: 1, message: 'User denied' },
      { isIframe: false, permissionState: 'denied' }
    );
    expect(denied).toBeInstanceOf(GpsCaptureError);
    expect(denied.code).toBe('PERMISSION_DENIED');

    const unavailable = mapGeolocationPositionError(
      { code: 2, message: 'Position unavailable' },
      { isIframe: false, permissionState: 'granted' }
    );
    expect(unavailable.code).toBe('POSITION_UNAVAILABLE');
    expect(unavailable.message).toContain('Não foi possível determinar');

    const timeout = mapGeolocationPositionError(
      { code: 3, message: 'Timeout' },
      { isIframe: false, permissionState: 'granted' }
    );
    expect(timeout.code).toBe('TIMEOUT');
    expect(timeout.message).toContain('15 s');
  });

  it('rejeita quando o contexto não é HTTPS seguro ou quando geolocalização não é suportada', async () => {
    const { refWindow } = createMemoryWindowStub({
      isSecureContext: false,
      protocol: 'http:',
      host: 'exemplo.com',
    });
    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: vi.fn(),
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    await expect(captureCurrentGpsPosition()).rejects.toMatchObject({
      name: 'GpsCaptureError',
      code: 'INSECURE_CONTEXT',
    });

    vi.stubGlobal('window', createMemoryWindowStub().refWindow);
    vi.stubGlobal('navigator', {});
    await expect(captureCurrentGpsPosition()).rejects.toMatchObject({
      name: 'GpsCaptureError',
      code: 'UNSUPPORTED',
    });
  });

  it('solicita getCurrentPosition com enableHighAccuracy=true, maximumAge=0 e timeout=15000 e nunca chama watchPosition', async () => {
    const watchPosition = vi.fn();
    const getCurrentPosition = vi.fn(
      (
        success: PositionCallback,
        _error?: PositionErrorCallback | null,
        _options?: PositionOptions
      ) => {
        success({
          coords: {
            latitude: 38.722252,
            longitude: -9.139337,
            accuracy: 11.4,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: 1795420800000,
          toJSON: () => ({}),
        });
      }
    );

    const { refWindow } = createMemoryWindowStub();
    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition,
        watchPosition,
        clearWatch: vi.fn(),
      },
    });

    const states: string[] = [];
    const result = await captureCurrentGpsPosition({
      onStateChange: (s) => states.push(s),
    });

    expect(watchPosition).not.toHaveBeenCalled();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0]?.[2]).toEqual({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    });
    expect(states).toContain('REQUESTING_PERMISSION');
    expect(result.latitude).toBe(38.722252);
    expect(result.longitude).toBe(-9.139337);
    expect(result.accuracyMeters).toBe(11.4);
    expect(result.capturedAtIso).toBe(new Date(1795420800000).toISOString());
  });

  it('propaga erro POSITION_UNAVAILABLE quando GPS está indisponível', async () => {
    const { refWindow } = createMemoryWindowStub();
    const getCurrentPosition = vi.fn((_success: PositionCallback, error: PositionErrorCallback) => {
      error({
        code: 2,
        message: 'GPS off',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      });
    });

    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      permissions: { query: vi.fn(async () => ({ state: 'granted' })) },
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    await expect(captureCurrentGpsPosition()).rejects.toMatchObject({
      code: 'POSITION_UNAVAILABLE',
    });
  });

  it('tenta novamente sem ficar preso em estado permanente após permissão passar de denied para granted', async () => {
    const getCurrentPosition = vi
      .fn()
      .mockImplementationOnce((_success: PositionCallback, error: PositionErrorCallback) => {
        error({
          code: 1,
          message: 'User denied Geolocation',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      })
      .mockImplementationOnce((success: PositionCallback) => {
        success({
          coords: {
            latitude: 41.157944,
            longitude: -8.629105,
            accuracy: 9.2,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: 1795420810000,
          toJSON: () => ({}),
        });
      });

    let permState: 'denied' | 'granted' = 'denied';
    const queryPerm = vi.fn(async () => ({ state: permState }));

    vi.stubGlobal('window', createMemoryWindowStub().refWindow);
    vi.stubGlobal('navigator', {
      permissions: { query: queryPerm },
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    await expect(captureCurrentGpsPosition()).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });

    permState = 'granted';
    const retryResult = await captureCurrentGpsPosition();
    expect(retryResult.accuracyMeters).toBe(9.2);
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it('memoriza permissão concedida na 1ª captura em navegadores sem Permissions API e limpa em caso de recusa', async () => {
    const { refWindow } = createMemoryWindowStub();
    const getCurrentPosition = vi
      .fn()
      .mockImplementationOnce((success: PositionCallback) => {
        success({
          coords: {
            latitude: 38.722252,
            longitude: -9.139337,
            accuracy: 10.5,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      })
      .mockImplementationOnce((success: PositionCallback) => {
        success({
          coords: {
            latitude: 38.72229,
            longitude: -9.13931,
            accuracy: 8.1,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      })
      .mockImplementationOnce((_success: PositionCallback, error: PositionErrorCallback) => {
        error({
          code: 1,
          message: 'Denied',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      });

    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    const firstStates: string[] = [];
    await captureCurrentGpsPosition({ onStateChange: (s) => firstStates.push(s) });
    expect(firstStates).toContain('REQUESTING_PERMISSION');
    expect(hasStoredGpsPermissionGrant()).toBe(true);

    const secondStates: string[] = [];
    await captureCurrentGpsPosition({ onStateChange: (s) => secondStates.push(s) });
    expect(secondStates).toContain('CAPTURING_GPS');
    expect(secondStates).not.toContain('REQUESTING_PERMISSION');

    await expect(captureCurrentGpsPosition()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(hasStoredGpsPermissionGrant()).toBe(false);
    clearStoredGpsPermissionGrant();
  });

  it('coalesce pedidos GPS simultâneos numa única chamada ao navegador (sem prompts duplicados)', async () => {
    const pendingCallbacks: PositionCallback[] = [];
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      pendingCallbacks.push(success);
    });

    vi.stubGlobal('window', createMemoryWindowStub().refWindow);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    const p1 = captureCurrentGpsPosition();
    const p2 = captureCurrentGpsPosition();

    await Promise.resolve();
    await Promise.resolve();

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    pendingCallbacks[0]?.({
      coords: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracy: 7.4,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.accuracyMeters).toBe(7.4);
    expect(r2.accuracyMeters).toBe(7.4);
  });

  it('onboarding inicial mostra explicação apenas no primeiro acesso, respeita permissão já concedida e nunca guarda coordenadas fora das batidas', async () => {
    const { refWindow, store } = createMemoryWindowStub();
    let permState: 'prompt' | 'granted' | 'denied' = 'prompt';

    const getCurrentPosition = vi.fn(
      (success: PositionCallback, _err?: PositionErrorCallback | null, _opts?: PositionOptions) => {
        success({
          coords: {
            latitude: 38.722252,
            longitude: -9.139337,
            accuracy: 9.8,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      }
    );

    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      permissions: { query: vi.fn(async () => ({ state: permState })) },
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    // Primeiro acesso com permissão 'prompt': deve apresentar modal explicativo antes de pedir ao SO
    const firstCheck = await getInitialGpsOnboardingState();
    expect(firstCheck).toEqual({ shouldShow: true, effectiveState: 'prompt' });
    expect(getCurrentPosition).not.toHaveBeenCalled();

    // Utilizador toca em "Autorizar localização": solicita com timeout 15000 e maximumAge 0
    const promptResult = await requestInitialGpsPermissionOnce();
    expect(promptResult).toBe('granted');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0]?.[2]).toEqual({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    });

    // Nenhuma coordenada (latitude/longitude) foi armazenada no localStorage!
    const storedValues = Array.from(store.values()).join('|');
    expect(storedValues).not.toContain('38.722');
    expect(storedValues).not.toContain('-9.139');

    // Se já estiver concedida em acessos seguintes, onboarding não volta a aparecer nem chama GPS
    permState = 'granted';
    const nextCheck = await getInitialGpsOnboardingState();
    expect(nextCheck).toEqual({ shouldShow: false, effectiveState: 'granted' });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('respeita permissão já concedida anteriormente mesmo no primeiro acesso na nova sessão', async () => {
    const { refWindow } = createMemoryWindowStub();
    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      permissions: { query: vi.fn(async () => ({ state: 'granted' })) },
      geolocation: {
        getCurrentPosition: vi.fn(),
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    const check = await getInitialGpsOnboardingState();
    expect(check).toEqual({ shouldShow: false, effectiveState: 'granted' });
    expect(hasStoredGpsPermissionGrant()).toBe(true);
  });

  it('mostra instruções no primeiro acesso quando permissão já foi negada e não repete após dispensar', async () => {
    const { refWindow } = createMemoryWindowStub();
    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      permissions: { query: vi.fn(async () => ({ state: 'denied' })) },
      geolocation: {
        getCurrentPosition: vi.fn(),
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    const firstDenied = await getInitialGpsOnboardingState();
    expect(firstDenied).toEqual({ shouldShow: true, effectiveState: 'denied' });
    expect(hasAttemptedInitialGpsPrompt()).toBe(false);

    markInitialGpsPromptAttempted();
    const secondDenied = await getInitialGpsOnboardingState();
    expect(secondDenied).toEqual({ shouldShow: false, effectiveState: 'denied' });
  });

  it('avalia corretamente geofence local dentro/fora do raio e precisão insuficiente', () => {
    const workplaces: WorkplaceRecord[] = [
      {
        id: 'wp1',
        companyId: 'c1',
        name: 'Obra Centro',
        active: true,
        latitude: 38.722252,
        longitude: -9.139337,
        radiusMeters: 150,
      } as WorkplaceRecord,
    ];

    const inside = evaluateGeofenceLocally(
      {
        latitude: 38.7223,
        longitude: -9.1393,
        accuracyMeters: 12,
        capturedAtIso: new Date().toISOString(),
      },
      workplaces
    );
    expect(inside.authorized).toBe(true);
    expect(inside.reason).toBe('INSIDE');

    const outside = evaluateGeofenceLocally(
      {
        latitude: 38.73,
        longitude: -9.15,
        accuracyMeters: 10,
        capturedAtIso: new Date().toISOString(),
      },
      workplaces
    );
    expect(outside.authorized).toBe(false);
    expect(outside.reason).toBe('OUTSIDE');

    const lowAcc = evaluateGeofenceLocally(
      {
        latitude: 38.7223,
        longitude: -9.1393,
        accuracyMeters: 45,
        capturedAtIso: new Date().toISOString(),
      },
      workplaces
    );
    expect(lowAcc.authorized).toBe(false);
    expect(lowAcc.reason).toBe('LOW_ACCURACY');
  });

  it('formata coordenadas GPS e gera URL seguro para Google Maps no painel da empresa', () => {
    expect(formatCoordinatesPT(38.722252, -9.139337)).toBe('38.72225, -9.13934');
    expect(formatCoordinatesPT(null, -9.139337)).toBe('—');

    expect(buildGoogleMapsUrl(38.722252, -9.139337)).toBe(
      'https://www.google.com/maps?q=38.722252,-9.139337'
    );
    expect(buildGoogleMapsUrl(95, -9.13)).toBeNull();
    expect(buildGoogleMapsUrl(38.72, Number.NaN)).toBeNull();
    expect(buildGoogleMapsUrl(null, null)).toBeNull();
  });

  it('formata coordenadas GPS e gera URL seguro para Google Maps no painel da empresa', () => {
    expect(formatCoordinatesPT(38.722252, -9.139337)).toBe('38.72225, -9.13934');
    expect(formatCoordinatesPT(null, -9.139337)).toBe('—');

    expect(buildGoogleMapsUrl(38.722252, -9.139337)).toBe(
      'https://www.google.com/maps?q=38.722252,-9.139337'
    );
    expect(buildGoogleMapsUrl(95, -9.13)).toBeNull();
    expect(buildGoogleMapsUrl(38.72, Number.NaN)).toBeNull();
    expect(buildGoogleMapsUrl(null, null)).toBeNull();
  });

  it('solicita permissão de geolocalização apenas no primeiro acesso e não repete em aberturas seguintes', async () => {
    const store = new Map<string, string>();
    const refWindow = {
      isSecureContext: true,
      location: { protocol: 'https:', hostname: 'app.lt7ponto.pt' },
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
      self: null as unknown,
      top: null as unknown,
    };
    refWindow.self = refWindow;
    refWindow.top = refWindow;

    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: {
          latitude: 38.722252,
          longitude: -9.139337,
          accuracy: 10,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
    });

    let permState: 'prompt' | 'granted' = 'prompt';
    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      permissions: {
        query: vi.fn(async () => ({ state: permState })),
      },
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    // Primeiro acesso com permissão ainda em 'prompt': pede uma única vez
    const first = await requestInitialGpsPermissionOnce();
    expect(first).toBe('granted');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);

    // Mesmo se a Permissions API continuasse a reportar 'prompt' num navegador restrito,
    // a segunda abertura não volta a pedir ao utilizador
    const second = await requestInitialGpsPermissionOnce();
    expect(second).toBe('prompt');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);

    // Se já estiver 'granted', devolve 'granted' sem chamar getCurrentPosition
    permState = 'granted';
    const third = await requestInitialGpsPermissionOnce();
    expect(third).toBe('granted');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('não volta a solicitar permissão inicial após recusa no primeiro acesso', async () => {
    const store = new Map<string, string>();
    const refWindow = {
      isSecureContext: true,
      location: { protocol: 'https:', hostname: 'app.lt7ponto.pt' },
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
      self: null as unknown,
      top: null as unknown,
    };
    refWindow.self = refWindow;
    refWindow.top = refWindow;

    const getCurrentPosition = vi.fn((_success: PositionCallback, error: PositionErrorCallback) => {
      error({
        code: 1,
        message: 'Denied',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      });
    });

    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    const first = await requestInitialGpsPermissionOnce();
    expect(first).toBe('denied');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);

    const second = await requestInitialGpsPermissionOnce();
    expect(second).toBe('unsupported');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('normaliza position.timestamp em microssegundos para milissegundos válidos sem gerar datas no futuro distante', async () => {
    const microsTimestamp = 1795420800000 * 1000;
    const { refWindow } = createMemoryWindowStub();
    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      permissions: { query: vi.fn(async () => ({ state: 'granted' })) },
      geolocation: {
        getCurrentPosition: vi.fn((success: PositionCallback) => {
          success({
            coords: {
              latitude: 38.722252,
              longitude: -9.139337,
              accuracy: 9,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: microsTimestamp,
            toJSON: () => ({}),
          });
        }),
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    const result = await captureCurrentGpsPosition();
    expect(result.capturedAtIso).toBe(new Date(1795420800000).toISOString());
  });
});
