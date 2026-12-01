export const SESSION_HEADER_NAME = 'x-lt7-session-id';
export const SESSION_LOGGED_OUT_MARKER = 'LOGGED_OUT';
export const SESSION_REPLACED_CODE = 'SESSION_REPLACED';
export const SESSION_REQUIRED_CODE = 'SESSION_REQUIRED';

export const SESSION_VALIDATION_UNAVAILABLE_CODE = 'SESSION_VALIDATION_UNAVAILABLE';

export const SESSION_REPLACED_MESSAGE_PT =
  'A sua sessão foi encerrada porque a conta foi acedida noutro dispositivo ou navegador.';
export const SESSION_REPLACED_MESSAGE_EN =
  'Your session was closed because the account was accessed on another device or browser.';

export const SESSION_REQUIRED_MESSAGE_PT =
  'A sua sessão ativa não foi validada no servidor. Inicie sessão novamente.';

export const SESSION_VALIDATION_UNAVAILABLE_MESSAGE_PT =
  'Não foi possível validar a sua sessão no servidor neste momento. Tente novamente.';

export type SessionFetchStatus = 'OK' | 'NOT_FOUND' | 'ERROR';

export interface StoredUserSessionState {
  uid: string;
  activeSessionId: string;
  version: number;
  deviceLabel?: string | null;
  issuedAtIso?: string | null;
}

export interface SingleSessionEvaluation {
  allowed: boolean;
  statusCode?: 401 | 503;
  code?:
    | typeof SESSION_REPLACED_CODE
    | typeof SESSION_REQUIRED_CODE
    | typeof SESSION_VALIDATION_UNAVAILABLE_CODE;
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
  sessionFetchStatus?: SessionFetchStatus;
}): SingleSessionEvaluation {
  const headerId = normalizeSessionHeaderValue(params.sessionHeaderId);
  const { storedSession } = params;
  const fetchStatus: SessionFetchStatus =
    params.sessionFetchStatus ?? (storedSession ? 'OK' : 'NOT_FOUND');

  if (fetchStatus === 'ERROR') {
    return {
      allowed: false,
      statusCode: 503,
      code: SESSION_VALIDATION_UNAVAILABLE_CODE,
      message: SESSION_VALIDATION_UNAVAILABLE_MESSAGE_PT,
    };
  }

  if (!storedSession || fetchStatus === 'NOT_FOUND') {
    return {
      allowed: false,
      statusCode: 401,
      code: SESSION_REQUIRED_CODE,
      message: SESSION_REQUIRED_MESSAGE_PT,
    };
  }

  if (
    !storedSession.activeSessionId ||
    storedSession.activeSessionId === SESSION_LOGGED_OUT_MARKER
  ) {
    return {
      allowed: false,
      statusCode: 401,
      code: SESSION_REPLACED_CODE,
      message: SESSION_REPLACED_MESSAGE_PT,
    };
  }

  if (!headerId || !isValidSessionTokenFormat(headerId)) {
    return {
      allowed: false,
      statusCode: 401,
      code: SESSION_REQUIRED_CODE,
      message: SESSION_REQUIRED_MESSAGE_PT,
    };
  }

  if (headerId !== storedSession.activeSessionId) {
    return {
      allowed: false,
      statusCode: 401,
      code: SESSION_REPLACED_CODE,
      message: SESSION_REPLACED_MESSAGE_PT,
    };
  }

  return { allowed: true };
}
