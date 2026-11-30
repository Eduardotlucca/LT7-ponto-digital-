export function parseValidHttpOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*') return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'undefined' || lower === 'null') return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function derivePairedAiStudioOrigin(origin: string): string | null {
  const match = /^https:\/\/ais-(dev|pre)-([a-z0-9.-]+)$/i.exec(origin.trim());
  if (!match) return null;
  const siblingPrefix = match[1].toLowerCase() === 'dev' ? 'pre' : 'dev';
  return `https://ais-${siblingPrefix}-${match[2]}`;
}

export interface CorsEnvInput {
  APP_URL?: string;
  VITE_API_BASE_URL?: string;
  CORS_ALLOWED_ORIGINS?: string;
  PORT?: string;
}

export function buildAllowedCorsOrigins(env: CorsEnvInput): string[] {
  const candidates: string[] = ['http://localhost:3000', 'http://127.0.0.1:3000'];

  const numericPort = Number(env.PORT);
  if (Number.isInteger(numericPort) && numericPort > 0 && numericPort <= 65535) {
    candidates.push(`http://localhost:${numericPort}`, `http://127.0.0.1:${numericPort}`);
  }

  const appOrigin = parseValidHttpOrigin(env.APP_URL);
  if (appOrigin) {
    candidates.push(appOrigin);
    const sibling = derivePairedAiStudioOrigin(appOrigin);
    if (sibling) {
      candidates.push(sibling);
    }
  }

  const apiBaseOrigin = parseValidHttpOrigin(env.VITE_API_BASE_URL);
  if (apiBaseOrigin) {
    candidates.push(apiBaseOrigin);
    const sibling = derivePairedAiStudioOrigin(apiBaseOrigin);
    if (sibling) {
      candidates.push(sibling);
    }
  }

  for (const item of (env.CORS_ALLOWED_ORIGINS ?? '').split(',')) {
    const valid = parseValidHttpOrigin(item);
    if (valid) {
      candidates.push(valid);
    }
  }

  return Array.from(new Set(candidates.map((origin) => origin.replace(/\/+$/, ''))));
}

export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[],
  requestHostHeader?: string
): boolean {
  const normalizedOrigin = parseValidHttpOrigin(origin);
  if (!normalizedOrigin) {
    return false;
  }

  if (allowedOrigins.includes(normalizedOrigin)) {
    return true;
  }

  const normalizedRequestHost = (requestHostHeader ?? '').split(',')[0].trim().toLowerCase();

  if (!normalizedRequestHost) {
    return false;
  }

  try {
    const originHost = new URL(normalizedOrigin).host.toLowerCase();
    return originHost === normalizedRequestHost;
  } catch {
    return false;
  }
}
