import { SupportedLanguage } from '../i18n/translations';
import { TimeEntryType, WorkplaceRecord } from '../types/domain';

export const MAX_ALLOWED_GPS_ACCURACY_METERS = 30;
export const DEFAULT_GPS_TIMEOUT_MS = 15000;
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
    return 'denied';
  }
  if (browserState === 'unsupported' && hasStoredGpsPermissionGrant()) {
    return 'granted';
  }
  return browserState;
}

export async function getInitialGpsOnboardingState(): Promise<{
  shouldShow: boolean;
  effectiveState: GpsPermissionState;
}> {
  if (!isGeolocationSupported()) {
    return { shouldShow: false, effectiveState: 'unsupported' };
  }
  if (!isSecureGeolocationContext()) {
    return { shouldShow: false, effectiveState: 'denied' };
  }

  const { state: browserState } = await queryGpsPermissionState();
  const effectiveState = resolveEffectiveGpsPermissionState(browserState);

  if (effectiveState === 'granted' || hasStoredGpsPermissionGrant()) {
    return { shouldShow: false, effectiveState: 'granted' };
  }

  if (hasAttemptedInitialGpsPrompt()) {
    return { shouldShow: false, effectiveState };
  }

  return { shouldShow: true, effectiveState };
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
    if (effectiveState === 'denied') {
      markInitialGpsPromptAttempted();
    }
    return effectiveState;
  }

  if (hasStoredGpsPermissionGrant() || hasAttemptedInitialGpsPrompt()) {
    return effectiveState;
  }

  markInitialGpsPromptAttempted();

  return new Promise<GpsPermissionState>((resolve) => {
    // Solicitação única para desbloquear permissão do navegador/SO; coordenadas são descartadas de imediato.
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
        timeout: DEFAULT_GPS_TIMEOUT_MS,
        maximumAge: 0,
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

export function formatGpsUiStateLabel(
  state: GpsUiState,
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  switch (state) {
    case 'AWAITING_PERMISSION':
      return en ? 'Awaiting permission' : 'Aguardando permissão';
    case 'REQUESTING_PERMISSION':
      return en ? 'Requesting location' : 'Solicitando localização';
    case 'CAPTURING_GPS':
      return en ? 'Capturing GPS' : 'Capturando GPS';
    case 'LOCATION_OBTAINED':
      return en ? 'Location obtained' : 'Localização obtida';
    case 'LOW_ACCURACY':
      return en ? 'Low accuracy' : 'Precisão insuficiente';
    case 'PERMISSION_DENIED':
      return en ? 'Permission denied' : 'Permissão recusada';
    case 'LOCATION_ERROR':
      return en ? 'Location unavailable' : 'Erro de localização';
  }
}

export function buildGpsRecoveryInstructions(
  platform: ClientPlatformKind,
  isIframe: boolean,
  language: SupportedLanguage = 'pt'
): {
  title: string;
  steps: string[];
  iframeNote: string | null;
} {
  const en = language === 'en';
  const iframeNote = isIframe
    ? en
      ? 'The app is open inside an embedded frame (preview). Some browsers block GPS inside iframes: open the official HTTPS address directly in your browser or installed PWA.'
      : 'A aplicação está aberta dentro de uma janela incorporada (pré-visualização). Alguns navegadores bloqueiam o GPS em iframes: abra o endereço HTTPS oficial diretamente no navegador ou na PWA instalada.'
    : null;

  if (platform === 'IOS_SAFARI') {
    return {
      title: en
        ? 'How to enable location on iPhone / Safari'
        : 'Como ativar a localização no iPhone / Safari',
      steps: en
        ? [
            'Check Settings → Privacy & Security → Location Services to ensure global Location Services are enabled.',
            'Under Settings → Privacy & Security → Location Services → Safari Websites (or the installed app), choose "While Using the App" and enable "Precise Location".',
            'In Safari, tap the "AA" or lock icon next to the address bar → Website Settings → Location → Allow.',
            'Return to this screen and try again.',
          ]
        : [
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
      title: en
        ? 'How to enable location on Android / Chrome'
        : 'Como ativar a localização no Android / Chrome',
      steps: en
        ? [
            'Confirm in quick settings or Settings → Location that device GPS is enabled (with Google Location Accuracy turned on).',
            'In Chrome, tap the lock/settings icon next to the HTTPS address → Permissions → Location → Allow (and enable "Use precise location").',
            'If using the installed PWA, press and hold the app icon → App info → Permissions → Location → Allow only while using the app.',
            'Return to LT7 Digital Timeclock and try again.',
          ]
        : [
            'Confirme na barra rápida do telemóvel ou em Definições → Localização que o GPS do dispositivo está ligado (com Precisão de Localização Google ativada).',
            'No Chrome, toque no ícone de cadeado/definições junto ao endereço HTTPS → Permissões → Localização → Permitir (e ative "Usar localização precisa").',
            'Se estiver na PWA instalada, mantenha o dedo no ícone da app → Informações da app → Permissões → Localização → Permitir durante a utilização.',
            'Regresse ao LT7 Ponto Digital e toque em "Tentar novamente".',
          ],
      iframeNote,
    };
  }

  return {
    title: en
      ? 'How to allow location in your browser'
      : 'Como autorizar a localização no navegador',
    steps: en
      ? [
          'Click the lock or settings icon to the left of the HTTPS address in your browser bar.',
          'Find the "Location" permission and switch it to "Allow" (enabling precise location if available).',
          'Also confirm that your operating system location services (Windows / macOS) are turned on.',
          'Try again without needing to reload your data.',
        ]
      : [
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

function normalizePositionTimestampMs(rawTimestamp: number | null | undefined): number {
  const fallbackNow = Date.now();
  if (typeof rawTimestamp !== 'number' || !Number.isFinite(rawTimestamp) || rawTimestamp <= 0) {
    return fallbackNow;
  }
  // Alguns dispositivos Android/WebView retornam microssegundos (> 1e14) ou segundos (< 1e11)
  if (rawTimestamp >= 1e11 && rawTimestamp <= 1e14) {
    return rawTimestamp;
  }
  if (rawTimestamp > 1e14 && rawTimestamp < 1e17) {
    const asMs = Math.round(rawTimestamp / 1000);
    if (asMs >= 1e11 && asMs <= 1e14) {
      return asMs;
    }
  }
  if (rawTimestamp >= 1e8 && rawTimestamp < 1e11) {
    const asMs = rawTimestamp * 1000;
    if (asMs >= 1e11 && asMs <= 1e14) {
      return asMs;
    }
  }
  return fallbackNow;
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
  const safeTimestampMs = normalizePositionTimestampMs(position.timestamp);
  return {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    accuracyMeters: Math.round(accuracy * 10) / 10,
    capturedAtIso: new Date(safeTimestampMs).toISOString(),
  };
}

export function mapGeolocationPositionError(
  err: Pick<GeolocationPositionError, 'code' | 'message'>,
  context: { isIframe: boolean; permissionState: GpsPermissionState; language?: SupportedLanguage }
): GpsCaptureError {
  const en = context.language === 'en';
  // Códigos padrão W3C: 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT
  if (err.code === 1) {
    const iframeHint = context.isIframe
      ? en
        ? ' The browser or embedded window blocked location access.'
        : ' O navegador ou janela incorporada bloqueou o acesso à localização.'
      : '';
    return new GpsCaptureError(
      'PERMISSION_DENIED',
      en
        ? `Location permission was denied or blocked by the browser.${iframeHint} Allow precise location in settings and try again.`
        : `Permissão de localização recusada ou bloqueada pelo navegador.${iframeHint} Autorize a localização precisa nas definições e tente novamente.`,
      {
        isIframeContext: context.isIframe,
        permissionState: 'denied',
      }
    );
  }

  if (err.code === 2) {
    return new GpsCaptureError(
      'POSITION_UNAVAILABLE',
      en
        ? 'Unable to determine your GPS position. Check that device location is enabled and try again.'
        : 'Não foi possível determinar a sua posição GPS. Verifique se a localização do dispositivo está ativada e tente novamente.',
      {
        isIframeContext: context.isIframe,
        permissionState: context.permissionState,
      }
    );
  }

  if (err.code === 3) {
    return new GpsCaptureError(
      'TIMEOUT',
      en
        ? 'Timed out (15 s) while waiting for a high-accuracy GPS reading. Move near a window or open area and try again.'
        : 'Tempo esgotado (15 s) ao aguardar leitura GPS de alta precisão. Aproxime-se de uma janela ou zona aberta e tente novamente.',
      {
        isIframeContext: context.isIframe,
        permissionState: context.permissionState,
      }
    );
  }

  return new GpsCaptureError(
    'POSITION_UNAVAILABLE',
    en
      ? 'Could not retrieve the device GPS location.'
      : 'Não foi possível obter a localização GPS do dispositivo.',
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

export interface SilentGpsCaptureOutcome {
  gps: GpsCaptureResult | null;
  permissionState: GpsPermissionState;
  errorCode: GpsErrorCode | null;
}

/**
 * Captura pontual e não bloqueante para batidas de ponto:
 * - Se permissão já estiver 'granted', captura silenciosamente sem diálogos adicionais.
 * - Se estiver 'prompt', solicita uma única vez no momento da batida.
 * - Se estiver 'denied', 'unsupported' ou insegura (ou se falhar/timeout), devolve gps: null sem bloquear o ponto.
 * Nunca utiliza monitorização contínua em segundo plano.
 */
export async function tryCaptureGpsSilently(options?: {
  timeoutMs?: number;
}): Promise<SilentGpsCaptureOutcome> {
  if (!isGeolocationSupported()) {
    return { gps: null, permissionState: 'unsupported', errorCode: 'UNSUPPORTED' };
  }
  if (!isSecureGeolocationContext()) {
    return { gps: null, permissionState: 'denied', errorCode: 'INSECURE_CONTEXT' };
  }

  const { state: browserState } = await queryGpsPermissionState();
  const effectiveState = resolveEffectiveGpsPermissionState(browserState);

  if (effectiveState === 'denied') {
    return { gps: null, permissionState: 'denied', errorCode: 'PERMISSION_DENIED' };
  }

  try {
    const gps = await captureCurrentGpsPosition({
      timeoutMs: options?.timeoutMs ?? DEFAULT_GPS_TIMEOUT_MS,
    });
    return { gps, permissionState: 'granted', errorCode: null };
  } catch (err) {
    if (err instanceof GpsCaptureError) {
      return {
        gps: null,
        permissionState:
          err.permissionState ?? (err.code === 'PERMISSION_DENIED' ? 'denied' : effectiveState),
        errorCode: err.code,
      };
    }
    return { gps: null, permissionState: effectiveState, errorCode: 'POSITION_UNAVAILABLE' };
  }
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

export function getSequenceGuidanceLabel(
  lastTodayType: TimeEntryType | null,
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  switch (lastTodayType) {
    case null:
      return en
        ? 'No entries today. Tap Clock In to start your shift.'
        : 'Sem marcações hoje. Registe a Entrada para iniciar a jornada.';
    case 'ENTRADA':
      return en
        ? 'Shift in progress. You can record a Break or Clock Out.'
        : 'Jornada em curso. Pode iniciar intervalo ou registar Saída.';
    case 'PAUSA_INICIO':
      return en
        ? 'On break. Next valid action: Break Return.'
        : 'Em intervalo. Próxima ação válida: Retorno.';
    case 'PAUSA_FIM':
      return en
        ? 'Break completed. You can start another break or Clock Out.'
        : 'Intervalo concluído. Pode iniciar novo intervalo ou registar Saída.';
    case 'TRANSFERENCIA_OBRA':
      return en
        ? 'Transfer recorded. Active shift continues at the new site.'
        : 'Transferência registada. Continua em jornada ativa na nova obra.';
    case 'SAIDA':
      return en
        ? 'Previous shift completed. You can tap Clock In to start another shift.'
        : 'Turno anterior concluído. Pode registar uma nova Entrada se iniciar outro turno.';
  }
}
