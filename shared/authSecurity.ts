export const MAX_CONSECUTIVE_LOGIN_FAILURES = 3;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutos de bloqueio temporário

export interface LoginFailureTrackerEntry {
  consecutiveFailures: number;
  blockedUntilMs: number | null;
  lastFailureAtMs: number;
}

export interface LoginAttemptDecision {
  allowed: boolean;
  consecutiveFailures: number;
  remainingAttempts: number;
  blockedUntilMs: number | null;
  retryAfterSeconds: number;
}

export interface SecurityAuditEventRecord {
  id: string;
  eventType:
    | 'LOGIN_FALHADO'
    | 'LOGIN_BLOQUEADO_TENTATIVAS'
    | 'ACESSO_CONTA_DESATIVADA'
    | 'SESSAO_REVOGADA_ADMIN';
  identifierHash: string;
  uid?: string | null;
  companyId?: string | null;
  ip?: string | null;
  reason: string;
  createdAtIso: string;
}

export function normalizeLoginIdentifierKey(rawIdentifier: string, clientIp = ''): string {
  const cleanId = rawIdentifier.trim().toLowerCase().replace(/^@+/, '');
  const cleanIp = clientIp.trim().toLowerCase() || 'unknown-ip';
  return `${cleanId}|${cleanIp}`;
}

export class LoginBruteForceGuard {
  private readonly store = new Map<string, LoginFailureTrackerEntry>();
  private readonly maxFailures: number;
  private readonly lockoutMs: number;

  constructor(
    maxFailures = MAX_CONSECUTIVE_LOGIN_FAILURES,
    lockoutMs = LOGIN_LOCKOUT_MS
  ) {
    this.maxFailures = maxFailures;
    this.lockoutMs = lockoutMs;
  }

  private pruneIfExpired(key: string, nowMs: number): LoginFailureTrackerEntry | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.blockedUntilMs !== null && nowMs >= entry.blockedUntilMs) {
      this.store.delete(key);
      return null;
    }
    // Limpa falhas antigas sem bloqueio após 30 minutos de inatividade
    if (entry.blockedUntilMs === null && nowMs - entry.lastFailureAtMs > this.lockoutMs * 2) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  checkAttempt(key: string, nowMs = Date.now()): LoginAttemptDecision {
    const entry = this.pruneIfExpired(key, nowMs);
    if (!entry) {
      return {
        allowed: true,
        consecutiveFailures: 0,
        remainingAttempts: this.maxFailures,
        blockedUntilMs: null,
        retryAfterSeconds: 0,
      };
    }

    if (entry.blockedUntilMs !== null && nowMs < entry.blockedUntilMs) {
      return {
        allowed: false,
        consecutiveFailures: entry.consecutiveFailures,
        remainingAttempts: 0,
        blockedUntilMs: entry.blockedUntilMs,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.blockedUntilMs - nowMs) / 1000)),
      };
    }

    return {
      allowed: true,
      consecutiveFailures: entry.consecutiveFailures,
      remainingAttempts: Math.max(0, this.maxFailures - entry.consecutiveFailures),
      blockedUntilMs: null,
      retryAfterSeconds: 0,
    };
  }

  recordFailure(key: string, nowMs = Date.now()): LoginAttemptDecision {
    const existing = this.pruneIfExpired(key, nowMs);
    if (existing?.blockedUntilMs && nowMs < existing.blockedUntilMs) {
      return {
        allowed: false,
        consecutiveFailures: existing.consecutiveFailures,
        remainingAttempts: 0,
        blockedUntilMs: existing.blockedUntilMs,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.blockedUntilMs - nowMs) / 1000)),
      };
    }

    const nextFailures = (existing?.consecutiveFailures ?? 0) + 1;
    const isNowBlocked = nextFailures >= this.maxFailures;
    const blockedUntilMs = isNowBlocked ? nowMs + this.lockoutMs : null;

    this.store.set(key, {
      consecutiveFailures: nextFailures,
      blockedUntilMs,
      lastFailureAtMs: nowMs,
    });

    return {
      allowed: !isNowBlocked,
      consecutiveFailures: nextFailures,
      remainingAttempts: Math.max(0, this.maxFailures - nextFailures),
      blockedUntilMs,
      retryAfterSeconds: blockedUntilMs ? Math.max(1, Math.ceil(this.lockoutMs / 1000)) : 0,
    };
  }

  clearSuccess(key: string): void {
    this.store.delete(key);
  }
}

export function isTokenIssuedBeforeRevocation(
  tokenAuthTimeSeconds: number | undefined,
  revokedAtIso?: string | null
): boolean {
  if (!revokedAtIso) return false;
  const revokedMs = Date.parse(revokedAtIso);
  if (!Number.isFinite(revokedMs)) return false;
  if (typeof tokenAuthTimeSeconds !== 'number' || !Number.isFinite(tokenAuthTimeSeconds)) {
    return true;
  }
  // `auth_time` vem em segundos; comparar com tolerância de 1s para clock skew de emissão
  return tokenAuthTimeSeconds * 1000 + 1000 < revokedMs;
}

export interface AccountAccessEvaluationInput {
  profile: {
    uid: string;
    role: string;
    active: boolean;
    accessDeleted?: boolean;
    revokedAtIso?: string | null;
    companyId?: string | null;
  } | null;
  employee?: {
    status: string;
    accessActive?: boolean;
  } | null;
  companyStatus?: string | null;
  tokenAuthTimeSeconds?: number;
}

export type AccountAccessEvaluationResult =
  | { allowed: true }
  | {
      allowed: false;
      statusCode: 403;
      code:
        | 'PROFILE_NOT_FOUND'
        | 'ACCOUNT_DELETED'
        | 'ACCOUNT_DISABLED'
        | 'TOKEN_REVOKED'
        | 'EMPLOYEE_INACTIVE'
        | 'COMPANY_SUSPENDED';
      error: string;
    };

export function evaluateAccountActiveAccess(
  input: AccountAccessEvaluationInput
): AccountAccessEvaluationResult {
  const { profile, employee, companyStatus, tokenAuthTimeSeconds } = input;

  if (!profile) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'PROFILE_NOT_FOUND',
      error: 'Conta sem perfil ativo autorizado.',
    };
  }

  if (profile.accessDeleted) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ACCOUNT_DELETED',
      error: 'O seu acesso foi excluído pelo administrador.',
    };
  }

  if (!profile.active) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ACCOUNT_DISABLED',
      error: 'A sua conta encontra-se desativada ou suspensa. Contacte a administração.',
    };
  }

  if (isTokenIssuedBeforeRevocation(tokenAuthTimeSeconds, profile.revokedAtIso)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'TOKEN_REVOKED',
      error: 'A sua sessão foi revogada pelo administrador. Inicie sessão novamente.',
    };
  }

  if (profile.role === 'FUNCIONARIO' && employee) {
    if (employee.status !== 'ATIVO' || employee.accessActive === false) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'EMPLOYEE_INACTIVE',
        error: 'O seu acesso de colaborador encontra-se desativado ou suspenso.',
      };
    }
  }

  if (profile.role !== 'SUPERADMIN' && companyStatus === 'SUSPENSA') {
    return {
      allowed: false,
      statusCode: 403,
      code: 'COMPANY_SUSPENDED',
      error: 'A empresa associada encontra-se suspensa. Contacte a administração.',
    };
  }

  return { allowed: true };
}
