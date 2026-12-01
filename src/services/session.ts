const DEVICE_SESSION_STORAGE_PREFIX = 'lt7_active_session_';

function storageKeyForUid(uid: string): string {
  return `${DEVICE_SESSION_STORAGE_PREFIX}${uid}`;
}

export function generateDeviceSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const randomBytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getStoredDeviceSessionId(uid: string | null | undefined): string | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(storageKeyForUid(uid));
    return val && val.trim().length >= 8 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredDeviceSessionId(uid: string, sessionId: string): void {
  if (!uid || !sessionId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKeyForUid(uid), sessionId);
  } catch {
    // Ignorar falha em modo privado restrito
  }
}

export function clearStoredDeviceSessionId(uid: string | null | undefined): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKeyForUid(uid));
  } catch {
    // Ignorar falha em modo privado restrito
  }
}

export function getCurrentDeviceSessionLabel(): string {
  if (typeof navigator === 'undefined') {
    return 'Dispositivo Web';
  }
  const ua = navigator.userAgent || '';
  const platform = /iPhone/i.test(ua)
    ? 'iPhone'
    : /iPad/i.test(ua)
      ? 'iPad'
      : /Android/i.test(ua)
        ? 'Android'
        : /Mac OS X/i.test(ua)
          ? 'Mac'
          : /Windows/i.test(ua)
            ? 'Windows'
            : 'Web';

  const browser = /EdgA|Edg/i.test(ua)
    ? 'Edge'
    : /CriOS|Chrome/i.test(ua)
      ? 'Chrome'
      : /FxiOS|Firefox/i.test(ua)
        ? 'Firefox'
        : /Safari/i.test(ua)
          ? 'Safari'
          : 'Browser';

  return `${platform} · ${browser}`.slice(0, 80);
}
