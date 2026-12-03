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

  it('permite batida informativa quando GPS não é enviado na PWA ou no painel (localização não bloqueante)', () => {
    const missingFromPwa = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: false,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: undefined,
    });

    expect(missingFromPwa).toEqual({
      ok: true,
      gps: null,
    });

    const missingFromPanel = validateSubmittedPunchGps({
      source: 'PAINEL',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: null,
    });

    expect(missingFromPanel).toEqual({
      ok: true,
      gps: null,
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

  it('regista precisão informativa mesmo acima do limiar configurado sem bloquear a batida', () => {
    const res = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: false,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 48,
        capturedAtIso: new Date(fixedNowMs - 3_000).toISOString(),
      },
    });

    expect(res.ok).toBe(true);
    if (res.ok && res.gps) {
      expect(res.gps.accuracyMeters).toBe(48);
    }
  });

  it('compensa desvio de relógio do dispositivo móvel via clientNowIso sem falsos positivos de futuro e mantém anti-replay', () => {
    // Simula telemóvel com relógio 1 hora adiantado em relação ao servidor
    const deviceClockNowMs = fixedNowMs + 60 * 60_000;
    const rawCapturedAtIso = new Date(deviceClockNowMs - 4_000).toISOString();
    const clientNowIso = new Date(deviceClockNowMs).toISOString();

    const accepted = validateSubmittedPunchGps({
      source: 'PWA',
      requireGps: true,
      maxAccuracyMeters: 30,
      nowMs: fixedNowMs,
      gps: {
        latitude: 38.722252,
        longitude: -9.139337,
        accuracyMeters: 14,
        capturedAtIso: rawCapturedAtIso,
        clientNowIso,
      },
    });

    expect(accepted.ok).toBe(true);
    if (accepted.ok && accepted.gps) {
      expect(accepted.gps.capturedAtIso).toBe(new Date(fixedNowMs - 4_000).toISOString());
      expect(accepted.gps.rawCapturedAtIso).toBe(rawCapturedAtIso);

      const replayedWithNewServerTime = validateSubmittedPunchGps({
        source: 'PWA',
        requireGps: true,
        maxAccuracyMeters: 30,
        nowMs: fixedNowMs + 5_000,
        previousUsages: [
          {
            capturedAtIso: accepted.gps.capturedAtIso,
            rawCapturedAtIso: accepted.gps.rawCapturedAtIso,
            latitude: accepted.gps.latitude,
            longitude: accepted.gps.longitude,
          },
        ],
        gps: {
          latitude: 38.722252,
          longitude: -9.139337,
          accuracyMeters: 14,
          capturedAtIso: rawCapturedAtIso,
          clientNowIso: new Date(deviceClockNowMs + 5_000).toISOString(),
        },
      });

      expect(replayedWithNewServerTime).toMatchObject({
        ok: false,
        statusCode: 403,
        code: 'GPS_REPLAYED',
      });
    }
  });
});

describe('Ciclo de preparação e confirmação no servidor (/api/time-entries/prepare -> /confirm | /cancel)', () => {
  function toFirestoreBoolFields(record: Record<string, boolean>) {
    const fields: Record<string, { booleanValue: boolean }> = {};
    for (const [k, v] of Object.entries(record)) {
      fields[k] = { booleanValue: v };
    }
    return { mapValue: { fields } };
  }

  async function withTestServer(options: {
    nowRef: { current: number };
    persistedEntries?: Array<{
      id: string;
      type: TimeEntryType;
      recordedAtIso: string;
      workplaceId?: string;
      workplaceName?: string;
      gpsCapturedAtIso?: string;
      latitude?: number;
      longitude?: number;
    }>;
    workplaceRadiusMeters?: number;
  }) {
    const { createApiApp } = await import('../server');
    const http = await import('node:http');
    const { createDefaultModulePermissions } = await import('../shared/modules');
    const defaults = createDefaultModulePermissions();

    const uid = 'emp-lucas-uid';
    const companyId = 'comp-teste-1';
    const workplaceId = 'wp-parque-nacoes';
    const sessionId = 'sess_mobile_lucas_123456';
    const persisted = options.persistedEntries ?? [];
    const workplaceRadius = options.workplaceRadiusMeters ?? 150;

    const mockFirestoreFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url.endsWith(`/users/${uid}`)) {
        return new Response(
          JSON.stringify({
            fields: {
              role: { stringValue: 'FUNCIONARIO' },
              companyId: { stringValue: companyId },
              active: { booleanValue: true },
              accessDeleted: { booleanValue: false },
              authMode: { stringValue: 'USERNAME_PASSWORD' },
              mobileOnly: { booleanValue: true },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url.endsWith(`/userSessions/${uid}`)) {
        return new Response(
          JSON.stringify({
            fields: {
              uid: { stringValue: uid },
              activeSessionId: { stringValue: sessionId },
              version: { integerValue: '1' },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url.endsWith('/modulePermissions/default')) {
        return new Response(
          JSON.stringify({
            fields: {
              superadmin: toFirestoreBoolFields(defaults.superadmin),
              administrador: toFirestoreBoolFields(defaults.administrador),
              funcionario: toFirestoreBoolFields(defaults.funcionario),
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url.endsWith(`/companies/${companyId}`)) {
        return new Response(
          JSON.stringify({
            fields: {
              status: { stringValue: 'ATIVA' },
              requireGpsOnClock: { booleanValue: true },
              maxGpsAccuracyMeters: { integerValue: '50' },
              workplaceIds: { arrayValue: { values: [{ stringValue: workplaceId }] } },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url.endsWith(`/workplaces/${workplaceId}`)) {
        return new Response(
          JSON.stringify({
            fields: {
              companyId: { stringValue: companyId },
              name: { stringValue: 'Parque das Nações' },
              active: { booleanValue: true },
              latitude: { doubleValue: 38.7685 },
              longitude: { doubleValue: -9.094 },
              radiusMeters: { doubleValue: workplaceRadius },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url.includes(':runQuery')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        if (bodyText.includes('employees')) {
          return new Response(
            JSON.stringify([
              {
                document: {
                  name: `projects/test/databases/(default)/documents/employees/emp-doc-1`,
                  fields: {
                    companyId: { stringValue: companyId },
                    status: { stringValue: 'ATIVO' },
                    accessActive: { booleanValue: true },
                    workplaceId: { stringValue: workplaceId },
                    workplaceIds: { arrayValue: { values: [{ stringValue: workplaceId }] } },
                  },
                },
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (bodyText.includes('timeEntries')) {
          const rows = persisted.map((entry) => ({
            document: {
              name: `projects/test/databases/(default)/documents/timeEntries/${entry.id}`,
              fields: {
                companyId: { stringValue: companyId },
                employeeUid: { stringValue: uid },
                type: { stringValue: entry.type },
                recordedAtIso: { stringValue: entry.recordedAtIso },
                ...(entry.workplaceId ? { workplaceId: { stringValue: entry.workplaceId } } : {}),
                ...(entry.workplaceName
                  ? { workplaceName: { stringValue: entry.workplaceName } }
                  : {}),
                ...(entry.gpsCapturedAtIso
                  ? { gpsCapturedAtIso: { stringValue: entry.gpsCapturedAtIso } }
                  : {}),
                ...(typeof entry.latitude === 'number'
                  ? { latitude: { doubleValue: entry.latitude } }
                  : {}),
                ...(typeof entry.longitude === 'number'
                  ? { longitude: { doubleValue: entry.longitude } }
                  : {}),
              },
            },
          }));
          return new Response(JSON.stringify(rows), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
      }

      return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
    };

    const app = createApiApp({
      now: () => options.nowRef.current,
      verifyIdToken: async () =>
        ({
          uid,
          email: 'lucas.sa.test@usr.lt7ponto.pt',
          email_verified: false,
          auth_time: Math.floor(options.nowRef.current / 1000) - 60,
          firebase: { sign_in_provider: 'password', identities: {} },
        }) as never,
      firestoreFetch: mockFirestoreFetch,
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    const callApi = async (route: string, body: unknown) => {
      const response = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer fake-jwt-token',
          'x-lt7-session-id': sessionId,
          'x-lt7-device-type': 'mobile',
        },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as Record<string, unknown>;
      return { status: response.status, json };
    };

    return {
      companyId,
      workplaceId,
      callApi,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
  }

  it('permite repetir ENTRADA em menos de 1 minuto quando a tentativa anterior não foi confirmada no Firestore, e só bloqueia após /confirm', async () => {
    const startMs = Date.parse('2026-12-02T11:10:26.000Z');
    const nowRef = { current: startMs };
    const persistedEntries: Array<{
      id: string;
      type: TimeEntryType;
      recordedAtIso: string;
      workplaceId?: string;
      workplaceName?: string;
      gpsCapturedAtIso?: string;
      latitude?: number;
      longitude?: number;
    }> = [];
    const ctx = await withTestServer({ nowRef, persistedEntries });

    try {
      const firstGpsIso = new Date(nowRef.current - 2_000).toISOString();
      // 1. Primeira preparação (ex.: 11:10:26) -> 200 OK
      const firstPrep = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'ENTRADA',
        source: 'PWA',
        clientRequestId: 'req_attempt_1_failed',
        targetWorkplaceId: ctx.workplaceId,
        gps: {
          latitude: 38.7685,
          longitude: -9.094,
          accuracyMeters: 10,
          capturedAtIso: firstGpsIso,
          clientNowIso: new Date(nowRef.current).toISOString(),
        },
      });
      expect(firstPrep.status).toBe(200);
      expect(firstPrep.json.type).toBe('ENTRADA');
      expect(firstPrep.json.gpsStatus).toBe('VALIDADO_PERIMETRO');

      // Simula falha ao gravar no Firestore (sem /confirm). Cancela pendente:
      const cancelRes = await ctx.callApi('/api/time-entries/cancel', {
        companyId: ctx.companyId,
        clientRequestId: 'req_attempt_1_failed',
        integrityHash: firstPrep.json.integrityHash,
      });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.json.cancelled).toBe(true);

      // 2. Nova tentativa 43 segundos depois (11:11:09) -> DEVE SER ACEITE, mesmo < 1 min e mesmo se o cliente nem tivesse conseguido chamar /cancel
      nowRef.current = startMs + 43_000;
      const secondPrepNoConfirmBefore = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'ENTRADA',
        source: 'PWA',
        clientRequestId: 'req_attempt_2_also_unconfirmed',
        targetWorkplaceId: ctx.workplaceId,
        gps: {
          latitude: 38.7685,
          longitude: -9.094,
          accuracyMeters: 10,
          capturedAtIso: firstGpsIso,
          clientNowIso: new Date(nowRef.current).toISOString(),
        },
      });
      expect(secondPrepNoConfirmBefore.status).toBe(200);

      // Agora simula outra falha SEM sequer chamar /cancel (ex.: quebra de rede), e tenta novamente 5s depois
      nowRef.current = startMs + 48_000;
      const thirdGpsIso = new Date(nowRef.current - 1_000).toISOString();
      const thirdPrep = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'ENTRADA',
        source: 'PWA',
        clientRequestId: 'req_attempt_3_succeeds',
        targetWorkplaceId: ctx.workplaceId,
        gps: {
          latitude: 38.7685,
          longitude: -9.094,
          accuracyMeters: 9,
          capturedAtIso: thirdGpsIso,
          clientNowIso: new Date(nowRef.current).toISOString(),
        },
      });
      expect(thirdPrep.status).toBe(200);

      // 3. Firestore addDoc tem sucesso -> cliente chama /api/time-entries/confirm
      const confirmRes = await ctx.callApi('/api/time-entries/confirm', {
        companyId: ctx.companyId,
        clientRequestId: 'req_attempt_3_succeeds',
        integrityHash: thirdPrep.json.integrityHash,
        timeEntryId: 'fs-entry-1',
      });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.json.confirmed).toBe(true);

      // 3b. Mesmo antes do Firestore devolver o documento na query (janela < 15s), o próximo passo já é reconhecido e o replay de GPS é bloqueado
      nowRef.current = startMs + 55_000;
      const graceWindowReplay = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'PAUSA_INICIO',
        source: 'PWA',
        clientRequestId: 'req_pausa_grace_replay',
        gps: {
          latitude: 38.7685,
          longitude: -9.094,
          accuracyMeters: 9,
          capturedAtIso: thirdGpsIso,
          clientNowIso: new Date(nowRef.current).toISOString(),
        },
      });
      expect(graceWindowReplay.status).toBe(403);
      expect(graceWindowReplay.json.code).toBe('GPS_REPLAYED');

      // Simula o documento gravado no Firestore a ficar visível nas queries seguintes
      persistedEntries.push({
        id: 'fs-entry-1',
        type: 'ENTRADA',
        recordedAtIso: String(thirdPrep.json.recordedAtIso),
        workplaceId: ctx.workplaceId,
        workplaceName: 'Parque das Nações',
        gpsCapturedAtIso: thirdGpsIso,
        latitude: 38.7685,
        longitude: -9.094,
      });

      // 4. Agora SIM, repetir ENTRADA em menos de 1 minuto (20s após confirmação) deve ser bloqueado com DUPLICATE_TIME_ENTRY
      nowRef.current = startMs + 68_000;
      const duplicateEntrada = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'ENTRADA',
        source: 'PWA',
        clientRequestId: 'req_attempt_4_dup',
        targetWorkplaceId: ctx.workplaceId,
      });
      expect(duplicateEntrada.status).toBe(409);
      expect(duplicateEntrada.json.code).toBe('DUPLICATE_TIME_ENTRY');
      expect(String(duplicateEntrada.json.error)).toContain('menos de 1 minuto');

      // 5. E o próximo passo válido (PAUSA_INICIO) está autorizado, mas recusa replay da mesma captura GPS confirmada
      const replayGpsOnNextStep = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'PAUSA_INICIO',
        source: 'PWA',
        clientRequestId: 'req_pausa_replayed_gps',
        gps: {
          latitude: 38.7685,
          longitude: -9.094,
          accuracyMeters: 9,
          capturedAtIso: thirdGpsIso,
          clientNowIso: new Date(nowRef.current).toISOString(),
        },
      });
      expect(replayGpsOnNextStep.status).toBe(403);
      expect(replayGpsOnNextStep.json.code).toBe('GPS_REPLAYED');

      const validNextStep = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'PAUSA_INICIO',
        source: 'PWA',
        clientRequestId: 'req_pausa_valid',
        gps: {
          latitude: 38.7685,
          longitude: -9.094,
          accuracyMeters: 9,
          capturedAtIso: new Date(nowRef.current - 500).toISOString(),
          clientNowIso: new Date(nowRef.current).toISOString(),
        },
      });
      expect(validNextStep.status).toBe(200);
      expect(validNextStep.json.type).toBe('PAUSA_INICIO');
    } finally {
      await ctx.close();
    }
  });

  it('garante que distanceMeters arredondado nunca ultrapassa geofenceRadiusMeters quando gpsStatus é VALIDADO_PERIMETRO', async () => {
    const nowRef = { current: Date.parse('2026-12-02T11:20:00.000Z') };
    // ~50.5m a norte de 38.7685 com raio 50.4m -> Math.round(dist) = 51 > 50.4 -> não pode emitir VALIDADO_PERIMETRO com 51 > 50.4
    const ctx = await withTestServer({ nowRef, workplaceRadiusMeters: 50.4 });
    try {
      const prep = await ctx.callApi('/api/time-entries/prepare', {
        companyId: ctx.companyId,
        type: 'ENTRADA',
        source: 'PWA',
        clientRequestId: 'req_edge_radius',
        targetWorkplaceId: ctx.workplaceId,
        gps: {
          latitude: 38.768954,
          longitude: -9.094,
          accuracyMeters: 10,
          capturedAtIso: new Date(nowRef.current - 1_000).toISOString(),
          clientNowIso: new Date(nowRef.current).toISOString(),
        },
      });
      expect(prep.status).toBe(200);
      if (prep.json.gpsStatus === 'VALIDADO_PERIMETRO') {
        expect(Number(prep.json.distanceMeters)).toBeLessThanOrEqual(
          Number(prep.json.geofenceRadiusMeters)
        );
      } else {
        expect(prep.json.gpsStatus).toBe('CAPTURADO');
      }
    } finally {
      await ctx.close();
    }
  });
});
