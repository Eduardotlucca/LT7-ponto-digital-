export const MAX_GPS_CAPTURE_AGE_MS = 90_000;
export const MAX_GPS_FUTURE_SKEW_MS = 120_000;

export type PunchSource = 'PWA' | 'PAINEL';

export interface SubmittedPunchGpsInput {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAtIso?: string | null;
  clientNowIso?: string | null;
}

export interface PreviousGpsUsage {
  capturedAtIso?: string | null;
  rawCapturedAtIso?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface NormalizedPunchGps {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAtIso: string;
  rawCapturedAtIso?: string;
  fingerprint: string;
}

export type GpsValidationErrorCode =
  | 'GPS_REQUIRED'
  | 'GPS_INVALID_COORDS'
  | 'GPS_TIMESTAMP_INVALID'
  | 'GPS_STALE'
  | 'GPS_REPLAYED'
  | 'GPS_LOW_ACCURACY';

export type PunchGpsValidationResult =
  | {
      ok: true;
      gps: NormalizedPunchGps | null;
    }
  | {
      ok: false;
      statusCode: 400 | 403;
      code: GpsValidationErrorCode;
      error: string;
    };

export function buildGpsFingerprint(
  capturedAtIso: string,
  latitude: number,
  longitude: number
): string {
  return `${capturedAtIso}|${latitude.toFixed(6)}|${longitude.toFixed(6)}`;
}

export function validateSubmittedPunchGps(params: {
  source: PunchSource;
  requireGps: boolean;
  gps: SubmittedPunchGpsInput | null | undefined;
  maxAccuracyMeters: number;
  nowMs?: number;
  previousUsages?: PreviousGpsUsage[];
}): PunchGpsValidationResult {
  const nowMs = params.nowMs ?? Date.now();

  if (!params.gps) {
    if (params.source === 'PWA' || params.requireGps) {
      return {
        ok: false,
        statusCode: 403,
        code: 'GPS_REQUIRED',
        error: 'A localização GPS é obrigatória para registar o ponto.',
      };
    }
    return { ok: true, gps: null };
  }

  const { latitude, longitude, accuracyMeters, capturedAtIso, clientNowIso } = params.gps;

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(accuracyMeters) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    accuracyMeters < 0 ||
    accuracyMeters > 100_000
  ) {
    return {
      ok: false,
      statusCode: 400,
      code: 'GPS_INVALID_COORDS',
      error: 'Coordenadas GPS inválidas recebidas do dispositivo.',
    };
  }

  const trimmedCapturedAt = typeof capturedAtIso === 'string' ? capturedAtIso.trim() : '';
  const capturedAtMs = trimmedCapturedAt ? Date.parse(trimmedCapturedAt) : Number.NaN;

  if (!trimmedCapturedAt || !Number.isFinite(capturedAtMs)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'GPS_TIMESTAMP_INVALID',
      error:
        'A leitura GPS enviada não contém um horário de captura válido. Capture novamente a localização atual.',
    };
  }

  const trimmedClientNow = typeof clientNowIso === 'string' ? clientNowIso.trim() : '';
  const parsedClientNowMs = trimmedClientNow ? Date.parse(trimmedClientNow) : Number.NaN;
  const hasValidClientClock = Number.isFinite(parsedClientNowMs);

  let effectiveCapturedAtMs: number;
  if (hasValidClientClock) {
    const deviceFutureSkewMs = capturedAtMs - parsedClientNowMs;
    if (deviceFutureSkewMs > MAX_GPS_FUTURE_SKEW_MS) {
      return {
        ok: false,
        statusCode: 400,
        code: 'GPS_TIMESTAMP_INVALID',
        error:
          'O horário da captura GPS é inválido (no futuro). Verifique a hora do dispositivo e capture novamente.',
      };
    }
    const captureAgeMs = Math.max(0, parsedClientNowMs - capturedAtMs);
    if (captureAgeMs > MAX_GPS_CAPTURE_AGE_MS) {
      return {
        ok: false,
        statusCode: 403,
        code: 'GPS_STALE',
        error:
          'A localização capturada expirou. Capture uma nova localização atual no momento da marcação.',
      };
    }
    // Alinha o instante de captura à linha temporal autoritativa do servidor preservando a idade real da leitura
    effectiveCapturedAtMs = nowMs - captureAgeMs;
  } else {
    if (capturedAtMs - nowMs > MAX_GPS_FUTURE_SKEW_MS) {
      return {
        ok: false,
        statusCode: 400,
        code: 'GPS_TIMESTAMP_INVALID',
        error:
          'O horário da captura GPS é inválido (no futuro). Verifique a hora do dispositivo e capture novamente.',
      };
    }

    if (nowMs - capturedAtMs > MAX_GPS_CAPTURE_AGE_MS) {
      return {
        ok: false,
        statusCode: 403,
        code: 'GPS_STALE',
        error:
          'A localização capturada expirou. Capture uma nova localização atual no momento da marcação.',
      };
    }

    // Se o relógio do dispositivo estiver ligeiramente adiantado dentro da tolerância, ancora no máximo ao tempo do servidor
    effectiveCapturedAtMs = Math.min(capturedAtMs, nowMs);
  }

  const normalizedLat = Number(latitude.toFixed(6));
  const normalizedLon = Number(longitude.toFixed(6));
  const normalizedAcc = Math.round(accuracyMeters);
  const rawCapturedAtIso = new Date(capturedAtMs).toISOString();
  const normalizedCapturedAtIso = new Date(effectiveCapturedAtMs).toISOString();
  const fingerprint = buildGpsFingerprint(normalizedCapturedAtIso, normalizedLat, normalizedLon);
  const rawFingerprint = buildGpsFingerprint(rawCapturedAtIso, normalizedLat, normalizedLon);

  if (params.previousUsages && params.previousUsages.length > 0) {
    for (const prev of params.previousUsages) {
      const candidateIsos = [prev.capturedAtIso, prev.rawCapturedAtIso]
        .filter((val): val is string => typeof val === 'string' && val.trim().length > 0)
        .map((val) => Date.parse(val))
        .filter((ms) => Number.isFinite(ms))
        .map((ms) => new Date(ms).toISOString());

      for (const prevIso of candidateIsos) {
        if (prevIso === normalizedCapturedAtIso || prevIso === rawCapturedAtIso) {
          return {
            ok: false,
            statusCode: 403,
            code: 'GPS_REPLAYED',
            error:
              'Esta leitura GPS já foi utilizada numa marcação anterior. Capture uma nova localização atual.',
          };
        }

        if (
          typeof prev.latitude === 'number' &&
          typeof prev.longitude === 'number' &&
          (buildGpsFingerprint(prevIso, prev.latitude, prev.longitude) === fingerprint ||
            buildGpsFingerprint(prevIso, prev.latitude, prev.longitude) === rawFingerprint)
        ) {
          return {
            ok: false,
            statusCode: 403,
            code: 'GPS_REPLAYED',
            error:
              'Esta leitura GPS já foi utilizada numa marcação anterior. Capture uma nova localização atual.',
          };
        }
      }
    }
  }

  return {
    ok: true,
    gps: {
      latitude: normalizedLat,
      longitude: normalizedLon,
      accuracyMeters: normalizedAcc,
      capturedAtIso: normalizedCapturedAtIso,
      ...(rawCapturedAtIso !== normalizedCapturedAtIso ? { rawCapturedAtIso } : {}),
      fingerprint,
    },
  };
}
