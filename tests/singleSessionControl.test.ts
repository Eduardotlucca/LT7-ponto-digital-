import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SESSION_HEADER_NAME,
  SESSION_LOGGED_OUT_MARKER,
  SESSION_REPLACED_CODE,
  SESSION_REQUIRED_CODE,
  SESSION_VALIDATION_UNAVAILABLE_CODE,
  evaluateSingleSessionAccess,
  isValidSessionTokenFormat,
} from '../shared/sessionControl';
import {
  clearStoredDeviceSessionId,
  generateDeviceSessionId,
  getStoredDeviceSessionId,
  setStoredDeviceSessionId,
} from '../src/services/session';

function createLocalStorageWindowStub() {
  const store = new Map<string, string>();
  return {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
}

describe('Controlo centralizado de sessões simultâneas', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('autoriza apenas a sessão mais recente e invalida imediatamente o dispositivo anterior', () => {
    const deviceASession = 'sess_device_a_11111111';
    const deviceBSession = 'sess_device_b_22222222';

    expect(isValidSessionTokenFormat(deviceASession)).toBe(true);
    expect(isValidSessionTokenFormat(deviceBSession)).toBe(true);

    // Enquanto o Dispositivo A detém a sessão ativa (versão 1), o acesso é permitido
    const initialEvaluation = evaluateSingleSessionAccess({
      sessionHeaderId: deviceASession,
      storedSession: {
        uid: 'uid-user-1',
        activeSessionId: deviceASession,
        version: 1,
      },
    });
    expect(initialEvaluation).toEqual({ allowed: true });

    // O Dispositivo B faz login e substitui atomicamente para versão 2
    const replacedStoredState = {
      uid: 'uid-user-1',
      activeSessionId: deviceBSession,
      version: 2,
    };

    // O Dispositivo B é autorizado
    expect(
      evaluateSingleSessionAccess({
        sessionHeaderId: deviceBSession,
        storedSession: replacedStoredState,
      })
    ).toEqual({ allowed: true });

    // O Dispositivo A perde autorização imediatamente mesmo com JWT válido
    const kickedDeviceA = evaluateSingleSessionAccess({
      sessionHeaderId: deviceASession,
      storedSession: replacedStoredState,
    });
    expect(kickedDeviceA.allowed).toBe(false);
    expect(kickedDeviceA.code).toBe(SESSION_REPLACED_CODE);
  });

  it('bloqueia reutilização de tokens após término explícito de sessão ou ausência de cabeçalho', () => {
    const oldSessionId = 'sess_old_token_999999';

    const afterLogout = evaluateSingleSessionAccess({
      sessionHeaderId: oldSessionId,
      storedSession: {
        uid: 'uid-user-1',
        activeSessionId: SESSION_LOGGED_OUT_MARKER,
        version: 3,
      },
    });
    expect(afterLogout.allowed).toBe(false);
    expect(afterLogout.code).toBe(SESSION_REPLACED_CODE);

    const missingHeaderProtected = evaluateSingleSessionAccess({
      sessionHeaderId: undefined,
      storedSession: null,
      sessionFetchStatus: 'NOT_FOUND',
    });
    expect(missingHeaderProtected.allowed).toBe(false);
    expect(missingHeaderProtected.statusCode).toBe(401);
    expect(missingHeaderProtected.code).toBe(SESSION_REQUIRED_CODE);

    const unavailableBackend = evaluateSingleSessionAccess({
      sessionHeaderId: oldSessionId,
      storedSession: null,
      sessionFetchStatus: 'ERROR',
    });
    expect(unavailableBackend.allowed).toBe(false);
    expect(unavailableBackend.statusCode).toBe(503);
    expect(unavailableBackend.code).toBe(SESSION_VALIDATION_UNAVAILABLE_CODE);
  });

  it('isola o identificador local da sessão por utilizador e gera tokens válidos', () => {
    vi.stubGlobal('window', createLocalStorageWindowStub());

    const tokenA = generateDeviceSessionId();
    const tokenB = generateDeviceSessionId();
    expect(tokenA).not.toBe(tokenB);
    expect(isValidSessionTokenFormat(tokenA)).toBe(true);

    setStoredDeviceSessionId('uid-1', tokenA);
    setStoredDeviceSessionId('uid-2', tokenB);
    expect(getStoredDeviceSessionId('uid-1')).toBe(tokenA);
    expect(getStoredDeviceSessionId('uid-2')).toBe(tokenB);

    clearStoredDeviceSessionId('uid-1');
    expect(getStoredDeviceSessionId('uid-1')).toBeNull();
    expect(getStoredDeviceSessionId('uid-2')).toBe(tokenB);
  });

  it('valida atomicidade na base de dados, validação no servidor e escuta no cliente', () => {
    const rulesCode = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
    expect(rulesCode).toContain('match /userSessions/{uid}');
    expect(rulesCode).toContain('function isValidUserSession(data, targetUid)');
    expect(rulesCode).toContain('incoming().version == existing().version + 1');

    const serverCode = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
    expect(SESSION_HEADER_NAME).toBe('x-lt7-session-id');
    expect(serverCode).toContain('SESSION_HEADER_NAME');
    expect(serverCode).toContain('evaluateSingleSessionAccess');
    expect(serverCode).toContain('fetchUserSessionRest');

    const authContextCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/contexts/AuthContext.tsx'),
      'utf-8'
    );
    expect(authContextCode).toContain('runTransaction(db');
    expect(authContextCode).toContain('registerSessionReplacedHandler');
    expect(authContextCode).toContain("doc(db, 'userSessions'");
  });
});
