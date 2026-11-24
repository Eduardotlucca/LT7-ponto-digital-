import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GPS_TIMEOUT_MS,
  GpsCaptureError,
  MAX_ALLOWED_GPS_ACCURACY_METERS,
  buildGpsRecoveryInstructions,
  captureCurrentGpsPosition,
  formatGpsUiStateLabel,
  isGpsAccuracyAcceptable,
  mapGeolocationPositionError,
} from '../src/utils/geolocation';

describe('Módulo de geolocalização GPS (geolocation)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('usa timeout inicial de 30 segundos e valida o limite de precisão < 30 m', () => {
    expect(DEFAULT_GPS_TIMEOUT_MS).toBe(30000);
    expect(MAX_ALLOWED_GPS_ACCURACY_METERS).toBe(30);

    expect(isGpsAccuracyAcceptable(0)).toBe(true);
    expect(isGpsAccuracyAcceptable(14.5)).toBe(true);
    expect(isGpsAccuracyAcceptable(29.9)).toBe(true);
    expect(isGpsAccuracyAcceptable(30)).toBe(false);
    expect(isGpsAccuracyAcceptable(85)).toBe(false);
    expect(isGpsAccuracyAcceptable(-1)).toBe(false);
    expect(isGpsAccuracyAcceptable(Number.NaN)).toBe(false);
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
    expect(android.iframeNote).toBeNull();

    const ios = buildGpsRecoveryInstructions('IOS_SAFARI', true);
    expect(ios.title).toContain('iPhone');
    expect(ios.steps.some((s) => s.includes('Localização Precisa'))).toBe(true);
    expect(ios.iframeNote).toContain('janela incorporada');
  });

  it('mapeia corretamente erros W3C de geolocalização sem silenciar ou fabricar posição', () => {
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

    const timeout = mapGeolocationPositionError(
      { code: 3, message: 'Timeout' },
      { isIframe: false, permissionState: 'granted' }
    );
    expect(timeout.code).toBe('TIMEOUT');
    expect(timeout.message).toContain('30 s');
  });

  it('rejeita quando o contexto não é HTTPS seguro', async () => {
    vi.stubGlobal('window', {
      isSecureContext: false,
      location: { protocol: 'http:', hostname: 'exemplo.com' },
      self: {},
      top: {},
    });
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
  });

  it('solicita getCurrentPosition com enableHighAccuracy=true, maximumAge=0 e timeout=30000 mesmo se permissions não existir', async () => {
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

    const refWindow = {
      isSecureContext: true,
      location: { protocol: 'https:', hostname: 'app.lt7ponto.pt' },
      self: null as unknown,
      top: null as unknown,
    };
    refWindow.self = refWindow;
    refWindow.top = refWindow;

    vi.stubGlobal('window', refWindow);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition,
        watchPosition: vi.fn(),
        clearWatch: vi.fn(),
      },
    });

    const states: string[] = [];
    const result = await captureCurrentGpsPosition({
      onStateChange: (s) => states.push(s),
    });

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0]?.[2]).toEqual({
      enableHighAccuracy: true,
      timeout: 30000,
      maximumAge: 0,
    });
    expect(states).toContain('REQUESTING_PERMISSION');
    expect(result.latitude).toBe(38.722252);
    expect(result.longitude).toBe(-9.139337);
    expect(result.accuracyMeters).toBe(11.4);
  });

  it('tenta novamente sem ficar preso em estado permanente após permissão passar de denied para prompt', async () => {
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

    const refWindow = {
      isSecureContext: true,
      location: { protocol: 'https:', hostname: 'app.lt7ponto.pt' },
      self: null as unknown,
      top: null as unknown,
    };
    refWindow.self = refWindow;
    refWindow.top = refWindow;

    vi.stubGlobal('window', refWindow);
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

    // Após o funcionário autorizar nas definições, nova tentativa obtém leitura real
    permState = 'granted';
    const retryResult = await captureCurrentGpsPosition();
    expect(retryResult.accuracyMeters).toBe(9.2);
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });
});
