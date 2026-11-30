import { TimeEntryType, WorkplaceRecord } from '../types/domain';

export const MAX_ALLOWED_GPS_ACCURACY_METERS = 30;
export const DEFAULT_GPS_TIMEOUT_MS = 30000;
export const RECENT_GPS_REUSE_WINDOW_MS = 30000;
const GPS_PERMISSION_GRANTED_STORAGE_KEY = 'lt7_gps_permission_granted_v1';
const GPS_INITIAL_PROMPT_ATTEMPTED_KEY = 'lt7_gps_initial_prompt_attempted_v1';

export type GpsPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export type GpsUiState =
  | 'AWAITING_PERMISSION'
  | 'REQUESTING_PERMISSION'
  | 'CAPTURING_GPS'
  | 'LOCATION_OBTAINED'
  | 'LOW_ACCURACY'
  | 'PERMISSION_DENIED'
  | 'LOCATION_ERROR';

export type GpsErrorCode =
  | 'UNSUPPORTED'
  | 'INSECURE_CONTEXT'
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'INVALID_COORDS';

export type ClientPlatformKind = 'ANDROID_CHROME' | 'IOS_SAFARI' | 'DESKTOP_OR_OTHER';

export class GpsCaptureError extends Error {
  code: GpsErrorCode;
  isIframeContext: boolean;
  permissionState?: GpsPermissionState;

  constructor(
    code: GpsErrorCode,
    message: string,
    options?: {
      isIframeContext?: boolean;
      permissionState?: GpsPermissionState;
    }
  ) {
    super(message);
    this.name = 'GpsCaptureError';
    this.code = code;
    this.isIframeContext = Boolean(options?.isIframeContext);
    this.permissionState = options?.permissionState;
  }
}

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

export function isRecentGpsReadingReusable(
  gps: GpsCaptureResult | null | undefined,
  maxAgeMs = RECENT_GPS_REUSE_WINDOW_MS,
  maxAccuracyMeters = MAX_ALLOWED_GPS_ACCURACY_METERS
): boolean {
  if (!gps) return false;
  if (!isGpsAccuracyAcceptable(gps.accuracyMeters, maxAccuracyMeters)) return false;
  const capturedAtMs = new Date(gps.capturedAtIso).getTime();
  if (!Number.isFinite(capturedAtMs)) return false;
  const ageMs = Date.now() - capturedAtMs;
  return ageMs >= 0 && ageMs <= maxAgeMs;
}

export function hasStoredGpsPermissionGrant(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage?.getItem(GPS_PERMISSION_GRANTED_STORAGE_KEY) === 'granted';
  } catch {
    return false;
  }
}

export function hasAttemptedInitialGpsPrompt(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage?.getItem(GPS_INITIAL_PROMPT_ATTEMPTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markInitialGpsPromptAttempted(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(GPS_INITIAL_PROMPT_ATTEMPTED_KEY, '1');
  } catch {
    // Ignorar ambientes sem acesso a localStorage
  }
}

export function markGpsPermissionGranted(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(GPS_PERMISSION_GRANTED_STORAGE_KEY, 'granted');
    window.localStorage?.setItem(GPS_INITIAL_PROMPT_ATTEMPTED_KEY, '1');
  } catch {
    // Ignorar ambientes sem acesso a localStorage (modo privado estrito / testes)
  }
}

export function clearStoredGpsPermissionGrant(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(GPS_PERMISSION_GRANTED_STORAGE_KEY);
  } catch {
    // Ignorar ambientes sem acesso a localStorage
  }
}

export function resolveEffectiveGpsPermissionState(
  browserState: GpsPermissionState
): GpsPermissionState {
  if (browserState === 'granted') {
    markGpsPermissionGranted();
    return 'granted';
  }
  if (browserState === 'denied') {
    clearStoredGpsPermissionGrant();
    markInitialGpsPromptAttempted();
    return 'denied';
  }
  if (browserState === 'unsupported' && hasStoredGpsPermissionGrant()) {
    return 'granted';
  }
  return browserState;
}

export async function requestInitialGpsPermissionOnce(): Promise<GpsPermissionState> {
  if (!isGeolocationSupported()) {
    return 'unsupported';
  }
  if (!isSecureGeolocationContext()) {
    return 'denied';
  }

  const { state: browserState } = await queryGpsPermissionState();
  const effectiveState = resolveEffectiveGpsPermissionState(browserState);

  if (effectiveState === 'granted' || effectiveState === 'denied') {
    return effectiveState;
  }

  if (hasStoredGpsPermissionGrant() || hasAttemptedInitialGpsPrompt()) {
    return effectiveState;
  }

  markInitialGpsPromptAttempted();

  return new Promise<GpsPermissionState>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      () => {
        markGpsPermissionGranted();
        resolve('granted');
      },
      (err) => {
        if (err.code === 1) {
          clearStoredGpsPermissionGrant();
          resolve('denied');
          return;
        }
        resolve(effectiveState);
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 60000,
      }
    );
  });
}

export function isGeolocationSupported(): boolean {
  return (
    typeof navigator !== 'undefined' && 'geolocation' in navigator && Boolean(navigator.geolocation)
  );
}

export function isSecureGeolocationContext(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext) return true;
  const hostname = window.location?.hostname?.toLowerCase() ?? '';
  return (
    window.location?.protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1'
  );
}

export function isEmbeddedIframeContext(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function detectClientPlatform(): ClientPlatformKind {
  if (typeof navigator === 'undefined') return 'DESKTOP_OR_OTHER';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'IOS_SAFARI';
  }
  if (/Android/i.test(ua)) {
    return 'ANDROID_CHROME';
  }
  return 'DESKTOP_OR_OTHER';
}

export async function queryGpsPermissionState(): Promise<{
  state: GpsPermissionState;
  status: PermissionStatus | null;
}> {
  if (
    typeof navigator === 'undefined' ||
    !('permissions' in navigator) ||
    typeof navigator.permissions?.query !== 'function'
  ) {
    return { state: 'unsupported', status: null };
  }

  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    if (status.state === 'granted' || status.state === 'prompt' || status.state === 'denied') {
      if (status.state === 'granted') {
        markGpsPermissionGranted();
      } else if (status.state === 'denied') {
        clearStoredGpsPermissionGrant();
      }
      return { state: status.state, status };
    }
    return { state: 'unsupported', status };
  } catch {
    return { state: 'unsupported', status: null };
  }
}

export function formatGpsUiStateLabel(state: GpsUiState): string {
  switch (state) {
    case 'AWAITING_PERMISSION':
      return 'Aguardando permissão';
    case 'REQUESTING_PERMISSION':
      return 'Solicitando localização';
    case 'CAPTURING_GPS':
      return 'Capturando GPS';
    case 'LOCATION_OBTAINED':
      return 'Localização obtida';
    case 'LOW_ACCURACY':
      return 'Precisão insuficiente';
    case 'PERMISSION_DENIED':
      return 'Permissão recusada';
    case 'LOCATION_ERROR':
      return 'Erro de localização';
  }
}

export function buildGpsRecoveryInstructions(
  platform: ClientPlatformKind,
  isIframe: boolean
): {
  title: string;
  steps: string[];
  iframeNote: string | null;
} {
  const iframeNote = isIframe
    ? 'A aplicação está aberta dentro de uma janela incorporada (pré-visualização). Alguns navegadores bloqueiam o GPS em iframes: abra o endereço HTTPS oficial diretamente no navegador ou na PWA instalada.'
    : null;

  if (platform === 'IOS_SAFARI') {
    return {
      title: 'Como ativar a localização no iPhone / Safari',
      steps: [
        'Verifique em Definições → Privacidade e Segurança → Serviços de Localização se a localização global está ativa.',
        'Em Definições → Privacidade e Segurança → Serviços de Localização → Sites do Safari (ou na app instalada), selecione "Durante a utilização da aplicação" e ative "Localização Precisa".',
        'No Safari, toque no ícone "AA" ou cadeado junto à barra de endereço → Definições do Website → Localização → Permitir.',
        'Regresse a este ecrã e toque em "Tentar novamente".',
      ],
      iframeNote,
    };
  }

  if (platform === 'ANDROID_CHROME') {
    return {
      title: 'Como ativar a localização no Android / Chrome',
      steps: [
        'Confirme na barra rápida do telemóvel ou em Definições → Localização que o GPS do dispositivo está ligado (com Precisão de Localização Google ativada).',
        'No Chrome, toque no ícone de cadeado/definições junto ao endereço HTTPS → Permissões → Localização → Permitir (e ative "Usar localização precisa").',
        'Se estiver na PWA instalada, mantenha o dedo no ícone da app → Informações da app → Permissões → Localização → Permitir durante a utilização.',
        'Regresse ao LT7 Ponto Digital e toque em "Tentar novamente".',
      ],
      iframeNote,
    };
  }

  return {
    title: 'Como autorizar a localização no navegador',
    steps: [
      'Clique no ícone de cadeado ou definições à esquerda do endereço HTTPS na barra do navegador.',
      'Localize a permissão "Localização" e altere para "Permitir" (ativando localização precisa se disponível).',
      'Confirme também que os serviços de localização do sistema operativo (Windows / macOS) estão ativos.',
      'Clique em "Tentar novamente" abaixo sem precisar de recarregar os seus dados.',
    ],
    iframeNote,
  };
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

export interface CaptureGpsOptions {
  timeoutMs?: number;
  onStateChange?: (state: GpsUiState) => void;
  onPermissionChecked?: (state: GpsPermissionState) => void;
}

function validatePositionCoords(position: GeolocationPosition): GpsCaptureResult | null {
  const { latitude, longitude, accuracy } = position.coords;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(accuracy) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    accuracy < 0
  ) {
    return null;
  }
  return {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    accuracyMeters: Math.round(accuracy * 10) / 10,
    capturedAtIso: new Date(position.timestamp || Date.now()).toISOString(),
  };
}

export function mapGeolocationPositionError(
  err: Pick<GeolocationPositionError, 'code' | 'message'>,
  context: { isIframe: boolean; permissionState: GpsPermissionState }
): GpsCaptureError {
  // Códigos padrão W3C: 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT
  if (err.code === 1) {
    const iframeHint = context.isIframe
      ? ' O navegador ou janela incorporada bloqueou o acesso à localização.'
      : '';
    return new GpsCaptureError(
      'PERMISSION_DENIED',
      `Permissão de localização recusada ou bloqueada pelo navegador.${iframeHint} Autorize a localização precisa nas definições e tente novamente.`,
      {
        isIframeContext: context.isIframe,
        permissionState: 'denied',
      }
    );
  }

  if (err.code === 2) {
    return new GpsCaptureError(
      'POSITION_UNAVAILABLE',
      'Não foi possível determinar a sua posição GPS. Verifique se a localização do dispositivo está ativada e tente novamente.',
      {
        isIframeContext: context.isIframe,
        permissionState: context.permissionState,
      }
    );
  }

  if (err.code === 3) {
    return new GpsCaptureError(
      'TIMEOUT',
      'Tempo esgotado (30 s) ao aguardar leitura GPS de alta precisão. Aproxime-se de uma janela ou zona aberta e tente novamente.',
      {
        isIframeContext: context.isIframe,
        permissionState: context.permissionState,
      }
    );
  }

  return new GpsCaptureError(
    'POSITION_UNAVAILABLE',
    'Não foi possível obter a localização GPS do dispositivo.',
    {
      isIframeContext: context.isIframe,
      permissionState: context.permissionState,
    }
  );
}

interface InFlightGpsCaptureEntry {
  promise: Promise<GpsCaptureResult>;
  subscribers: Set<CaptureGpsOptions>;
  lastPermissionState: GpsPermissionState | null;
  lastUiState: GpsUiState | null;
}

let inFlightGpsCapture: InFlightGpsCaptureEntry | null = null;

export async function captureCurrentGpsPosition(
  optionsOrTimeout: number | CaptureGpsOptions = DEFAULT_GPS_TIMEOUT_MS
): Promise<GpsCaptureResult> {
  const options: CaptureGpsOptions =
    typeof optionsOrTimeout === 'number' ? { timeoutMs: optionsOrTimeout } : optionsOrTimeout;
  const timeoutMs = options.timeoutMs ?? DEFAULT_GPS_TIMEOUT_MS;
  const isIframe = isEmbeddedIframeContext();

  if (!isGeolocationSupported()) {
    options.onStateChange?.('LOCATION_ERROR');
    throw new GpsCaptureError(
      'UNSUPPORTED',
      'Este navegador ou dispositivo não suporta a API de geolocalização GPS. Não é possível marcar ponto sem localização real.',
      { isIframeContext: isIframe, permissionState: 'unsupported' }
    );
  }

  if (!isSecureGeolocationContext()) {
    options.onStateChange?.('LOCATION_ERROR');
    throw new GpsCaptureError(
      'INSECURE_CONTEXT',
      'A captura de localização GPS exige uma ligação segura HTTPS. Aceda através do endereço HTTPS oficial da plataforma.',
      { isIframeContext: isIframe, permissionState: 'denied' }
    );
  }

  // Coalescer pedidos concorrentes para nunca disparar dois pedidos simultâneos de permissão ao navegador
  if (inFlightGpsCapture) {
    inFlightGpsCapture.subscribers.add(options);
    if (inFlightGpsCapture.lastPermissionState) {
      options.onPermissionChecked?.(inFlightGpsCapture.lastPermissionState);
    }
    if (inFlightGpsCapture.lastUiState) {
      options.onStateChange?.(inFlightGpsCapture.lastUiState);
    }
    return inFlightGpsCapture.promise;
  }

  const entry: InFlightGpsCaptureEntry = {
    promise: Promise.resolve({} as GpsCaptureResult),
    subscribers: new Set([options]),
    lastPermissionState: null,
    lastUiState: null,
  };

  const notifyPermission = (state: GpsPermissionState) => {
    entry.lastPermissionState = state;
    for (const sub of entry.subscribers) {
      sub.onPermissionChecked?.(state);
    }
  };

  const notifyUiState = (state: GpsUiState) => {
    entry.lastUiState = state;
    for (const sub of entry.subscribers) {
      sub.onStateChange?.(state);
    }
  };

  entry.promise = (async () => {
    const { state: browserPermState } = await queryGpsPermissionState();
    const permState = resolveEffectiveGpsPermissionState(browserPermState);
    notifyPermission(permState);

    // Só passa diretamente a CAPTURING_GPS se já existir permissão concedida; caso contrário pede uma única vez
    if (permState === 'granted') {
      notifyUiState('CAPTURING_GPS');
    } else {
      notifyUiState('REQUESTING_PERMISSION');
    }

    return new Promise<GpsCaptureResult>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          inFlightGpsCapture = null;
          const result = validatePositionCoords(position);
          if (!result) {
            notifyUiState('LOCATION_ERROR');
            reject(
              new GpsCaptureError(
                'INVALID_COORDS',
                'Coordenadas GPS inválidas recebidas do dispositivo. Tente novamente.',
                { isIframeContext: isIframe, permissionState: permState }
              )
            );
            return;
          }
          markGpsPermissionGranted();
          notifyPermission('granted');
          resolve(result);
        },
        (err) => {
          inFlightGpsCapture = null;
          if (err.code === 1) {
            clearStoredGpsPermissionGrant();
          }
          const mapped = mapGeolocationPositionError(err, {
            isIframe,
            permissionState: permState,
          });
          if (mapped.code === 'PERMISSION_DENIED') {
            notifyPermission('denied');
          }
          notifyUiState(
            mapped.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'LOCATION_ERROR'
          );
          reject(mapped);
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 0,
        }
      );
    });
  })();

  inFlightGpsCapture = entry;
  try {
    return await entry.promise;
  } finally {
    if (inFlightGpsCapture === entry) {
      inFlightGpsCapture = null;
    }
  }
}

export async function captureRefinedGpsPosition(params: {
  targetAccuracyMeters?: number;
  timeoutMs?: number;
  onStateChange?: (state: GpsUiState) => void;
  onIntermediateReading?: (reading: GpsCaptureResult) => void;
}): Promise<GpsCaptureResult> {
  const targetAccuracyMeters = params.targetAccuracyMeters ?? MAX_ALLOWED_GPS_ACCURACY_METERS;
  const timeoutMs = params.timeoutMs ?? DEFAULT_GPS_TIMEOUT_MS;
  const isIframe = isEmbeddedIframeContext();

  if (!isGeolocationSupported()) {
    params.onStateChange?.('LOCATION_ERROR');
    throw new GpsCaptureError(
      'UNSUPPORTED',
      'Este navegador ou dispositivo não suporta a API de geolocalização GPS.',
      { isIframeContext: isIframe, permissionState: 'unsupported' }
    );
  }

  if (!isSecureGeolocationContext()) {
    params.onStateChange?.('LOCATION_ERROR');
    throw new GpsCaptureError('INSECURE_CONTEXT', 'A captura GPS exige contexto seguro HTTPS.', {
      isIframeContext: isIframe,
      permissionState: 'denied',
    });
  }

  const { state: browserPermState } = await queryGpsPermissionState();
  const permState = resolveEffectiveGpsPermissionState(browserPermState);
  params.onStateChange?.(permState === 'granted' ? 'CAPTURING_GPS' : 'REQUESTING_PERMISSION');

  return new Promise((resolve, reject) => {
    let settled = false;
    let bestReading: GpsCaptureResult | null = null;
    let watchId: number | null = null;

    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      window.clearTimeout(timer);
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      if (bestReading) {
        markGpsPermissionGranted();
        resolve(bestReading);
        return;
      }
      params.onStateChange?.('LOCATION_ERROR');
      reject(
        new GpsCaptureError(
          'TIMEOUT',
          'Tempo esgotado (30 s) ao aguardar uma leitura GPS com melhor precisão.',
          { isIframeContext: isIframe, permissionState: permState }
        )
      );
    }, timeoutMs);

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (settled) return;
        const parsed = validatePositionCoords(position);
        if (!parsed) return;

        markGpsPermissionGranted();
        params.onStateChange?.('CAPTURING_GPS');
        if (!bestReading || parsed.accuracyMeters < bestReading.accuracyMeters) {
          bestReading = parsed;
        }
        params.onIntermediateReading?.(bestReading);

        if (isGpsAccuracyAcceptable(parsed.accuracyMeters, targetAccuracyMeters)) {
          settled = true;
          cleanup();
          resolve(parsed);
        }
      },
      (err) => {
        if (settled) return;
        if (err.code === 1) {
          settled = true;
          cleanup();
          clearStoredGpsPermissionGrant();
          params.onStateChange?.('PERMISSION_DENIED');
          reject(
            mapGeolocationPositionError(err, {
              isIframe,
              permissionState: permState,
            })
          );
          return;
        }
        if (bestReading) {
          settled = true;
          cleanup();
          markGpsPermissionGranted();
          resolve(bestReading);
          return;
        }
        settled = true;
        cleanup();
        params.onStateChange?.('LOCATION_ERROR');
        reject(
          mapGeolocationPositionError(err, {
            isIframe,
            permissionState: permState,
          })
        );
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
  assignedWorkplaceIds?: string | string[] | null,
  maxAccuracyMeters = MAX_ALLOWED_GPS_ACCURACY_METERS,
  selectedWorkplaceId?: string | null
): LocalGeofenceEvaluation {
  const assignedList = Array.isArray(assignedWorkplaceIds)
    ? assignedWorkplaceIds.filter(Boolean)
    : assignedWorkplaceIds
      ? [assignedWorkplaceIds]
      : [];

  const candidates = workplaces.filter((wp) => {
    if (!wp.active) return false;
    if (typeof wp.latitude !== 'number' || typeof wp.longitude !== 'number') return false;
    if (selectedWorkplaceId && wp.id !== selectedWorkplaceId) return false;
    if (assignedList.length > 0 && !assignedList.includes(wp.id)) return false;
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
    const dist = calculateDistanceMeters(gps.latitude, gps.longitude, wp.latitude!, wp.longitude!);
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
      return ['PAUSA_INICIO', 'TRANSFERENCIA_OBRA', 'SAIDA'];
    case 'PAUSA_INICIO':
      return ['PAUSA_FIM'];
    case 'PAUSA_FIM':
      return ['PAUSA_INICIO', 'TRANSFERENCIA_OBRA', 'SAIDA'];
    case 'TRANSFERENCIA_OBRA':
      return ['PAUSA_INICIO', 'TRANSFERENCIA_OBRA', 'SAIDA'];
  }
}

export function getSequenceGuidanceLabel(lastTodayType: TimeEntryType | null): string {
  switch (lastTodayType) {
    case null:
      return 'Sem marcações hoje. Registe a Entrada para iniciar a jornada.';
    case 'ENTRADA':
      return 'Jornada em curso. Pode iniciar intervalo, transferir de obra ou registar Saída.';
    case 'PAUSA_INICIO':
      return 'Em intervalo. Próxima ação válida: Fim do intervalo.';
    case 'PAUSA_FIM':
      return 'Intervalo concluído. Pode iniciar novo intervalo, transferir de obra ou registar Saída.';
    case 'TRANSFERENCIA_OBRA':
      return 'Transferência registada. Continua em jornada ativa na nova obra.';
    case 'SAIDA':
      return 'Turno anterior concluído. Pode registar uma nova Entrada se iniciar outro turno.';
  }
}
