export const SESSION_HEADER_NAME = 'x-lt7-session-id';
export const SESSION_LOGGED_OUT_MARKER = 'LOGGED_OUT';
export const SESSION_REPLACED_CODE = 'SESSION_REPLACED';
export const SESSION_REQUIRED_CODE = 'SESSION_REQUIRED';

export const SESSION_REPLACED_MESSAGE_PT =
  'A sua sessão foi encerrada porque a conta foi acedida noutro dispositivo ou navegador.';
export const SESSION_REPLACED_MESSAGE_EN =
  'Your session was closed because the account was accessed on another device or browser.';

export const SESSION_REQUIRED_MESSAGE_PT =
  'A sua sessão ativa não foi validada no servidor. Inicie sessão novamente.';

export interface StoredUserSessionState {
  uid: string;
  activeSessionId: string;
  version: number;
  deviceLabel?: string | null;
  issuedAtIso?: string | null;
}

export interface SingleSessionEvaluation {
  allowed: boolean;
  code?: typeof SESSION_REPLACED_CODE | typeof SESSION_REQUIRED_CODE;
  message?: string;
}

export function normalizeSessionHeaderValue(value: string | string[] | undefined | null): string {
  if (Array.isArray(value)) {
    return (value[0] ?? '').trim();
  }
  return typeof value === 'string' ? value.trim() : '';
}

export function isValidSessionTokenFormat(sessionId: string): boolean {
  return /^[a-zA-Z0-9_-]{8,128}$/.test(sessionId);
}

export function evaluateSingleSessionAccess(params: {
  sessionHeaderId: string | string[] | null | undefined;
  storedSession: StoredUserSessionState | null;
  allowMissingRecord?: boolean;
}): SingleSessionEvaluation {
  const headerId = normalizeSessionHeaderValue(params.sessionHeaderId);
  const { storedSession, allowMissingRecord = false } = params;

  if (!storedSession) {
    if (allowMissingRecord) {
      return { allowed: true };
    }
    if (!headerId || !isValidSessionTokenFormat(headerId)) {
      return {
        allowed: false,
        code: SESSION_REQUIRED_CODE,
        message: SESSION_REQUIRED_MESSAGE_PT,
      };
    }
    return {
      allowed: false,
      code: SESSION_REPLACED_CODE,
      message: SESSION_REPLACED_MESSAGE_PT,
    };
  }

  if (
    !storedSession.activeSessionId ||
    storedSession.activeSessionId === SESSION_LOGGED_OUT_MARKER
  ) {
    return {
      allowed: false,
      code: SESSION_REPLACED_CODE,
      message: SESSION_REPLACED_MESSAGE_PT,
    };
  }

  if (!headerId || headerId !== storedSession.activeSessionId) {
    return {
      allowed: false,
      code: SESSION_REPLACED_CODE,
      message: SESSION_REPLACED_MESSAGE_PT,
    };
  }

  return { allowed: true };
}
