import { UserRole } from '../types/domain';

export const MOBILE_VIEWPORT_BREAKPOINT_PX = 768;
export const HANDHELD_VIEWPORT_MAX_PX = 900;
export const WEB_OVERRIDE_STORAGE_KEY = 'lt7_force_web_experience_v1';
export const DEVICE_PLATFORM_HEADER_NAME = 'x-lt7-device-type';

export function isHandheldPhoneUserAgent(userAgent?: string): boolean {
  if (!userAgent) return false;
  return /Android.*Mobile|iPhone|iPod|Windows Phone|BlackBerry|Opera Mini|IEMobile/i.test(
    userAgent
  );
}

export function isMobileOrTabletUserAgent(userAgent?: string, maxTouchPoints = 0): boolean {
  if (!userAgent) return false;
  if (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Windows Phone|Mobile|Tablet|Silk|Kindle/i.test(
      userAgent
    )
  ) {
    return true;
  }
  // iPadOS Safari desktop-mode identifies as Macintosh with touch points > 1
  return maxTouchPoints > 1 && /Macintosh|Mac OS X/i.test(userAgent);
}

export function isDesktopPcUserAgent(userAgent?: string, maxTouchPoints = 0): boolean {
  if (!userAgent) return false;
  if (isMobileOrTabletUserAgent(userAgent, maxTouchPoints)) {
    return false;
  }
  return /Windows NT|Win32|Win64|WOW64|Macintosh|Mac OS X|X11|Linux x86_64|Linux i686|CrOS/i.test(
    userAgent
  );
}

export function isEmployeeMobileDeviceAllowed(params: {
  role: UserRole | null | undefined;
  isImpersonating?: boolean;
  widthPx?: number;
  userAgent?: string;
  maxTouchPoints?: number;
}): boolean {
  if (params.role !== 'FUNCIONARIO' || params.isImpersonating) {
    return true;
  }

  const effectiveUa =
    params.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : undefined);
  const effectiveTouchPoints =
    typeof params.maxTouchPoints === 'number'
      ? params.maxTouchPoints
      : typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
        ? navigator.maxTouchPoints
        : 0;
  const effectiveWidth =
    typeof params.widthPx === 'number' && Number.isFinite(params.widthPx)
      ? params.widthPx
      : typeof window !== 'undefined'
        ? window.innerWidth
        : 1280;

  if (effectiveUa) {
    if (isDesktopPcUserAgent(effectiveUa, effectiveTouchPoints)) {
      return false;
    }
    if (isMobileOrTabletUserAgent(effectiveUa, effectiveTouchPoints)) {
      return true;
    }
  }

  return effectiveWidth < 1024;
}

export function resolveClientDeviceType(): 'mobile' | 'desktop' {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : undefined;
  const touchPoints =
    typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
      ? navigator.maxTouchPoints
      : 0;
  if (isDesktopPcUserAgent(ua, touchPoints)) {
    return 'desktop';
  }
  if (isMobileOrTabletUserAgent(ua, touchPoints)) {
    return 'mobile';
  }
  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  return width < 1024 ? 'mobile' : 'desktop';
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
