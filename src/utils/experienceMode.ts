import { UserRole } from '../types/domain';

export const MOBILE_VIEWPORT_BREAKPOINT_PX = 768;
export const HANDHELD_VIEWPORT_MAX_PX = 900;
export const WEB_OVERRIDE_STORAGE_KEY = 'lt7_force_web_experience_v1';

export function isHandheldPhoneUserAgent(userAgent?: string): boolean {
  if (!userAgent) return false;
  return /Android.*Mobile|iPhone|iPod|Windows Phone|BlackBerry|Opera Mini|IEMobile/i.test(
    userAgent
  );
}

export function isMobileExperienceDevice(widthPx?: number, userAgent?: string): boolean {
  const effectiveWidth =
    typeof widthPx === 'number' && Number.isFinite(widthPx)
      ? widthPx
      : typeof window !== 'undefined'
        ? window.innerWidth
        : 1280;
  const effectiveUa =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : undefined);

  if (effectiveWidth < MOBILE_VIEWPORT_BREAKPOINT_PX) {
    return true;
  }

  return isHandheldPhoneUserAgent(effectiveUa) && effectiveWidth < HANDHELD_VIEWPORT_MAX_PX;
}

export function hasWebExperienceOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage?.getItem(WEB_OVERRIDE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function enableWebExperienceOverride(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(WEB_OVERRIDE_STORAGE_KEY, '1');
  } catch {
    // Ignorar ambientes sem acesso a sessionStorage
  }
}

export function clearWebExperienceOverride(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.removeItem(WEB_OVERRIDE_STORAGE_KEY);
  } catch {
    // Ignorar ambientes sem acesso a sessionStorage
  }
}

export function shouldShowAdminMobileNotice(params: {
  role: UserRole | null | undefined;
  widthPx?: number;
  userAgent?: string;
  webOverride?: boolean;
}): boolean {
  if (params.role !== 'ADMINISTRADOR') {
    return false;
  }
  const overrideActive = params.webOverride ?? hasWebExperienceOverride();
  if (overrideActive) {
    return false;
  }
  return isMobileExperienceDevice(params.widthPx, params.userAgent);
}

export function buildCanonicalWebAdminUrl(origin?: string, pathname?: string): string {
  const resolvedOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://app.lt7ponto.pt');
  const safePath = pathname && pathname.startsWith('/admin') ? pathname : '/admin';
  return `${resolvedOrigin.replace(/\/$/, '')}${safePath}`;
}
