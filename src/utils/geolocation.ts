import { TimeEntryType, WorkplaceRecord } from '../types/domain';

export const MAX_ALLOWED_GPS_ACCURACY_METERS = 30;

export interface GpsCaptureResult {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAtIso: string;
}

export interface LocalGeofenceEvaluation {
  authorized: boolean;
  reason: 'INSIDE' | 'OUTSIDE' | 'NO_WORKPLACES' | 'LOW_ACCURACY';
  nearestWorkplace: WorkplaceRecord | null;
  distanceMeters: number | null;
}

export function isGpsAccuracyAcceptable(
  accuracyMeters: number,
  maxMeters = MAX_ALLOWED_GPS_ACCURACY_METERS
): boolean {
  return Number.isFinite(accuracyMeters) && accuracyMeters >= 0 && accuracyMeters < maxMeters;
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadiusMeters = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
}

export function captureCurrentGpsPosition(timeoutMs = 15000): Promise<GpsCaptureResult> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new Error(
          'Este navegador ou dispositivo não suporta geolocalização GPS. Não é possível marcar ponto sem localização real.'
        )
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          !Number.isFinite(accuracy) ||
          accuracy < 0
        ) {
          reject(new Error('Coordenadas GPS inválidas recebidas do dispositivo. Tente novamente.'));
          return;
        }
        resolve({
          latitude: Number(latitude.toFixed(6)),
          longitude: Number(longitude.toFixed(6)),
          accuracyMeters: Math.round(accuracy * 10) / 10,
          capturedAtIso: new Date(position.timestamp || Date.now()).toISOString(),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              'Permissão GPS recusada. Autorize a localização precisa no navegador ou nas definições do dispositivo para marcar o ponto.'
            )
          );
          return;
        }
        if (err.code === err.POSITION_UNAVAILABLE) {
          reject(
            new Error(
              'Localização GPS indisponível neste momento. Verifique se o GPS está ativo e tente novamente.'
            )
          );
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(
            new Error(
              'Tempo esgotado ao aguardar sinal GPS de alta precisão. Aproxime-se de uma zona aberta e tente novamente.'
            )
          );
          return;
        }
        reject(new Error('Não foi possível obter a localização GPS do dispositivo.'));
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      }
    );
  });
}

export function evaluateGeofenceLocally(
  gps: GpsCaptureResult,
  workplaces: WorkplaceRecord[],
  assignedWorkplaceId?: string | null,
  maxAccuracyMeters = MAX_ALLOWED_GPS_ACCURACY_METERS
): LocalGeofenceEvaluation {
  const candidates = workplaces.filter((wp) => {
    if (!wp.active) return false;
    if (typeof wp.latitude !== 'number' || typeof wp.longitude !== 'number') return false;
    if (assignedWorkplaceId && wp.id !== assignedWorkplaceId) return false;
    return true;
  });

  if (!isGpsAccuracyAcceptable(gps.accuracyMeters, maxAccuracyMeters)) {
    let nearest: WorkplaceRecord | null = null;
    let minDistance = Number.POSITIVE_INFINITY;
    for (const wp of candidates) {
      const dist = calculateDistanceMeters(
        gps.latitude,
        gps.longitude,
        wp.latitude!,
        wp.longitude!
      );
      if (dist < minDistance) {
        minDistance = dist;
        nearest = wp;
      }
    }
    return {
      authorized: false,
      reason: 'LOW_ACCURACY',
      nearestWorkplace: nearest,
      distanceMeters: Number.isFinite(minDistance) ? Math.round(minDistance) : null,
    };
  }

  if (candidates.length === 0) {
    return {
      authorized: false,
      reason: 'NO_WORKPLACES',
      nearestWorkplace: null,
      distanceMeters: null,
    };
  }

  let nearest: WorkplaceRecord | null = null;
  let minDistance = Number.POSITIVE_INFINITY;

  for (const wp of candidates) {
    const dist = calculateDistanceMeters(
      gps.latitude,
      gps.longitude,
      wp.latitude!,
      wp.longitude!
    );
    if (dist < minDistance) {
      minDistance = dist;
      nearest = wp;
    }
  }

  if (nearest && minDistance <= nearest.radiusMeters) {
    return {
      authorized: true,
      reason: 'INSIDE',
      nearestWorkplace: nearest,
      distanceMeters: Math.round(minDistance),
    };
  }

  return {
    authorized: false,
    reason: 'OUTSIDE',
    nearestWorkplace: nearest,
    distanceMeters: Number.isFinite(minDistance) ? Math.round(minDistance) : null,
  };
}

export function getLisbonDateKey(input: Date | string = new Date()): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  return `${map.get('year') ?? '0000'}-${map.get('month') ?? '00'}-${map.get('day') ?? '00'}`;
}

export function getAllowedNextEntryTypes(lastTodayType: TimeEntryType | null): TimeEntryType[] {
  switch (lastTodayType) {
    case null:
    case 'SAIDA':
      return ['ENTRADA'];
    case 'ENTRADA':
      return ['PAUSA_INICIO', 'SAIDA'];
    case 'PAUSA_INICIO':
      return ['PAUSA_FIM'];
    case 'PAUSA_FIM':
      return ['SAIDA'];
  }
}

export function getSequenceGuidanceLabel(lastTodayType: TimeEntryType | null): string {
  switch (lastTodayType) {
    case null:
      return 'Sem marcações hoje. Registe a Entrada para iniciar a jornada.';
    case 'ENTRADA':
      return 'Jornada em curso. Próxima ação válida: Início do intervalo ou Saída.';
    case 'PAUSA_INICIO':
      return 'Em intervalo. Próxima ação válida: Fim do intervalo.';
    case 'PAUSA_FIM':
      return 'Intervalo concluído. Próxima ação válida: Saída para encerrar o turno.';
    case 'SAIDA':
      return 'Turno anterior concluído. Pode registar uma nova Entrada se iniciar outro turno.';
  }
}
