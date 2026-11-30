import { describe, expect, it } from 'vitest';
import {
  MAX_GPS_CAPTURE_AGE_MS,
  MAX_GPS_FUTURE_SKEW_MS,
  validateSubmittedPunchGps,
} from '../shared/gpsValidation';
import { TimeEntryType } from '../src/types/domain';

describe('Validação de GPS e proteção anti-replay no backend (/api/time-entries/prepare)', () => {
  const fixedNowMs = Date.parse('2026-11-29T10:30:00.000Z');

  it('valida captura GPS fresca e associa coordenadas para todos os tipos de batida', () => {
    const punchTypes: TimeEntryType[] = [
      'ENTRADA',
      'PAUSA_INICIO',
      'PAUSA_FIM',
      'SAIDA',
      'TRANSFERENCIA_OBRA',
    ];
    const previousUsages: { capturedAtIso: string; latitude: number; longitude: number }[] = [];

    for (let i = 0; i < punchTypes.length; i++) {
      const capturedAtIso = new Date(fixedNowMs - (punchTypes.length - i) * 5_000).toISOString();
      const result = validateSubmittedPunchGps({
        source: 'PWA',
        requireGps: true,
        maxAccuracyMeters: 30,
        nowMs: fixedNowMs,
        previousUsages,
        gps: {
          latitude: 38.7222524 + i * 0.00001,
          longitude: -9.1393372,
          accuracyMeters: 11.4,
          capturedAtIso,
        },
      });

      expect(result.ok).toBe(true);
      if (result.ok && result.gps) {
        expect(result.gps.capturedAtIso).toBe(capturedAtIso);
        expect(result.gps.accuracyMeters).toBe(11);
        expect(result.gps.latitude).toBeCloseTo(38.722252 + i * 0.00001, 5);
        previousUsages.push({
          capturedAtIso: result.gps.capturedAtIso,
          latitude: result.gps.latitude,
          longitude: result.gps.longitude,
        });
      }
    }
  });

  it('bloqueia batida pela PWA quando GPS não é enviado ou quando localização é obrigatória', () => {
    const missingFromPwa = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: false,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: undefined,
    });

    expect(missingFromPwa).toMatchObject({
      ok: false,
      statusCode: 403,
      code: 'GPS_REQUIRED',
    });

    const missingRequiredPanel = validateSubmittedPunchGps({
      source: 'PAINEL',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: null,
    });

    expect(missingRequiredPanel).toMatchObject({
      ok: false,
      statusCode: 403,
      code: 'GPS_REQUIRED',
    });
  });

  it('rejeita leitura GPS sem capturedAtIso válido ou com horário no futuro', () => {
    const missingTimestamp = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 10,
      },
    });
    expect(missingTimestamp).toMatchObject({
      ok: false,
      statusCode: 400,
      code: 'GPS_TIMESTAMP_INVALID',
    });

    const futureTimestamp = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 10,
        capturedAtIso: new Date(fixedNowMs + MAX_GPS_FUTURE_SKEW_MS + 5_000).toISOString(),
      },
    });
    expect(futureTimestamp).toMatchObject({
      ok: false,
      statusCode: 400,
      code: 'GPS_TIMESTAMP_INVALID',
    });
  });

  it('impede utilização de localização antiga expirada (GPS_STALE)', () => {
    const staleTimestamp = new Date(fixedNowMs - MAX_GPS_CAPTURE_AGE_MS - 1_000).toISOString();
    const res = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 12,
        capturedAtIso: staleTimestamp,
      },
    });

    expect(res).toMatchObject({
      ok: false,
      statusCode: 403,
      code: 'GPS_STALE',
    });
  });

  it('impede reutilização (replay) da mesma leitura GPS numa marcação subsequente (GPS_REPLAYED)', () => {
    const capturedAtIso = new Date(fixedNowMs - 10_000).toISOString();

    const first = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 12,
        capturedAtIso,
      },
    });
    expect(first.ok).toBe(true);

    const replaySameCapture = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      previousUsages: [
        {
          capturedAtIso,
          latitude: 38.722252,
          longitude: -9.139337,
        },
      ],
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 12,
        capturedAtIso,
      },
    });

    expect(replaySameCapture).toMatchObject({
      ok: false,
      statusCode: 403,
      code: 'GPS_REPLAYED',
    });
  });

  it('rejeita precisão insuficiente acima do limite configurado na empresa (GPS_LOW_ACCURACY)', () => {
    const res = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 48,
        capturedAtIso: new Date(fixedNowMs - 3_000).toISOString(),
      },
    });

    expect(res).toMatchObject({
      ok: false,
      statusCode: 403,
      code: 'GPS_LOW_ACCURACY',
    });
  });
});
