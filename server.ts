import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import helmet from 'helmet';
import * as webpush from 'web-push';
import { z } from 'zod';
import {
  computeMonthlyWorkdayReport,
  normalizePeriodToMMYYYY,
  type EntryIntegrityResult,
  type MonthlyReportData,
  type WorkdayCompanyInput,
  type WorkdayCompensationRateInput,
  type WorkdayEmployeeInput,
  type WorkdayEntryType,
  type WorkdayScheduleInput,
  type WorkdayTimeEntryInput,
  type WorkdayWorkplaceInput,
} from './shared/workdayEngine.ts';
import {
  evaluatePunchSubmissionAuthority,
  evaluateTenantEndpointAccess,
} from './shared/tenantAuthz.ts';
import { buildAllowedCorsOrigins, isOriginAllowed } from './shared/corsConfig.ts';
import { validateSubmittedPunchGps, type PreviousGpsUsage } from './shared/gpsValidation.ts';
import {
  LoginBruteForceGuard,
  type SecurityAuditEventRecord,
  evaluateAccountActiveAccess,
  normalizeLoginIdentifierKey,
} from './shared/authSecurity.ts';
import {
  ModulePermissionsCache,
  createDefaultModulePermissions,
  isAnyRequiredModuleEnabled,
  normalizeAdminModuleOverrides,
  normalizeCompanyModulePermissions,
  normalizeEmployeeModuleOverrides,
  parsePersistedModulePermissions,
  resolveRequiredModulesForApiRoute,
  validateStrictModulePermissionsPayload,
  type AdminModulePermissions,
  type AppHierarchyRole,
  type CompanyModulePermissions,
  type EmployeeModulePermissions,
  type ModulePermissionsFetchResult,
  type ModulePermissionsState,
} from './shared/modules.ts';
import {
  SESSION_HEADER_NAME,
  SESSION_REPLACED_CODE,
  SESSION_REPLACED_MESSAGE_PT,
  SESSION_VALIDATION_UNAVAILABLE_CODE,
  SESSION_VALIDATION_UNAVAILABLE_MESSAGE_PT,
  evaluateSingleSessionAccess,
  type StoredUserSessionState,
} from './shared/sessionControl.ts';

const PUSH_REMINDERS_FEATURE_ENABLED = false;
const FIRESTORE_REST_TIMEOUT_MS = 8_000;
const MODULE_PERMISSIONS_CACHE_TTL_MS = 2_000;
const loginBruteForceGuard = new LoginBruteForceGuard();
const serverSecurityAuditEvents: SecurityAuditEventRecord[] = [];

function recordServerSecurityEvent(
  event: Omit<SecurityAuditEventRecord, 'id' | 'createdAtIso'>,
  targetLog: SecurityAuditEventRecord[] = serverSecurityAuditEvents
): void {
  targetLog.unshift({
    ...event,
    id: crypto.randomUUID(),
    createdAtIso: new Date().toISOString(),
  });
  if (targetLog.length > 500) {
    targetLog.length = 500;
  }
}

function getClientIpAddress(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : '';
  return (firstForwarded || req.ip || req.socket.remoteAddress || 'unknown').trim();
}

function hashAuditIdentifier(rawIdentifier: string): string {
  return crypto
    .createHash('sha256')
    .update(rawIdentifier.trim().toLowerCase())
    .digest('hex')
    .slice(0, 16);
}

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

function resolveFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  let fileConfig: Partial<FirebaseAppletConfig> = {};
  if (fs.existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(
        fs.readFileSync(configPath, 'utf-8')
      ) as Partial<FirebaseAppletConfig>;
    } catch {
      fileConfig = {};
    }
  }

  let envJsonConfig: Partial<FirebaseAppletConfig> = {};
  if (process.env.FIREBASE_CONFIG) {
    try {
      envJsonConfig = JSON.parse(process.env.FIREBASE_CONFIG) as Partial<FirebaseAppletConfig>;
    } catch {
      envJsonConfig = {};
    }
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    envJsonConfig.projectId?.trim() ||
    fileConfig.projectId?.trim() ||
    '';

  const firestoreDatabaseId =
    process.env.FIRESTORE_DATABASE_ID?.trim() ||
    envJsonConfig.firestoreDatabaseId?.trim() ||
    fileConfig.firestoreDatabaseId?.trim() ||
    '(default)';

  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error(
      '[LT7 Ponto] Configuração Firebase inválida ou em falta (FIREBASE_PROJECT_ID / firebase-applet-config.json).'
    );
  }

  return {
    projectId,
    firestoreDatabaseId,
  };
}

const firebaseConfig = resolveFirebaseConfig();

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

const adminAuth = getAuth(adminApp);

interface CallerUserProfile {
  role: string;
  companyId: string | null;
  active: boolean;
  accessDeleted: boolean;
  authMode: string | null;
  revokedAtIso: string | null;
  adminModules?: AdminModulePermissions | null;
  employeeModules?: EmployeeModulePermissions | null;
  mobileOnly?: boolean;
}

interface AuthenticatedRequest extends Request {
  decodedToken?: DecodedIdToken;
  rawToken?: string;
  callerProfile?: CallerUserProfile | null;
  callerCompany?: StoredCompanyDoc | null;
  callerEmployee?: StoredEmployeeContext | null;
  modulePermissions?: ModulePermissionsState;
}

export interface ServerRuntimeDependencies {
  verifyIdToken?: (token: string) => Promise<DecodedIdToken>;
  firestoreFetch?: typeof fetch;
  moduleCacheTtlMs?: number;
  auditEvents?: SecurityAuditEventRecord[];
  loginBruteForceGuard?: LoginBruteForceGuard;
  revokeAuthUser?: (
    uid: string,
    disabled: boolean
  ) => Promise<{ authUpdated: boolean; tokensRevoked: boolean }>;
  mountFallbackHandlers?: boolean;
  now?: () => number;
}

interface ConfirmedPunchRecord {
  type: ServerTimeEntryType;
  recordedAtIso: string;
  recordedAtMs: number;
  lisbonDateKey: string;
  clientRequestId?: string;
  integrityHash?: string;
  workplaceId?: string | null;
  workplaceName?: string | null;
}

interface PendingPreparedPunch {
  preparationKey: string;
  companyId: string;
  employeeUid: string;
  type: ServerTimeEntryType;
  recordedAtIso: string;
  recordedAtMs: number;
  lisbonDateKey: string;
  clientRequestId?: string;
  integrityHash: string;
  workplaceId: string | null;
  workplaceName: string | null;
  gpsCapturedAtIso: string | null;
  rawGpsCapturedAtIso: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface ServerRuntimeContext {
  verifyIdToken: (token: string) => Promise<DecodedIdToken>;
  fetchImpl: typeof fetch;
  modulePermissionsCache: ModulePermissionsCache;
  auditEvents: SecurityAuditEventRecord[];
  bruteForceGuard: LoginBruteForceGuard;
  revokeAuthUser: (
    uid: string,
    disabled: boolean
  ) => Promise<{ authUpdated: boolean; tokensRevoked: boolean }>;
  activeChallenges: Map<string, number>;
  now: () => number;
  pendingPreparedPunches: Map<string, PendingPreparedPunch>;
  recentConfirmedPunches: Map<string, ConfirmedPunchRecord>;
  recentConfirmedGpsUsages: Map<string, PreviousGpsUsage[]>;
}

export type RestDocResult<T> =
  | { status: 'OK'; data: T }
  | { status: 'NOT_FOUND' }
  | { status: 'FORBIDDEN' }
  | { status: 'ERROR'; error: string };

async function defaultRevokeAuthUser(
  uid: string,
  disabled: boolean
): Promise<{ authUpdated: boolean; tokensRevoked: boolean }> {
  let authUpdated = false;
  let tokensRevoked = false;
  try {
    await adminAuth.updateUser(uid, { disabled });
    authUpdated = true;
    if (disabled) {
      await adminAuth.revokeRefreshTokens(uid);
      tokensRevoked = true;
    }
  } catch {
    // Ambientes locais sem credenciais de serviço Admin mantêm validação via revokedAtIso no Firestore
  }
  return { authUpdated, tokensRevoked };
}

function createRuntimeContext(deps: ServerRuntimeDependencies = {}): ServerRuntimeContext {
  return {
    verifyIdToken: deps.verifyIdToken ?? verifyIdTokenWithRevocationFallback,
    fetchImpl: deps.firestoreFetch ?? fetch,
    modulePermissionsCache: new ModulePermissionsCache(
      deps.moduleCacheTtlMs ?? MODULE_PERMISSIONS_CACHE_TTL_MS
    ),
    auditEvents: deps.auditEvents ?? serverSecurityAuditEvents,
    bruteForceGuard: deps.loginBruteForceGuard ?? loginBruteForceGuard,
    revokeAuthUser: deps.revokeAuthUser ?? defaultRevokeAuthUser,
    activeChallenges: new Map<string, number>(),
    now: deps.now ?? (() => Date.now()),
    pendingPreparedPunches: new Map<string, PendingPreparedPunch>(),
    recentConfirmedPunches: new Map<string, ConfirmedPunchRecord>(),
    recentConfirmedGpsUsages: new Map<string, PreviousGpsUsage[]>(),
  };
}

const isProd = process.env.NODE_ENV === 'production';

const allowedOrigins = buildAllowedCorsOrigins(process.env);

function readCorsHeader(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0] ?? '';
  return '';
}

const corsMiddleware = cors((req, callback) => {
  const origin = readCorsHeader(req.headers.origin);
  if (!origin) {
    callback(null, { origin: false });
    return;
  }

  const requestHostHeader =
    readCorsHeader(req.headers['x-forwarded-host']) || readCorsHeader(req.headers.host);
  if (isOriginAllowed(origin, allowedOrigins, requestHostHeader)) {
    callback(null, {
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'x-lt7-impersonation',
        'x-lt7-device-type',
        SESSION_HEADER_NAME,
      ],
      exposedHeaders: ['Date', 'X-Server-Time-Ms'],
    });
    return;
  }

  callback(null, { origin: false });
});

function mountBaseMiddleware(targetApp: express.Express): void {
  targetApp.set('trust proxy', 1);

  targetApp.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  targetApp.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      'Permissions-Policy',
      'geolocation=(self), publickey-credentials-get=(self), publickey-credentials-create=(self)'
    );
    next();
  });

  targetApp.use(corsMiddleware);
  targetApp.options('*', corsMiddleware, (req: Request, res: Response) => {
    const origin = readCorsHeader(req.headers.origin);
    if (origin) {
      const requestHostHeader =
        readCorsHeader(req.headers['x-forwarded-host']) || readCorsHeader(req.headers.host);
      if (!isOriginAllowed(origin, allowedOrigins, requestHostHeader)) {
        res.status(403).json({
          error: 'Origem CORS não autorizada. Configure CORS_ALLOWED_ORIGINS ou FRONTEND_URL.',
          code: 'CORS_ORIGIN_DENIED',
        });
        return;
      }
    }
    res.sendStatus(204);
  });

  targetApp.use(express.json({ limit: '1mb' }));

  // Normaliza barras duplicadas e prefixos /api/api/* (clientes com VITE_API_BASE_URL terminando em /api ou SW em cache) e envia hora autoritativa
  targetApp.use((req: Request, res: Response, next: NextFunction) => {
    const queryIndex = req.url.indexOf('?');
    const rawPathname = queryIndex >= 0 ? req.url.slice(0, queryIndex) : req.url;
    const querySuffix = queryIndex >= 0 ? req.url.slice(queryIndex) : '';

    let normalizedPathname = rawPathname.replace(/\/{2,}/g, '/');
    while (normalizedPathname === '/api/api' || normalizedPathname.startsWith('/api/api/')) {
      normalizedPathname = normalizedPathname.slice(4);
    }

    const normalizedUrl = `${normalizedPathname}${querySuffix}`;
    if (normalizedUrl !== req.url) {
      req.url = normalizedUrl;
    }

    if (normalizedPathname === '/api' || normalizedPathname.startsWith('/api/')) {
      res.setHeader('X-Server-Time-Ms', String(Date.now()));
    }
    next();
  });
}

const WEBAUTHN_CHALLENGE_SECRET =
  process.env.WEBAUTHN_CHALLENGE_SECRET || crypto.randomBytes(32).toString('hex');
const CHALLENGE_TTL_MS = 120_000;

interface ChallengeTokenPayload {
  nonce: string;
  challenge: string;
  uid: string;
  purpose: 'register' | 'clock_in';
  rpId: string;
  exp: number;
}

function pruneExpiredChallenges(challengeStore: Map<string, number>, now = Date.now()): void {
  if (challengeStore.size <= 200) return;
  for (const [nonce, exp] of challengeStore.entries()) {
    if (exp <= now) {
      challengeStore.delete(nonce);
    }
  }
}

function resolveExpectedRpId(req: Request): string {
  const originHeader = req.header('Origin');
  if (originHeader) {
    try {
      const hostname = new URL(originHeader).hostname.toLowerCase();
      if (/^[a-z0-9.-]{1,253}$/.test(hostname)) {
        return hostname;
      }
    } catch {
      // Continua para cabeçalhos Host
    }
  }

  const forwardedHost = (req.header('X-Forwarded-Host') || req.header('Host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const hostname = forwardedHost.replace(/:\d+$/, '');
  if (/^[a-z0-9.-]{1,253}$/.test(hostname)) {
    return hostname;
  }
  return 'localhost';
}

function signChallengeToken(payload: ChallengeTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', WEBAUTHN_CHALLENGE_SECRET)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function consumeAndVerifyChallengeToken(
  token: string,
  expectedUid: string,
  expectedPurpose: 'register' | 'clock_in',
  challengeStore: Map<string, number>
): ChallengeTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Token de desafio biométrico inválido.');
  }

  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', WEBAUTHN_CHALLENGE_SECRET)
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedSigBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedSigBuf.length || !crypto.timingSafeEqual(sigBuf, expectedSigBuf)) {
    throw new Error('Assinatura do desafio biométrico inválida.');
  }

  const payload = JSON.parse(
    Buffer.from(body, 'base64url').toString('utf8')
  ) as ChallengeTokenPayload;
  const now = Date.now();
  if (
    !payload ||
    payload.uid !== expectedUid ||
    payload.purpose !== expectedPurpose ||
    typeof payload.exp !== 'number' ||
    now > payload.exp
  ) {
    throw new Error('Desafio biométrico expirado ou inválido para esta conta.');
  }

  const storedExp = challengeStore.get(payload.nonce);
  if (!storedExp || storedExp <= now) {
    challengeStore.delete(payload.nonce);
    throw new Error('Desafio biométrico já utilizado ou expirado. Tente novamente.');
  }
  challengeStore.delete(payload.nonce);
  return payload;
}

function validateClientDataJson(
  clientDataB64: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
  expectedRpId: string
): Buffer {
  const clientDataBytes = Buffer.from(clientDataB64, 'base64url');
  const parsed = JSON.parse(clientDataBytes.toString('utf8')) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };

  if (parsed.type !== expectedType || parsed.challenge !== expectedChallenge || !parsed.origin) {
    throw new Error('Os metadados de cliente WebAuthn não correspondem ao desafio.');
  }

  const originUrl = new URL(parsed.origin);
  const isSecureContext =
    originUrl.protocol === 'https:' ||
    originUrl.hostname === 'localhost' ||
    originUrl.hostname === '127.0.0.1';

  if (!isSecureContext || originUrl.hostname.toLowerCase() !== expectedRpId.toLowerCase()) {
    throw new Error('A origem da verificação biométrica não corresponde ao domínio autorizado.');
  }

  return clientDataBytes;
}

interface StoredBiometricDoc {
  publicKeySpki: string;
  algorithm: -7 | -257;
}

async function fetchVerifiedBiometricCredential(
  credDocId: string,
  expectedUid: string,
  expectedCompanyId: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<StoredBiometricDoc> {
  const url = `${getFirestoreBaseUrl()}/biometricCredentials/${encodeURIComponent(credDocId)}`;

  const res = await fetchWithTimeout(fetchImpl, url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${userIdToken}`,
    },
  });

  if (!res.ok) {
    throw new Error('Credencial biométrica não encontrada ou sem permissão de acesso.');
  }

  const docJson = (await res.json()) as {
    fields?: {
      ownerUid?: { stringValue?: string };
      companyId?: { stringValue?: string };
      publicKeySpki?: { stringValue?: string };
      algorithm?: { integerValue?: string; doubleValue?: number };
    };
  };

  const fields = docJson.fields;
  if (
    !fields ||
    fields.ownerUid?.stringValue !== expectedUid ||
    fields.companyId?.stringValue !== expectedCompanyId ||
    !fields.publicKeySpki?.stringValue
  ) {
    throw new Error('A credencial biométrica não pertence ao colaborador ou empresa atual.');
  }

  const alg = Number(fields.algorithm?.integerValue ?? fields.algorithm?.doubleValue);
  if (alg !== -7 && alg !== -257) {
    throw new Error('Algoritmo de chave biométrica não suportado.');
  }

  return {
    publicKeySpki: fields.publicKeySpki.stringValue,
    algorithm: alg,
  };
}

async function verifyIdTokenWithRevocationFallback(token: string): Promise<DecodedIdToken> {
  try {
    return await adminAuth.verifyIdToken(token, true);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (
      code === 'auth/id-token-revoked' ||
      code === 'auth/user-disabled' ||
      code === 'auth/id-token-expired' ||
      code === 'auth/argument-error' ||
      code === 'auth/invalid-id-token'
    ) {
      throw err;
    }
    return await adminAuth.verifyIdToken(token);
  }
}

function isDesktopPcHttpRequest(req: Request): boolean {
  const deviceTypeHeader = readCorsHeader(req.headers['x-lt7-device-type']).trim().toLowerCase();
  if (deviceTypeHeader === 'desktop') {
    return true;
  }
  const ua = readCorsHeader(req.headers['user-agent']);
  if (!ua) {
    return false;
  }
  const isMobileOrTabletUa =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Windows Phone|Mobile|Tablet|Silk|Kindle/i.test(
      ua
    );
  if (isMobileOrTabletUa) {
    return false;
  }
  return /Windows NT|Win32|Win64|WOW64|Macintosh|Mac OS X|X11|Linux x86_64|Linux i686|CrOS/i.test(
    ua
  );
}

function createRequireFirebaseAuth(runtime: ServerRuntimeContext) {
  return async function requireFirebaseAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Token de autenticação em falta.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Token de autenticação inválido.' });
      return;
    }

    let decoded: DecodedIdToken;
    try {
      decoded = await runtime.verifyIdToken(token);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/user-disabled') {
        res.status(403).json({
          error: 'A sua conta encontra-se desativada ou suspensa.',
          code: 'ACCOUNT_DISABLED',
        });
        return;
      }
      if (code === 'auth/id-token-revoked') {
        res.status(401).json({
          error: 'A sua sessão foi revogada. Inicie sessão novamente.',
          code: 'TOKEN_REVOKED',
        });
        return;
      }
      res.status(401).json({ error: 'Sessão expirada ou token inválido.' });
      return;
    }

    const [profileRes, sessionRes, modulesRes] = await Promise.all([
      fetchUserProfileRest(decoded.uid, token, runtime.fetchImpl),
      fetchUserSessionRest(decoded.uid, token, runtime.fetchImpl),
      runtime.modulePermissionsCache.getOrFetch(
        () => fetchModulePermissionsRest(token, runtime.fetchImpl),
        { forceRefresh: true }
      ),
    ]);

    if (profileRes.status === 'ERROR') {
      res.status(503).json({
        error: 'Não foi possível validar o perfil de utilizador no servidor. Tente novamente.',
        code: 'AUTH_BACKEND_UNAVAILABLE',
      });
      return;
    }

    if (profileRes.status !== 'OK') {
      res.status(403).json({
        error: 'Conta sem perfil ativo autorizado.',
        code: 'PROFILE_NOT_FOUND',
      });
      return;
    }

    const existingProfile = profileRes.data;
    const signInProvider = decoded.firebase?.sign_in_provider;

    if (!decoded.email_verified) {
      const isAuthorizedUsernameAccount = Boolean(
        signInProvider === 'password' &&
        (existingProfile.role === 'ADMINISTRADOR' || existingProfile.role === 'FUNCIONARIO') &&
        existingProfile.authMode === 'USERNAME_PASSWORD'
      );
      if (!isAuthorizedUsernameAccount) {
        res.status(403).json({
          error: existingProfile.accessDeleted
            ? 'O seu acesso ao aplicativo foi excluído pelo administrador.'
            : !existingProfile.active
              ? 'O seu acesso ao aplicativo encontra-se suspenso.'
              : 'O endereço de e-mail da conta precisa de estar verificado.',
          code: 'EMAIL_NOT_VERIFIED',
        });
        return;
      }
    }

    if (
      existingProfile.role !== 'SUPERADMIN' &&
      existingProfile.role !== 'ADMINISTRADOR' &&
      existingProfile.role !== 'FUNCIONARIO'
    ) {
      res.status(403).json({
        error: 'Perfil sem nível hierárquico autorizado.',
        code: 'ROLE_FORBIDDEN',
      });
      return;
    }

    const sessionFetchStatus =
      sessionRes.status === 'OK' ? 'OK' : sessionRes.status === 'ERROR' ? 'ERROR' : 'NOT_FOUND';

    const sessionDecision = evaluateSingleSessionAccess({
      sessionHeaderId: req.headers[SESSION_HEADER_NAME],
      storedSession: sessionRes.status === 'OK' ? sessionRes.data : null,
      sessionFetchStatus,
    });

    if (!sessionDecision.allowed) {
      recordServerSecurityEvent(
        {
          eventType: 'SESSAO_REVOGADA_ADMIN',
          identifierHash: hashAuditIdentifier(decoded.email || decoded.uid),
          uid: decoded.uid,
          companyId: existingProfile.companyId ?? null,
          ip: getClientIpAddress(req),
          reason: sessionDecision.code ?? SESSION_REPLACED_CODE,
        },
        runtime.auditEvents
      );
      res.status(sessionDecision.statusCode ?? 401).json({
        error: sessionDecision.message ?? SESSION_REPLACED_MESSAGE_PT,
        code: sessionDecision.code ?? SESSION_REPLACED_CODE,
      });
      return;
    }

    const [employeeRes, companyRes] = await Promise.all([
      existingProfile.role === 'FUNCIONARIO' && existingProfile.companyId
        ? fetchEmployeeForGeofenceResult(
            existingProfile.companyId,
            decoded.uid,
            token,
            runtime.fetchImpl
          )
        : Promise.resolve<RestDocResult<StoredEmployeeContext | null>>({
            status: 'OK',
            data: null,
          }),
      existingProfile.role !== 'SUPERADMIN' && existingProfile.companyId
        ? fetchCompanyForGeofenceResult(existingProfile.companyId, token, runtime.fetchImpl)
        : Promise.resolve<RestDocResult<StoredCompanyDoc | null>>({
            status: 'OK',
            data: null,
          }),
    ]);

    if (employeeRes.status === 'ERROR' || companyRes.status === 'ERROR') {
      res.status(503).json({
        error: 'Não foi possível validar os dados da empresa ou colaborador no servidor.',
        code: 'AUTH_BACKEND_UNAVAILABLE',
      });
      return;
    }

    const cachedEmployee = employeeRes.status === 'OK' ? employeeRes.data : null;
    const cachedCompany = companyRes.status === 'OK' ? companyRes.data : null;

    if (existingProfile.role !== 'SUPERADMIN' && existingProfile.companyId && !cachedCompany) {
      res.status(403).json({
        error: 'Empresa associada indisponível ou sem permissão de acesso.',
        code: 'COMPANY_UNAVAILABLE',
      });
      return;
    }

    const accessDecision = evaluateAccountActiveAccess({
      profile: { uid: decoded.uid, ...existingProfile },
      employee: cachedEmployee
        ? { status: cachedEmployee.status, accessActive: cachedEmployee.accessActive }
        : null,
      companyStatus: cachedCompany?.status ?? null,
      tokenAuthTimeSeconds: typeof decoded.auth_time === 'number' ? decoded.auth_time : undefined,
    });

    if (!accessDecision.allowed) {
      recordServerSecurityEvent(
        {
          eventType: 'ACESSO_CONTA_DESATIVADA',
          identifierHash: hashAuditIdentifier(decoded.email || decoded.uid),
          uid: decoded.uid,
          companyId: existingProfile.companyId ?? null,
          ip: getClientIpAddress(req),
          reason: accessDecision.code,
        },
        runtime.auditEvents
      );
      res.status(accessDecision.statusCode).json({
        error: accessDecision.error,
        code: accessDecision.code,
      });
      return;
    }

    if (modulesRes.status === 'OK') {
      req.modulePermissions = modulesRes.permissions;
    }

    const callerRole = existingProfile.role as AppHierarchyRole;
    const isOperationalEmployeeRoute =
      req.path !== '/api/auth/verify-session' &&
      req.path !== '/api/modules/permissions' &&
      req.path !== '/api/health';

    if (callerRole === 'FUNCIONARIO' && isOperationalEmployeeRoute && isDesktopPcHttpRequest(req)) {
      recordServerSecurityEvent(
        {
          eventType: 'ACESSO_CONTA_DESATIVADA',
          identifierHash: hashAuditIdentifier(decoded.email || decoded.uid),
          uid: decoded.uid,
          companyId: existingProfile.companyId ?? null,
          ip: getClientIpAddress(req),
          reason: 'MOBILE_DEVICE_REQUIRED',
        },
        runtime.auditEvents
      );
      res.status(403).json({
        error: 'Acesso disponível apenas pelo dispositivo móvel.',
        code: 'MOBILE_DEVICE_REQUIRED',
      });
      return;
    }

    if (callerRole === 'ADMINISTRADOR' || callerRole === 'FUNCIONARIO') {
      const requirement = resolveRequiredModulesForApiRoute(req.path, callerRole);
      if (requirement) {
        if (modulesRes.status === 'ERROR') {
          res.status(503).json({
            error: 'Não foi possível validar as permissões de módulos neste momento.',
            code: 'MODULE_PERMISSIONS_UNAVAILABLE',
          });
          return;
        }
        if (
          modulesRes.status !== 'OK' ||
          !isAnyRequiredModuleEnabled(
            modulesRes.permissions,
            callerRole,
            requirement,
            existingProfile.adminModules,
            cachedCompany?.enabledModules ?? null,
            existingProfile.employeeModules ?? null
          )
        ) {
          recordServerSecurityEvent(
            {
              eventType: 'ACESSO_CONTA_DESATIVADA',
              identifierHash: hashAuditIdentifier(decoded.email || decoded.uid),
              uid: decoded.uid,
              companyId: existingProfile.companyId ?? null,
              ip: getClientIpAddress(req),
              reason: `MODULE_ACCESS_DENIED:${requirement.anyOf.join(',')}`,
            },
            runtime.auditEvents
          );
          res.status(403).json({
            error:
              'Este módulo encontra-se desativado para a sua conta ou empresa pelo administrador.',
            code: 'MODULE_ACCESS_DENIED',
            requiredModules: requirement.anyOf,
          });
          return;
        }
      }
    }

    req.decodedToken = decoded;
    req.rawToken = token;
    req.callerProfile = existingProfile;
    req.callerCompany = cachedCompany;
    req.callerEmployee = cachedEmployee;
    next();
  };
}

const loginAttemptSchema = z.object({
  identifier: z.string().min(1).max(180),
});

const revokeUserSchema = z.object({
  targetUid: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/),
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .nullable()
    .optional(),
  disabled: z.boolean(),
});

const biometricChallengeSchema = z.object({
  purpose: z.enum(['register', 'clock_in']),
});

const verifyRegistrationSchema = z.object({
  challengeToken: z.string().min(10).max(2048),
  credentialId: z
    .string()
    .min(8)
    .max(512)
    .regex(/^[a-zA-Z0-9_\-]+$/),
  clientDataJSON: z.string().min(10).max(4096),
  publicKeySpki: z.string().min(32).max(1024),
  algorithm: z.union([z.literal(-7), z.literal(-257)]),
  authenticatorData: z.string().min(32).max(2048).optional(),
});

function mountCoreAuthAndModuleRoutes(
  targetApp: express.Express,
  requireFirebaseAuth: express.RequestHandler,
  runtime: ServerRuntimeContext
): void {
  targetApp.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      service: 'ponto-digital-api',
      status: 'ok',
      timezone: 'Europe/Lisbon',
      currency: 'EUR',
      timestamp: new Date().toISOString(),
    });
  });

  targetApp.post('/api/auth/login-precheck', (req: Request, res: Response) => {
    const parsed = loginAttemptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Identificador inválido.' });
      return;
    }

    const key = normalizeLoginIdentifierKey(parsed.data.identifier, getClientIpAddress(req));
    const decision = runtime.bruteForceGuard.checkAttempt(key);
    if (!decision.allowed) {
      res.status(429).json({
        error: 'Demasiadas tentativas falhadas seguidas. Acesso temporariamente bloqueado.',
        code: 'LOGIN_TEMPORARILY_BLOCKED',
        blockedUntilMs: decision.blockedUntilMs,
        retryAfterSeconds: decision.retryAfterSeconds,
        remainingAttempts: 0,
      });
      return;
    }

    res.json({
      allowed: true,
      consecutiveFailures: decision.consecutiveFailures,
      remainingAttempts: decision.remainingAttempts,
    });
  });

  targetApp.post('/api/auth/login-failed', (req: Request, res: Response) => {
    const parsed = loginAttemptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Identificador inválido.' });
      return;
    }

    const clientIp = getClientIpAddress(req);
    const key = normalizeLoginIdentifierKey(parsed.data.identifier, clientIp);
    const decision = runtime.bruteForceGuard.recordFailure(key);
    const idHash = hashAuditIdentifier(parsed.data.identifier);

    recordServerSecurityEvent(
      {
        eventType: decision.allowed ? 'LOGIN_FALHADO' : 'LOGIN_BLOQUEADO_TENTATIVAS',
        identifierHash: idHash,
        ip: clientIp,
        reason: decision.allowed
          ? `FAILED_ATTEMPT_${decision.consecutiveFailures}`
          : 'MAX_ATTEMPTS_EXCEEDED_BLOCKED',
      },
      runtime.auditEvents
    );

    if (!decision.allowed) {
      res.status(429).json({
        error: 'Demasiadas tentativas falhadas seguidas. Acesso temporariamente bloqueado.',
        code: 'LOGIN_TEMPORARILY_BLOCKED',
        blockedUntilMs: decision.blockedUntilMs,
        retryAfterSeconds: decision.retryAfterSeconds,
        remainingAttempts: 0,
      });
      return;
    }

    res.status(401).json({
      error: 'Credenciais inválidas.',
      code: 'INVALID_CREDENTIALS',
      consecutiveFailures: decision.consecutiveFailures,
      remainingAttempts: decision.remainingAttempts,
    });
  });

  targetApp.post(
    '/api/auth/verify-session',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const decoded = req.decodedToken!;
      const clientIp = getClientIpAddress(req);
      const bodyIdentifier =
        typeof (req.body as { identifier?: unknown } | undefined)?.identifier === 'string'
          ? (req.body as { identifier: string }).identifier
          : '';
      if (bodyIdentifier) {
        runtime.bruteForceGuard.clearSuccess(normalizeLoginIdentifierKey(bodyIdentifier, clientIp));
      }
      if (decoded.email) {
        runtime.bruteForceGuard.clearSuccess(normalizeLoginIdentifierKey(decoded.email, clientIp));
      }

      res.json({
        uid: decoded.uid,
        email: decoded.email ?? '',
        emailVerified: Boolean(decoded.email_verified),
        timezone: 'Europe/Lisbon',
      });
    }
  );

  targetApp.post(
    '/api/auth/revoke-user',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = revokeUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de revogação inválidos.' });
        return;
      }

      const callerProfile = req.callerProfile;
      if (!callerProfile || !callerProfile.active || callerProfile.accessDeleted) {
        res.status(403).json({ error: 'Conta sem perfil ativo autorizado.' });
        return;
      }

      const isSuperadminCaller = callerProfile.role === 'SUPERADMIN';
      const isCompanyAdminCaller = Boolean(
        callerProfile.role === 'ADMINISTRADOR' &&
        parsed.data.companyId &&
        callerProfile.companyId === parsed.data.companyId
      );

      if (!isSuperadminCaller && !isCompanyAdminCaller) {
        res.status(403).json({ error: 'Sem permissão para gerir o estado desta sessão.' });
        return;
      }

      const targetProfileRes = await fetchUserProfileRest(
        parsed.data.targetUid,
        req.rawToken!,
        runtime.fetchImpl
      );
      if (targetProfileRes.status === 'ERROR') {
        res.status(503).json({ error: 'Não foi possível validar o utilizador alvo.' });
        return;
      }
      const targetProfile = targetProfileRes.status === 'OK' ? targetProfileRes.data : null;
      if (
        !isSuperadminCaller &&
        (!targetProfile || targetProfile.companyId !== callerProfile.companyId)
      ) {
        res.status(403).json({ error: 'Não pode revogar utilizadores de outra empresa.' });
        return;
      }

      const { authUpdated, tokensRevoked } = await runtime.revokeAuthUser(
        parsed.data.targetUid,
        parsed.data.disabled
      );

      recordServerSecurityEvent(
        {
          eventType: 'SESSAO_REVOGADA_ADMIN',
          identifierHash: hashAuditIdentifier(parsed.data.targetUid),
          uid: parsed.data.targetUid,
          companyId: parsed.data.companyId ?? targetProfile?.companyId ?? null,
          ip: getClientIpAddress(req),
          reason: parsed.data.disabled ? 'USER_DISABLED_BY_ADMIN' : 'USER_REACTIVATED_BY_ADMIN',
        },
        runtime.auditEvents
      );

      res.json({
        ok: true,
        targetUid: parsed.data.targetUid,
        disabled: parsed.data.disabled,
        authUpdated,
        tokensRevoked,
      });
    }
  );

  targetApp.get(
    '/api/auth/security-events',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const callerProfile = req.callerProfile;
      if (!callerProfile?.active || callerProfile.role !== 'SUPERADMIN') {
        res.status(403).json({ error: 'Acesso exclusivo do Superadministrador.' });
        return;
      }
      res.json({ events: runtime.auditEvents.slice(0, 100) });
    }
  );

  targetApp.get(
    '/api/modules/permissions',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const callerProfile = req.callerProfile;
      if (!callerProfile || !callerProfile.active || callerProfile.accessDeleted) {
        res.status(403).json({ error: 'Conta sem perfil ativo autorizado.' });
        return;
      }

      const freshResult = await runtime.modulePermissionsCache.getOrFetch(
        () => fetchModulePermissionsRest(req.rawToken!, runtime.fetchImpl),
        { forceRefresh: true }
      );

      if (freshResult.status === 'OK') {
        res.json({ permissions: freshResult.permissions });
        return;
      }

      if (freshResult.status === 'NOT_FOUND') {
        if (callerProfile.role === 'SUPERADMIN') {
          res.json({ permissions: createDefaultModulePermissions(), bootstrap: true });
          return;
        }
        res.status(403).json({
          error: 'Configuração de permissões de módulos não inicializada.',
          code: 'MODULE_CONFIG_MISSING',
        });
        return;
      }

      res.status(503).json({
        error: 'Não foi possível obter a configuração de módulos no servidor.',
        code: 'MODULE_PERMISSIONS_UNAVAILABLE',
      });
    }
  );

  targetApp.post(
    '/api/modules/permissions/invalidate',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const callerProfile = req.callerProfile;
      if (
        !callerProfile ||
        !callerProfile.active ||
        callerProfile.accessDeleted ||
        callerProfile.role !== 'SUPERADMIN'
      ) {
        res
          .status(403)
          .json({ error: 'Apenas o Superadministrador pode gerir módulos da plataforma.' });
        return;
      }

      runtime.modulePermissionsCache.invalidate();

      const bodyIsPlainObject =
        Boolean(req.body) && typeof req.body === 'object' && !Array.isArray(req.body);
      const bodyKeys = bodyIsPlainObject ? Object.keys(req.body as Record<string, unknown>) : [];

      if (req.body !== undefined && !bodyIsPlainObject) {
        res.status(400).json({ error: 'Payload de invalidação de módulos inválido.' });
        return;
      }

      if (bodyKeys.length > 0) {
        const validation = validateStrictModulePermissionsPayload(req.body);
        if (!validation.valid) {
          res.status(400).json({ error: validation.error });
          return;
        }
        runtime.modulePermissionsCache.set(validation.normalized);
        res.json({ ok: true, invalidated: true, warmed: true });
        return;
      }

      res.json({ ok: true, invalidated: true, warmed: false });
    }
  );

  targetApp.post(
    '/api/biometrics/challenge',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const callerProfile = req.callerProfile;
      if (
        !callerProfile ||
        !callerProfile.active ||
        callerProfile.accessDeleted ||
        (callerProfile.role !== 'FUNCIONARIO' && callerProfile.role !== 'SUPERADMIN')
      ) {
        res.status(403).json({
          error: 'Sem permissão para iniciar verificação biométrica nesta conta.',
          code: 'ROLE_FORBIDDEN',
        });
        return;
      }

      const parsed = biometricChallengeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Finalidade de desafio biométrico inválida.' });
        return;
      }

      const decoded = req.decodedToken!;
      const now = Date.now();
      pruneExpiredChallenges(runtime.activeChallenges, now);

      const nonce = crypto.randomBytes(16).toString('hex');
      const challenge = crypto.randomBytes(32).toString('base64url');
      const rpId = resolveExpectedRpId(req);
      const exp = now + CHALLENGE_TTL_MS;

      runtime.activeChallenges.set(nonce, exp);
      const challengeToken = signChallengeToken({
        nonce,
        challenge,
        uid: decoded.uid,
        purpose: parsed.data.purpose,
        rpId,
        exp,
      });

      res.json({
        challenge,
        challengeToken,
        rpId,
        rpName: 'Ponto Digital',
        userIdB64: Buffer.from(decoded.uid, 'utf8').toString('base64url'),
        userEmail: decoded.email ?? '',
        userName: (decoded.name as string | undefined) || decoded.email || 'Colaborador',
      });
    }
  );

  targetApp.post(
    '/api/biometrics/verify-registration',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const callerProfile = req.callerProfile;
      if (
        !callerProfile ||
        !callerProfile.active ||
        callerProfile.accessDeleted ||
        (callerProfile.role !== 'FUNCIONARIO' && callerProfile.role !== 'SUPERADMIN')
      ) {
        res.status(403).json({
          error: 'Sem permissão para registar credencial biométrica nesta conta.',
          code: 'ROLE_FORBIDDEN',
        });
        return;
      }

      const parsed = verifyRegistrationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados de registo biométrico inválidos.' });
        return;
      }

      const decoded = req.decodedToken!;
      try {
        const payload = consumeAndVerifyChallengeToken(
          parsed.data.challengeToken,
          decoded.uid,
          'register',
          runtime.activeChallenges
        );
        validateClientDataJson(
          parsed.data.clientDataJSON,
          'webauthn.create',
          payload.challenge,
          payload.rpId
        );

        // Garante que a chave pública SPKI DER enviada é válida e suportada pelo Node crypto
        crypto.createPublicKey({
          key: Buffer.from(parsed.data.publicKeySpki, 'base64url'),
          format: 'der',
          type: 'spki',
        });

        if (parsed.data.authenticatorData) {
          const authData = Buffer.from(parsed.data.authenticatorData, 'base64url');
          if (authData.length < 37) {
            throw new Error('Dados do autenticador biométrico incompletos.');
          }
          const expectedRpHash = crypto.createHash('sha256').update(payload.rpId).digest();
          if (!crypto.timingSafeEqual(authData.subarray(0, 32), expectedRpHash)) {
            throw new Error('Identificador de domínio do autenticador inválido.');
          }
          if ((authData[32] & 0x01) !== 0x01) {
            throw new Error('Presença do utilizador não confirmada pelo dispositivo.');
          }
        }

        const credDocId = crypto
          .createHash('sha256')
          .update(parsed.data.credentialId)
          .digest('hex');

        res.json({
          verified: true,
          credDocId,
          credentialId: parsed.data.credentialId,
          publicKeySpki: parsed.data.publicKeySpki,
          algorithm: parsed.data.algorithm,
        });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error ? err.message : 'Falha na validação da credencial biométrica.',
        });
      }
    }
  );
}

interface StoredCompanyDoc {
  status: string;
  requireGpsOnClock: boolean;
  maxGpsAccuracyMeters: number;
  workplaceIds: string[];
  enabledModules?: CompanyModulePermissions | null;
}

interface StoredEmployeeContext {
  status: string;
  accessActive?: boolean;
  workplaceId: string | null;
  workplaceIds: string[];
}

interface StoredWorkplaceDoc {
  id: string;
  name: string;
  active: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
}

class GeofenceBlockedError extends Error {
  statusCode: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function calculateHaversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

function parseFirestoreNumber(field?: {
  integerValue?: string;
  doubleValue?: number;
}): number | null {
  if (!field) return null;
  if (typeof field.doubleValue === 'number') return field.doubleValue;
  if (typeof field.integerValue === 'string') {
    const parsed = Number(field.integerValue);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit
): Promise<globalThis.Response> {
  if (init.signal) {
    return fetchImpl(url, init);
  }
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(FIRESTORE_REST_TIMEOUT_MS)
      : undefined;
  return fetchImpl(url, signal ? { ...init, signal } : init);
}

async function fetchCompanyForGeofenceResult(
  companyId: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<RestDocResult<StoredCompanyDoc | null>> {
  const url = `${getFirestoreBaseUrl()}/companies/${encodeURIComponent(companyId)}`;

  try {
    const res = await fetchWithTimeout(fetchImpl, url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${userIdToken}` },
    });

    if (res.status === 404) {
      return { status: 'NOT_FOUND' };
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'FORBIDDEN' };
    }
    if (!res.ok) {
      return { status: 'ERROR', error: `HTTP ${res.status}` };
    }

    const docJson = (await res.json()) as {
      fields?: {
        status?: { stringValue?: string };
        requireGpsOnClock?: { booleanValue?: boolean };
        maxGpsAccuracyMeters?: { integerValue?: string; doubleValue?: number };
        workplaceIds?: { arrayValue?: { values?: { stringValue?: string }[] } };
        enabledModules?: FirestoreFieldMap[string];
      };
    };

    const fields = docJson.fields;
    if (!fields) {
      return { status: 'NOT_FOUND' };
    }

    const maxAcc = parseFirestoreNumber(fields.maxGpsAccuracyMeters) ?? 30;
    const rawWorkplaceIds = fields.workplaceIds?.arrayValue?.values ?? [];
    const workplaceIds = rawWorkplaceIds
      .map((v) => v.stringValue)
      .filter((v): v is string => typeof v === 'string' && /^[a-zA-Z0-9_\-]+$/.test(v));

    const enabledModulesFields = fields.enabledModules?.mapValue?.fields;
    const enabledModules = enabledModulesFields
      ? normalizeCompanyModulePermissions({
          administrador: extractBooleanMapFromFirestoreField(enabledModulesFields.administrador),
          funcionario: extractBooleanMapFromFirestoreField(enabledModulesFields.funcionario),
        })
      : null;

    return {
      status: 'OK',
      data: {
        status: fields.status?.stringValue ?? 'ATIVA',
        requireGpsOnClock: Boolean(fields.requireGpsOnClock?.booleanValue ?? true),
        maxGpsAccuracyMeters: Math.min(2000, Math.max(5, maxAcc)),
        workplaceIds,
        enabledModules,
      },
    };
  } catch (err) {
    return {
      status: 'ERROR',
      error: err instanceof Error ? err.message : 'COMPANY_FETCH_FAILED',
    };
  }
}

async function fetchCompanyForGeofence(
  companyId: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<StoredCompanyDoc> {
  const result = await fetchCompanyForGeofenceResult(companyId, userIdToken, fetchImpl);
  if (result.status === 'ERROR') {
    throw new GeofenceBlockedError(
      503,
      'COMPANY_UNAVAILABLE',
      'Não foi possível validar as regras de localização da empresa neste momento.'
    );
  }
  if (result.status !== 'OK' || !result.data) {
    throw new GeofenceBlockedError(
      403,
      'COMPANY_UNAVAILABLE',
      'Não foi possível validar as regras de localização da empresa.'
    );
  }
  return result.data;
}

async function fetchEmployeeForGeofenceResult(
  companyId: string,
  uid: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<RestDocResult<StoredEmployeeContext | null>> {
  const url = `${getFirestoreBaseUrl()}:runQuery`;

  try {
    const res = await fetchWithTimeout(fetchImpl, url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${userIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'employees' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'uid' },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
          limit: 5,
        },
      }),
    });

    if (res.status === 401 || res.status === 403) {
      return { status: 'FORBIDDEN' };
    }
    if (!res.ok) {
      return { status: 'ERROR', error: `HTTP ${res.status}` };
    }

    const rows = (await res.json()) as {
      document?: {
        fields?: {
          companyId?: { stringValue?: string };
          status?: { stringValue?: string };
          accessActive?: { booleanValue?: boolean };
          workplaceId?: { stringValue?: string; nullValue?: unknown };
          workplaceIds?: { arrayValue?: { values?: { stringValue?: string }[] } };
        };
      };
    }[];

    for (const row of rows) {
      const fields = row.document?.fields;
      if (fields && fields.companyId?.stringValue === companyId) {
        const wpId = fields.workplaceId?.stringValue;
        const validPrimary = wpId && /^[a-zA-Z0-9_\-]+$/.test(wpId) ? wpId : null;
        const rawIds = (fields.workplaceIds?.arrayValue?.values ?? [])
          .map((v) => v.stringValue)
          .filter((v): v is string => typeof v === 'string' && /^[a-zA-Z0-9_\-]+$/.test(v));
        const merged = Array.from(new Set([...rawIds, ...(validPrimary ? [validPrimary] : [])]));
        return {
          status: 'OK',
          data: {
            status: fields.status?.stringValue ?? 'ATIVO',
            accessActive:
              fields.accessActive?.booleanValue === undefined
                ? true
                : Boolean(fields.accessActive.booleanValue),
            workplaceId: validPrimary ?? merged[0] ?? null,
            workplaceIds: merged,
          },
        };
      }
    }

    return { status: 'NOT_FOUND' };
  } catch (err) {
    return {
      status: 'ERROR',
      error: err instanceof Error ? err.message : 'EMPLOYEE_FETCH_FAILED',
    };
  }
}

async function fetchEmployeeForGeofence(
  companyId: string,
  uid: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<StoredEmployeeContext | null> {
  const result = await fetchEmployeeForGeofenceResult(companyId, uid, userIdToken, fetchImpl);
  if (result.status === 'ERROR') {
    throw new GeofenceBlockedError(
      503,
      'EMPLOYEE_UNAVAILABLE',
      'Não foi possível validar a ficha de colaborador no servidor.'
    );
  }
  return result.status === 'OK' ? result.data : null;
}

async function fetchWorkplaceForGeofence(
  workplaceId: string,
  expectedCompanyId: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<StoredWorkplaceDoc | null> {
  const url = `${getFirestoreBaseUrl()}/workplaces/${encodeURIComponent(workplaceId)}`;

  const res = await fetchWithTimeout(fetchImpl, url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${userIdToken}` },
  });

  if (!res.ok) {
    return null;
  }

  const docJson = (await res.json()) as {
    fields?: {
      companyId?: { stringValue?: string };
      name?: { stringValue?: string };
      active?: { booleanValue?: boolean };
      latitude?: { integerValue?: string; doubleValue?: number };
      longitude?: { integerValue?: string; doubleValue?: number };
      radiusMeters?: { integerValue?: string; doubleValue?: number };
    };
  };

  const fields = docJson.fields;
  if (!fields || fields.companyId?.stringValue !== expectedCompanyId) {
    return null;
  }

  const rawRadius = parseFirestoreNumber(fields.radiusMeters);
  const radius = rawRadius ?? 150;
  return {
    id: workplaceId,
    name: fields.name?.stringValue ?? 'Local de trabalho',
    active: Boolean(fields.active?.booleanValue),
    latitude: parseFirestoreNumber(fields.latitude),
    longitude: parseFirestoreNumber(fields.longitude),
    radiusMeters: radius,
  };
}

type ServerTimeEntryType =
  'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'TRANSFERENCIA_OBRA' | 'SAIDA';

function pruneTimeEntryTrackingMaps(runtime: ServerRuntimeContext, nowMs = runtime.now()): void {
  for (const [k, v] of runtime.pendingPreparedPunches.entries()) {
    if (nowMs - v.recordedAtMs > 5 * 60_000) {
      runtime.pendingPreparedPunches.delete(k);
    }
  }
  if (runtime.recentConfirmedPunches.size > 300) {
    for (const [k, v] of runtime.recentConfirmedPunches.entries()) {
      if (nowMs - v.recordedAtMs > 5 * 60_000) {
        runtime.recentConfirmedPunches.delete(k);
      }
    }
  }
  if (runtime.recentConfirmedGpsUsages.size > 500) {
    for (const [k, list] of runtime.recentConfirmedGpsUsages.entries()) {
      const fresh = list.filter((item) => {
        if (!item.capturedAtIso) return false;
        const ms = Date.parse(item.capturedAtIso);
        return Number.isFinite(ms) && nowMs - ms <= 10 * 60_000;
      });
      if (fresh.length === 0) {
        runtime.recentConfirmedGpsUsages.delete(k);
      } else {
        runtime.recentConfirmedGpsUsages.set(k, fresh);
      }
    }
  }
}

function findPendingPreparedPunch(
  runtime: ServerRuntimeContext,
  companyId: string,
  employeeUid: string,
  clientRequestId?: string,
  integrityHash?: string
): PendingPreparedPunch | null {
  if (clientRequestId) {
    const directKey = `${companyId}:${employeeUid}:${clientRequestId}`;
    const direct = runtime.pendingPreparedPunches.get(directKey);
    if (direct && (!integrityHash || direct.integrityHash === integrityHash)) {
      return direct;
    }
  }
  if (integrityHash) {
    const hashKey = `${companyId}:${employeeUid}:${integrityHash}`;
    const directByHash = runtime.pendingPreparedPunches.get(hashKey);
    if (directByHash) {
      return directByHash;
    }
    for (const candidate of runtime.pendingPreparedPunches.values()) {
      if (
        candidate.companyId === companyId &&
        candidate.employeeUid === employeeUid &&
        candidate.integrityHash === integrityHash
      ) {
        return candidate;
      }
    }
  }
  return null;
}

function commitConfirmedPunch(
  runtime: ServerRuntimeContext,
  confirmed: {
    companyId: string;
    employeeUid: string;
    type: ServerTimeEntryType;
    recordedAtIso: string;
    recordedAtMs: number;
    lisbonDateKey: string;
    clientRequestId?: string;
    integrityHash?: string;
    workplaceId: string | null;
    workplaceName: string | null;
    gpsCapturedAtIso: string | null;
    rawGpsCapturedAtIso: string | null;
    latitude: number | null;
    longitude: number | null;
  }
): void {
  const punchDedupeKey = `${confirmed.companyId}:${confirmed.employeeUid}`;
  runtime.recentConfirmedPunches.set(punchDedupeKey, {
    type: confirmed.type,
    recordedAtIso: confirmed.recordedAtIso,
    recordedAtMs: confirmed.recordedAtMs,
    lisbonDateKey: confirmed.lisbonDateKey,
    clientRequestId: confirmed.clientRequestId,
    integrityHash: confirmed.integrityHash,
    workplaceId: confirmed.workplaceId,
    workplaceName: confirmed.workplaceName,
  });

  if (confirmed.gpsCapturedAtIso && confirmed.latitude !== null && confirmed.longitude !== null) {
    const existingUsages = runtime.recentConfirmedGpsUsages.get(punchDedupeKey) ?? [];
    runtime.recentConfirmedGpsUsages.set(
      punchDedupeKey,
      [
        ...existingUsages,
        {
          capturedAtIso: confirmed.gpsCapturedAtIso,
          rawCapturedAtIso: confirmed.rawGpsCapturedAtIso ?? confirmed.gpsCapturedAtIso,
          latitude: confirmed.latitude,
          longitude: confirmed.longitude,
        },
      ].slice(-20)
    );
  }

  if (PUSH_REMINDERS_FEATURE_ENABLED) {
    markTrackedPunchCompleted(
      confirmed.companyId,
      confirmed.employeeUid,
      confirmed.type,
      confirmed.recordedAtIso
    );
  }
}

function getAllowedNextServerEntryTypes(
  lastType: ServerTimeEntryType | null
): ServerTimeEntryType[] {
  switch (lastType) {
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

function formatServerEntryTypeLabel(type: ServerTimeEntryType): string {
  switch (type) {
    case 'ENTRADA':
      return 'Entrada';
    case 'PAUSA_INICIO':
      return 'Início do intervalo';
    case 'PAUSA_FIM':
      return 'Fim do intervalo';
    case 'TRANSFERENCIA_OBRA':
      return 'Transferência de obra';
    case 'SAIDA':
      return 'Saída';
  }
}

async function fetchLatestTodayEntryRest(
  companyId: string,
  employeeUid: string,
  lisbonDateKey: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  type: ServerTimeEntryType;
  recordedAtIso: string;
  workplaceId: string | null;
  workplaceName: string | null;
  gpsCapturedAtIso: string | null;
  latitude: number | null;
  longitude: number | null;
} | null> {
  const docs = await runFirestoreQueryRest(
    {
      from: [{ collectionId: 'timeEntries' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'employeeUid' },
          op: 'EQUAL',
          value: { stringValue: employeeUid },
        },
      },
      limit: 100,
    },
    userIdToken,
    fetchImpl
  );

  let latest: {
    type: ServerTimeEntryType;
    recordedAtIso: string;
    workplaceId: string | null;
    workplaceName: string | null;
    gpsCapturedAtIso: string | null;
    latitude: number | null;
    longitude: number | null;
  } | null = null;
  for (const d of docs) {
    if (d.fields.companyId?.stringValue !== companyId) continue;
    const iso = d.fields.recordedAtIso?.stringValue ?? '';
    const entryType = d.fields.type?.stringValue as ServerTimeEntryType | undefined;
    if (!iso || !entryType) continue;
    if (
      entryType !== 'ENTRADA' &&
      entryType !== 'PAUSA_INICIO' &&
      entryType !== 'PAUSA_FIM' &&
      entryType !== 'TRANSFERENCIA_OBRA' &&
      entryType !== 'SAIDA'
    ) {
      continue;
    }
    if (getLisbonDateKeyFromIso(iso) !== lisbonDateKey) continue;
    if (!latest || iso.localeCompare(latest.recordedAtIso) > 0) {
      latest = {
        type: entryType,
        recordedAtIso: iso,
        workplaceId: d.fields.workplaceId?.stringValue ?? null,
        workplaceName: d.fields.workplaceName?.stringValue ?? null,
        gpsCapturedAtIso: d.fields.gpsCapturedAtIso?.stringValue ?? null,
        latitude: parseFirestoreNumber(d.fields.latitude),
        longitude: parseFirestoreNumber(d.fields.longitude),
      };
    }
  }
  return latest;
}

const prepareTimesheetSnapshotSchema = z.object({
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\\-]+$/),
  period: z.string().trim().min(1).max(40),
  employeeUid: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\\-]+$/),
  targetStatus: z.enum(['ABERTO', 'FECHADO']),
});

const prepareReportSchema = z.object({
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\\-]+$/),
  title: z.string().trim().min(1).max(140),
  periodLabel: z.string().trim().min(1).max(40),
});

const prepareTimeEntrySchema = z.object({
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/),
  type: z.enum(['ENTRADA', 'PAUSA_INICIO', 'PAUSA_FIM', 'TRANSFERENCIA_OBRA', 'SAIDA']),
  source: z.enum(['PWA', 'PAINEL']).default('PWA'),
  targetWorkplaceId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .nullable()
    .optional(),
  clientRequestId: z
    .string()
    .min(8)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .optional(),
  isImpersonating: z.boolean().optional(),
  impersonatedEmployeeUid: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .nullable()
    .optional(),
  gps: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyMeters: z.number().min(0).max(100000),
      capturedAtIso: z.string().min(10).max(40).optional(),
      clientNowIso: z.string().min(10).max(40).optional(),
    })
    .optional(),
  biometricProof: z
    .object({
      credDocId: z.string().regex(/^[a-f0-9]{64}$/),
      challengeToken: z.string().min(10).max(2048),
      clientDataJSON: z.string().min(10).max(4096),
      authenticatorData: z.string().min(32).max(2048),
      signature: z.string().min(16).max(1024),
    })
    .optional(),
});

const confirmOrCancelTimeEntrySchema = z.object({
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/),
  clientRequestId: z
    .string()
    .min(8)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .optional(),
  integrityHash: z
    .string()
    .min(8)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .optional(),
  timeEntryId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .optional(),
});

async function fetchConfirmedTimeEntryRest(
  timeEntryId: string,
  expectedCompanyId: string,
  expectedEmployeeUid: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  type: ServerTimeEntryType;
  recordedAtIso: string;
  integrityHash: string;
  workplaceId: string | null;
  workplaceName: string | null;
  gpsCapturedAtIso: string | null;
  latitude: number | null;
  longitude: number | null;
} | null> {
  const url = `${getFirestoreBaseUrl()}/timeEntries/${encodeURIComponent(timeEntryId)}`;
  try {
    const res = await fetchWithTimeout(fetchImpl, url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${userIdToken}` },
    });
    if (!res.ok) return null;

    const docJson = (await res.json()) as {
      fields?: {
        companyId?: { stringValue?: string };
        employeeUid?: { stringValue?: string };
        type?: { stringValue?: string };
        recordedAtIso?: { stringValue?: string };
        integrityHash?: { stringValue?: string };
        workplaceId?: { stringValue?: string };
        workplaceName?: { stringValue?: string };
        gpsCapturedAtIso?: { stringValue?: string };
        latitude?: { integerValue?: string; doubleValue?: number };
        longitude?: { integerValue?: string; doubleValue?: number };
      };
    };

    const fields = docJson.fields;
    if (
      !fields ||
      fields.companyId?.stringValue !== expectedCompanyId ||
      fields.employeeUid?.stringValue !== expectedEmployeeUid
    ) {
      return null;
    }

    const entryType = fields.type?.stringValue as ServerTimeEntryType | undefined;
    const recordedAtIso = fields.recordedAtIso?.stringValue ?? '';
    const integrityHash = fields.integrityHash?.stringValue ?? '';
    if (
      !recordedAtIso ||
      !integrityHash ||
      (entryType !== 'ENTRADA' &&
        entryType !== 'PAUSA_INICIO' &&
        entryType !== 'PAUSA_FIM' &&
        entryType !== 'TRANSFERENCIA_OBRA' &&
        entryType !== 'SAIDA')
    ) {
      return null;
    }

    return {
      type: entryType,
      recordedAtIso,
      integrityHash,
      workplaceId: fields.workplaceId?.stringValue ?? null,
      workplaceName: fields.workplaceName?.stringValue ?? null,
      gpsCapturedAtIso: fields.gpsCapturedAtIso?.stringValue ?? null,
      latitude: parseFirestoreNumber(fields.latitude),
      longitude: parseFirestoreNumber(fields.longitude),
    };
  } catch {
    return null;
  }
}

// Prepara carimbo temporal autoritativo do servidor + validação de sequência + GPS de alta precisão + hash SHA-256
// Nota: A janela anti-duplicação (< 1 min), avanço de sequência e anti-replay GPS só são registados após confirmação efetiva em /api/time-entries/confirm.
function mountTimeEntryRoutes(
  targetApp: express.Express,
  requireFirebaseAuth: express.RequestHandler,
  runtime: ServerRuntimeContext
): void {
  targetApp.post(
    '/api/time-entries/prepare',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = prepareTimeEntrySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados de marcação inválidos.' });
        return;
      }

      const decoded = req.decodedToken!;
      const nowMs = runtime.now();
      const nowDate = new Date(nowMs);
      const recordedAtIso = nowDate.toISOString();
      const lisbonToday = getLisbonDateContext(nowDate);
      pruneTimeEntryTrackingMaps(runtime, nowMs);

      let verificationMethod: 'BIOMETRIA_WEBAUTHN' | 'SESSAO_PADRAO' = 'SESSAO_PADRAO';
      let biometricCredentialId: string | null = null;
      let biometricVerifiedAtIso: string | null = null;

      if (parsed.data.biometricProof) {
        const proof = parsed.data.biometricProof;
        try {
          const payload = consumeAndVerifyChallengeToken(
            proof.challengeToken,
            decoded.uid,
            'clock_in',
            runtime.activeChallenges
          );
          const storedCredential = await fetchVerifiedBiometricCredential(
            proof.credDocId,
            decoded.uid,
            parsed.data.companyId,
            req.rawToken!,
            runtime.fetchImpl
          );

          const clientDataBytes = validateClientDataJson(
            proof.clientDataJSON,
            'webauthn.get',
            payload.challenge,
            payload.rpId
          );

          const authData = Buffer.from(proof.authenticatorData, 'base64url');
          if (authData.length < 37) {
            throw new Error('Dados do autenticador biométrico inválidos.');
          }

          const expectedRpHash = crypto.createHash('sha256').update(payload.rpId).digest();
          if (!crypto.timingSafeEqual(authData.subarray(0, 32), expectedRpHash)) {
            throw new Error('Domínio da assinatura biométrica não corresponde ao servidor.');
          }

          // Exige User Present (0x01) e User Verified (0x04 -> Face ID / Touch ID / PIN biométrico)
          if ((authData[32] & 0x05) !== 0x05) {
            throw new Error(
              'A verificação biométrica do utilizador (Face ID / Touch ID) não foi confirmada.'
            );
          }

          const clientDataHash = crypto.createHash('sha256').update(clientDataBytes).digest();
          const signedBytes = Buffer.concat([authData, clientDataHash]);
          const publicKey = crypto.createPublicKey({
            key: Buffer.from(storedCredential.publicKeySpki, 'base64url'),
            format: 'der',
            type: 'spki',
          });
          const signatureBuf = Buffer.from(proof.signature, 'base64url');

          const signatureValid = crypto.verify('sha256', signedBytes, publicKey, signatureBuf);
          if (!signatureValid) {
            throw new Error('Assinatura biométrica inválida. Tente novamente.');
          }

          verificationMethod = 'BIOMETRIA_WEBAUTHN';
          biometricCredentialId = proof.credDocId;
          biometricVerifiedAtIso = recordedAtIso;
        } catch (err) {
          res.status(401).json({
            error:
              err instanceof Error
                ? err.message
                : 'Falha na autenticação biométrica. A marcação não foi registada.',
          });
          return;
        }
      }

      // Validação autoritativa de sequência diária, anti-duplicação (apenas após batida registada), GPS e geofencing
      let gpsStatus: 'VALIDADO_PERIMETRO' | 'CAPTURADO' | 'DISPENSA_GPS' | 'INDISPONIVEL' =
        'DISPENSA_GPS';
      let geofenceStatus: 'DENTRO_PERIMETRO' | 'FORA_PERIMETRO' | 'SEM_PERIMETRO_ATIVO' =
        'SEM_PERIMETRO_ATIVO';
      let latitude: number | null = null;
      let longitude: number | null = null;
      let accuracyMeters: number | null = null;
      let gpsCapturedAtIso: string | null = null;
      let rawGpsCapturedAtIso: string | null = null;

      let workplaceId: string | null = null;
      let workplaceName: string | null = null;
      let previousWorkplaceId: string | null = null;
      let previousWorkplaceName: string | null = null;
      let distanceMeters: number | null = null;
      let geofenceRadiusMeters: number | null = null;

      const punchDedupeKey = `${parsed.data.companyId}:${decoded.uid}`;

      try {
        const sameCompanyAsProfile = req.callerProfile?.companyId === parsed.data.companyId;
        const [callerProfile, companyDoc, employeeCtx, latestTodayEntry] = await Promise.all([
          req.callerProfile
            ? Promise.resolve(req.callerProfile)
            : fetchUserProfileRest(decoded.uid, req.rawToken!, runtime.fetchImpl).then((r) =>
                r.status === 'OK' ? r.data : null
              ),
          sameCompanyAsProfile && req.callerCompany
            ? Promise.resolve(req.callerCompany)
            : fetchCompanyForGeofence(parsed.data.companyId, req.rawToken!, runtime.fetchImpl),
          sameCompanyAsProfile && req.callerEmployee !== undefined
            ? Promise.resolve(req.callerEmployee)
            : fetchEmployeeForGeofence(
                parsed.data.companyId,
                decoded.uid,
                req.rawToken!,
                runtime.fetchImpl
              ),
          fetchLatestTodayEntryRest(
            parsed.data.companyId,
            decoded.uid,
            lisbonToday.dateKey,
            req.rawToken!,
            runtime.fetchImpl
          ),
        ]);

        const isImpersonationHeader =
          String(req.headers['x-lt7-impersonation'] ?? '').toLowerCase() === 'true';

        const tenantDecision = evaluatePunchSubmissionAuthority({
          callerProfile: callerProfile ? { uid: decoded.uid, ...callerProfile } : null,
          targetCompanyId: parsed.data.companyId,
          company: { id: parsed.data.companyId, status: companyDoc.status },
          isImpersonating: Boolean(parsed.data.isImpersonating || isImpersonationHeader),
          impersonatedEmployeeUid: parsed.data.impersonatedEmployeeUid ?? null,
        });
        if (!tenantDecision.allowed) {
          throw new GeofenceBlockedError(
            tenantDecision.statusCode,
            tenantDecision.code,
            tenantDecision.error ?? 'Acesso não autorizado para esta empresa.'
          );
        }

        if (employeeCtx && employeeCtx.status !== 'ATIVO') {
          throw new GeofenceBlockedError(
            403,
            'EMPLOYEE_INACTIVE',
            'A sua ficha de colaborador encontra-se inativa. Contacte o administrador.'
          );
        }

        // Impedir duplicação apenas quando a marcação anterior foi efetivamente registada e aceite no Firestore
        const recentConfirmed = runtime.recentConfirmedPunches.get(punchDedupeKey);
        if (recentConfirmed && recentConfirmed.lisbonDateKey === lisbonToday.dateKey) {
          if (
            parsed.data.clientRequestId &&
            recentConfirmed.clientRequestId === parsed.data.clientRequestId
          ) {
            throw new GeofenceBlockedError(
              409,
              'DUPLICATE_TIME_ENTRY',
              'Esta marcação já foi registada anteriormente. Atualize o ecrã antes de tentar novamente.'
            );
          }
          if (
            recentConfirmed.type === parsed.data.type &&
            nowMs - recentConfirmed.recordedAtMs < 60_000
          ) {
            throw new GeofenceBlockedError(
              409,
              'DUPLICATE_TIME_ENTRY',
              `Já foi registada uma marcação de "${formatServerEntryTypeLabel(parsed.data.type)}" há menos de 1 minuto.`
            );
          }
        }

        if (latestTodayEntry) {
          const latestMs = Date.parse(latestTodayEntry.recordedAtIso);
          if (
            latestTodayEntry.type === parsed.data.type &&
            Number.isFinite(latestMs) &&
            nowMs - latestMs < 60_000
          ) {
            throw new GeofenceBlockedError(
              409,
              'DUPLICATE_TIME_ENTRY',
              `Já existe uma marcação de "${formatServerEntryTypeLabel(parsed.data.type)}" registada há menos de 1 minuto.`
            );
          }
        }

        // Validar sequência lógica das marcações do dia (apenas com batidas confirmadas)
        let effectiveLastType: ServerTimeEntryType | null = latestTodayEntry?.type ?? null;
        let currentSessionWorkplaceId: string | null = latestTodayEntry?.workplaceId ?? null;
        let currentSessionWorkplaceName: string | null = latestTodayEntry?.workplaceName ?? null;

        if (
          recentConfirmed &&
          recentConfirmed.lisbonDateKey === lisbonToday.dateKey &&
          nowMs - recentConfirmed.recordedAtMs < 15_000 &&
          (!latestTodayEntry ||
            recentConfirmed.recordedAtIso.localeCompare(latestTodayEntry.recordedAtIso) > 0)
        ) {
          effectiveLastType = recentConfirmed.type;
          currentSessionWorkplaceId = recentConfirmed.workplaceId ?? currentSessionWorkplaceId;
          currentSessionWorkplaceName =
            recentConfirmed.workplaceName ?? currentSessionWorkplaceName;
        }

        const allowedNext = getAllowedNextServerEntryTypes(effectiveLastType);
        if (!allowedNext.includes(parsed.data.type)) {
          const allowedLabels = allowedNext.map(formatServerEntryTypeLabel).join(' ou ');
          throw new GeofenceBlockedError(
            409,
            'INVALID_PUNCH_SEQUENCE',
            `Sequência de ponto inválida para "${formatServerEntryTypeLabel(parsed.data.type)}". Próxima ação válida: ${allowedLabels}.`,
            {
              lastEntryType: effectiveLastType,
              allowedNextTypes: allowedNext,
            }
          );
        }

        const assignedWorkplaceIds = employeeCtx?.workplaceIds ?? [];
        const requestedTargetId = parsed.data.targetWorkplaceId ?? null;

        if (parsed.data.type === 'TRANSFERENCIA_OBRA') {
          if (!requestedTargetId) {
            throw new GeofenceBlockedError(
              400,
              'TARGET_WORKPLACE_REQUIRED',
              'Selecione a obra de destino para registar a transferência.'
            );
          }
          if (currentSessionWorkplaceId && currentSessionWorkplaceId === requestedTargetId) {
            throw new GeofenceBlockedError(
              409,
              'SAME_WORKPLACE_TRANSFER',
              `Já se encontra registado na obra "${currentSessionWorkplaceName ?? requestedTargetId}". Selecione uma obra diferente.`
            );
          }
          previousWorkplaceId = currentSessionWorkplaceId;
          previousWorkplaceName = currentSessionWorkplaceName;
        }

        if (
          requestedTargetId &&
          assignedWorkplaceIds.length > 0 &&
          !assignedWorkplaceIds.includes(requestedTargetId)
        ) {
          throw new GeofenceBlockedError(
            403,
            'WORKPLACE_NOT_ASSIGNED',
            'A obra selecionada não está atribuída à sua ficha de colaborador.'
          );
        }

        const previousUsages: PreviousGpsUsage[] = [
          ...(runtime.recentConfirmedGpsUsages.get(punchDedupeKey) ?? []),
          ...(latestTodayEntry?.gpsCapturedAtIso
            ? [
                {
                  capturedAtIso: latestTodayEntry.gpsCapturedAtIso,
                  latitude: latestTodayEntry.latitude,
                  longitude: latestTodayEntry.longitude,
                },
              ]
            : []),
        ];

        // Validação não bloqueante: GPS é informativo; previne apenas payloads manipulados/reutilizados em batidas já confirmadas
        const gpsValidation = validateSubmittedPunchGps({
          source: parsed.data.source,
          requireGps: false,
          gps: parsed.data.gps,
          maxAccuracyMeters: companyDoc.maxGpsAccuracyMeters,
          nowMs,
          previousUsages,
        });

        if (!gpsValidation.ok) {
          throw new GeofenceBlockedError(
            gpsValidation.statusCode,
            gpsValidation.code,
            gpsValidation.error
          );
        }

        if (gpsValidation.gps) {
          latitude = gpsValidation.gps.latitude;
          longitude = gpsValidation.gps.longitude;
          accuracyMeters = gpsValidation.gps.accuracyMeters;
          gpsCapturedAtIso = gpsValidation.gps.capturedAtIso;
          rawGpsCapturedAtIso =
            gpsValidation.gps.rawCapturedAtIso ?? gpsValidation.gps.capturedAtIso;
        }

        const candidateIds = requestedTargetId
          ? [requestedTargetId]
          : assignedWorkplaceIds.length > 0
            ? assignedWorkplaceIds
            : Array.from(new Set(companyDoc.workplaceIds));

        const fetchedWorkplaces = await Promise.all(
          candidateIds.map((id) =>
            fetchWorkplaceForGeofence(id, parsed.data.companyId, req.rawToken!, runtime.fetchImpl)
          )
        );

        const activeWorkplaces = fetchedWorkplaces.filter((wp): wp is StoredWorkplaceDoc =>
          Boolean(wp && wp.active)
        );

        if (requestedTargetId && activeWorkplaces.length === 0) {
          throw new GeofenceBlockedError(
            403,
            'WORKPLACE_UNAVAILABLE',
            'A obra de destino selecionada encontra-se inativa ou indisponível nesta empresa.'
          );
        }

        const activeGeofencedWorkplaces = activeWorkplaces.filter(
          (wp): wp is StoredWorkplaceDoc & { latitude: number; longitude: number } =>
            wp.latitude !== null &&
            wp.longitude !== null &&
            wp.radiusMeters >= 10 &&
            wp.radiusMeters <= 5000
        );

        if (gpsValidation.gps && latitude !== null && longitude !== null) {
          let bestInside: {
            wp: StoredWorkplaceDoc;
            distance: number;
            roundedDistance: number;
          } | null = null;
          for (const wp of activeGeofencedWorkplaces) {
            const dist = calculateHaversineMeters(latitude, longitude, wp.latitude, wp.longitude);
            const roundedDist = Math.round(dist);
            if (roundedDist <= wp.radiusMeters && (!bestInside || dist < bestInside.distance)) {
              bestInside = { wp, distance: dist, roundedDistance: roundedDist };
            }
          }

          if (bestInside) {
            gpsStatus = 'VALIDADO_PERIMETRO';
            geofenceStatus = 'DENTRO_PERIMETRO';
            workplaceId = bestInside.wp.id;
            workplaceName = bestInside.wp.name;
            distanceMeters = bestInside.roundedDistance;
            geofenceRadiusMeters = bestInside.wp.radiusMeters;
          } else {
            gpsStatus = 'CAPTURADO';
            geofenceStatus =
              activeGeofencedWorkplaces.length > 0 ? 'FORA_PERIMETRO' : 'SEM_PERIMETRO_ATIVO';
            if (requestedTargetId && activeWorkplaces[0]) {
              workplaceId = activeWorkplaces[0].id;
              workplaceName = activeWorkplaces[0].name;
            } else if (activeWorkplaces.length === 1) {
              workplaceId = activeWorkplaces[0].id;
              workplaceName = activeWorkplaces[0].name;
            }
          }
        } else {
          gpsStatus = parsed.data.source === 'PWA' ? 'INDISPONIVEL' : 'DISPENSA_GPS';
          geofenceStatus = 'SEM_PERIMETRO_ATIVO';
          if (requestedTargetId && activeWorkplaces[0]) {
            workplaceId = activeWorkplaces[0].id;
            workplaceName = activeWorkplaces[0].name;
          } else if (activeWorkplaces.length === 1) {
            workplaceId = activeWorkplaces[0].id;
            workplaceName = activeWorkplaces[0].name;
          }
        }
      } catch (err) {
        if (err instanceof GeofenceBlockedError) {
          res.status(err.statusCode).json({
            error: err.message,
            code: err.code,
            ...(err.details ?? {}),
          });
          return;
        }
        res.status(500).json({ error: 'Erro interno ao validar o registo de ponto.' });
        return;
      }

      const payloadToSign = [
        parsed.data.companyId,
        decoded.uid,
        parsed.data.type,
        parsed.data.source,
        recordedAtIso,
        gpsStatus,
        gpsCapturedAtIso ?? '',
        geofenceStatus,
        latitude ?? '',
        longitude ?? '',
        accuracyMeters ?? '',
        workplaceId ?? '',
        distanceMeters ?? '',
        verificationMethod,
        biometricCredentialId ?? '',
      ].join('|');

      const integrityHash = crypto.createHash('sha256').update(payloadToSign).digest('hex');
      const preparationKey = `${parsed.data.companyId}:${decoded.uid}:${parsed.data.clientRequestId ?? integrityHash}`;

      runtime.pendingPreparedPunches.set(preparationKey, {
        preparationKey,
        companyId: parsed.data.companyId,
        employeeUid: decoded.uid,
        type: parsed.data.type,
        recordedAtIso,
        recordedAtMs: nowMs,
        lisbonDateKey: lisbonToday.dateKey,
        clientRequestId: parsed.data.clientRequestId,
        integrityHash,
        workplaceId,
        workplaceName,
        gpsCapturedAtIso,
        rawGpsCapturedAtIso,
        latitude,
        longitude,
      });

      res.json({
        companyId: parsed.data.companyId,
        employeeUid: decoded.uid,
        type: parsed.data.type,
        source: parsed.data.source,
        recordedAtIso,
        gpsCapturedAtIso,
        dateKey: lisbonToday.dateKey,
        timezone: 'Europe/Lisbon',
        gpsStatus,
        geofenceStatus,
        latitude,
        longitude,
        accuracyMeters,
        workplaceId,
        workplaceName,
        previousWorkplaceId,
        previousWorkplaceName,
        distanceMeters,
        geofenceRadiusMeters,
        verificationMethod,
        biometricCredentialId,
        biometricVerifiedAtIso,
        integrityHash,
        allowedNextTypes: getAllowedNextServerEntryTypes(parsed.data.type),
      });
    }
  );

  // Confirma efetivamente que a marcação foi gravada e aceite no Firestore para ativar o intervalo de 1 minuto e avanço de sequência
  targetApp.post(
    '/api/time-entries/confirm',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = confirmOrCancelTimeEntrySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de confirmação inválidos.' });
        return;
      }

      const decoded = req.decodedToken!;
      const nowMs = runtime.now();
      pruneTimeEntryTrackingMaps(runtime, nowMs);

      const isImpersonationHeader =
        String(req.headers['x-lt7-impersonation'] ?? '').toLowerCase() === 'true';
      const tenantDecision = evaluatePunchSubmissionAuthority({
        callerProfile: req.callerProfile ? { uid: decoded.uid, ...req.callerProfile } : null,
        targetCompanyId: parsed.data.companyId,
        company: {
          id: parsed.data.companyId,
          status: req.callerCompany?.status ?? 'ATIVA',
        },
        isImpersonating: isImpersonationHeader,
        impersonatedEmployeeUid: null,
      });
      if (!tenantDecision.allowed) {
        res.status(tenantDecision.statusCode).json({
          error: tenantDecision.error ?? 'Acesso não autorizado para esta empresa.',
          code: tenantDecision.code,
        });
        return;
      }

      const pending = findPendingPreparedPunch(
        runtime,
        parsed.data.companyId,
        decoded.uid,
        parsed.data.clientRequestId,
        parsed.data.integrityHash
      );

      if (pending) {
        runtime.pendingPreparedPunches.delete(pending.preparationKey);
        commitConfirmedPunch(runtime, {
          companyId: pending.companyId,
          employeeUid: pending.employeeUid,
          type: pending.type,
          recordedAtIso: pending.recordedAtIso,
          recordedAtMs: Date.parse(pending.recordedAtIso) || pending.recordedAtMs,
          lisbonDateKey: pending.lisbonDateKey,
          clientRequestId: pending.clientRequestId,
          integrityHash: pending.integrityHash,
          workplaceId: pending.workplaceId,
          workplaceName: pending.workplaceName,
          gpsCapturedAtIso: pending.gpsCapturedAtIso,
          rawGpsCapturedAtIso: pending.rawGpsCapturedAtIso,
          latitude: pending.latitude,
          longitude: pending.longitude,
        });

        res.json({
          ok: true,
          confirmed: true,
          type: pending.type,
          recordedAtIso: pending.recordedAtIso,
        });
        return;
      }

      if (parsed.data.timeEntryId) {
        const persisted = await fetchConfirmedTimeEntryRest(
          parsed.data.timeEntryId,
          parsed.data.companyId,
          decoded.uid,
          req.rawToken!,
          runtime.fetchImpl
        );
        if (
          persisted &&
          (!parsed.data.integrityHash || persisted.integrityHash === parsed.data.integrityHash)
        ) {
          const persistedMs = Date.parse(persisted.recordedAtIso);
          commitConfirmedPunch(runtime, {
            companyId: parsed.data.companyId,
            employeeUid: decoded.uid,
            type: persisted.type,
            recordedAtIso: persisted.recordedAtIso,
            recordedAtMs: Number.isFinite(persistedMs) ? persistedMs : nowMs,
            lisbonDateKey: getLisbonDateKeyFromIso(persisted.recordedAtIso),
            clientRequestId: parsed.data.clientRequestId,
            integrityHash: persisted.integrityHash,
            workplaceId: persisted.workplaceId,
            workplaceName: persisted.workplaceName,
            gpsCapturedAtIso: persisted.gpsCapturedAtIso,
            rawGpsCapturedAtIso: persisted.gpsCapturedAtIso,
            latitude: persisted.latitude,
            longitude: persisted.longitude,
          });
          res.json({
            ok: true,
            confirmed: true,
            type: persisted.type,
            recordedAtIso: persisted.recordedAtIso,
          });
          return;
        }
      }

      res.json({
        ok: true,
        confirmed: false,
      });
    }
  );

  // Cancela uma preparação pendente caso a escrita no Firestore tenha falhado (não bloqueia novas tentativas)
  targetApp.post(
    '/api/time-entries/cancel',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const parsed = confirmOrCancelTimeEntrySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de cancelamento inválidos.' });
        return;
      }

      const decoded = req.decodedToken!;
      const pending = findPendingPreparedPunch(
        runtime,
        parsed.data.companyId,
        decoded.uid,
        parsed.data.clientRequestId,
        parsed.data.integrityHash
      );

      if (pending) {
        runtime.pendingPreparedPunches.delete(pending.preparationKey);
      }

      res.json({
        ok: true,
        cancelled: Boolean(pending),
      });
    }
  );
}

// --- Módulo de Notificações Push PWA (Web Push + Chaves VAPID + Lembretes Diários) ---

const VAPID_KEYS_FILE_PATH = path.resolve(process.cwd(), '.vapid-keys.json');
const REMINDERS_STATE_FILE_PATH = path.resolve(process.cwd(), '.push-reminders-state.json');

interface VapidRuntimeConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
  keySource: 'env' | 'local';
  configured: boolean;
  errorMessage: string | null;
}

function cleanOptionalEnv(value?: string): string {
  const trimmed = value?.trim() || '';
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'undefined' || lower === 'null' || trimmed.startsWith('MY_')) {
    return '';
  }
  return trimmed;
}

function normalizeVapidSubject(rawSubject?: string): string {
  const candidate = cleanOptionalEnv(rawSubject) || 'mailto:suporte@pontodigital.pt';
  if (/^(mailto:|https:\/\/)/i.test(candidate)) {
    return candidate;
  }
  return 'mailto:suporte@pontodigital.pt';
}

function isLikelyBase64UrlKey(value: string, minLen: number): boolean {
  return value.length >= minLen && /^[A-Za-z0-9\-_]+$/.test(value);
}

function loadOrInitializeVapidConfig(): VapidRuntimeConfig {
  const subject = normalizeVapidSubject(process.env.VAPID_SUBJECT);
  const envPublic = cleanOptionalEnv(process.env.VAPID_PUBLIC_KEY);
  const envPrivate = cleanOptionalEnv(process.env.VAPID_PRIVATE_KEY);

  if (envPublic || envPrivate) {
    if (!envPublic || !envPrivate) {
      if (isProd) {
        return {
          publicKey: '',
          privateKey: '',
          subject,
          keySource: 'env',
          configured: false,
          errorMessage:
            'Configuração VAPID incompleta: defina simultaneamente VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY no ambiente.',
        };
      }
      console.warn(
        '[Ponto Digital] Chaves VAPID parciais no ambiente de desenvolvimento; a usar fallback local.'
      );
    } else if (!isLikelyBase64UrlKey(envPublic, 40) || !isLikelyBase64UrlKey(envPrivate, 30)) {
      if (isProd) {
        return {
          publicKey: '',
          privateKey: '',
          subject,
          keySource: 'env',
          configured: false,
          errorMessage: 'As chaves VAPID configuradas não estão num formato Base64URL válido.',
        };
      }
      console.warn(
        '[Ponto Digital] Chaves VAPID inválidas no ambiente de desenvolvimento; a usar fallback local.'
      );
    } else {
      try {
        webpush.setVapidDetails(subject, envPublic, envPrivate);
        return {
          publicKey: envPublic,
          privateKey: envPrivate,
          subject,
          keySource: 'env',
          configured: true,
          errorMessage: null,
        };
      } catch (err) {
        if (isProd) {
          return {
            publicKey: '',
            privateKey: '',
            subject,
            keySource: 'env',
            configured: false,
            errorMessage:
              err instanceof Error
                ? `Chaves VAPID inválidas: ${err.message}`
                : 'Falha ao inicializar as chaves VAPID configuradas.',
          };
        }
        console.warn(
          '[Ponto Digital] Falha ao inicializar VAPID do ambiente em dev; a usar fallback local.'
        );
      }
    }
  }

  // Sem variáveis VAPID no ambiente: carrega ou cria par persistido localmente (fora do controlo de versões)
  try {
    if (fs.existsSync(VAPID_KEYS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(VAPID_KEYS_FILE_PATH, 'utf8')) as {
        publicKey?: string;
        privateKey?: string;
      };
      if (
        parsed.publicKey &&
        parsed.privateKey &&
        isLikelyBase64UrlKey(parsed.publicKey, 40) &&
        isLikelyBase64UrlKey(parsed.privateKey, 30)
      ) {
        webpush.setVapidDetails(subject, parsed.publicKey, parsed.privateKey);
        return {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          subject,
          keySource: 'local',
          configured: true,
          errorMessage: null,
        };
      }
    }
  } catch {
    // Regenera abaixo caso o ficheiro local esteja corrompido
  }

  const generated = webpush.generateVAPIDKeys();
  webpush.setVapidDetails(subject, generated.publicKey, generated.privateKey);
  try {
    fs.writeFileSync(
      VAPID_KEYS_FILE_PATH,
      JSON.stringify(
        {
          publicKey: generated.publicKey,
          privateKey: generated.privateKey,
          createdAtIso: new Date().toISOString(),
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
  } catch {
    // Em sistema de ficheiros só de leitura continua funcional em memória
  }

  return {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
    keySource: 'local',
    configured: true,
    errorMessage: null,
  };
}

const vapidConfig = loadOrInitializeVapidConfig();
const VAPID_PUBLIC_KEY = vapidConfig.publicKey;
const DEFAULT_REMINDER_DAYS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX'];

console.log(
  vapidConfig.configured
    ? `[Ponto Digital] Web Push VAPID ativo (origem: ${vapidConfig.keySource === 'env' ? 'variáveis de ambiente' : 'chave persistida local'})`
    : `[Ponto Digital] Web Push VAPID inativo: ${vapidConfig.errorMessage}`
);

interface StoredPushSubscriptionDoc {
  id: string;
  companyId: string;
  ownerUid: string;
  employeeName: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  vapidPublicKey: string;
  deviceLabel: string;
  enabled: boolean;
  dailyReminderEnabled: boolean;
  useAssignedSchedule: boolean;
  reminderEntradaTime: string | null;
  reminderSaidaTime: string | null;
  reminderDays: string[];
}

interface StoredScheduleDoc {
  id: string;
  companyId: string;
  name: string;
  startTime: string;
  endTime: string;
  workDays: string[];
  active: boolean;
}

interface StoredEmployeeFull {
  uid: string;
  companyId: string;
  fullName: string;
  scheduleId: string | null;
  status: string;
}

interface EffectiveReminderPlan {
  dailyReminderEnabled: boolean;
  mode: 'SHIFT_SCHEDULE' | 'CUSTOM_DAILY';
  scheduleName: string | null;
  entradaTime: string | null;
  saidaTime: string | null;
  workDays: string[];
  graceMinutes: number;
}

interface TrackedEmployeeReminder {
  companyId: string;
  companyName: string;
  employeeUid: string;
  employeeName: string;
  pushRemindersEnabled: boolean;
  dailyReminderEnabled: boolean;
  reminderMode: 'SHIFT_SCHEDULE' | 'CUSTOM_DAILY';
  graceMinutes: number;
  scheduleName: string | null;
  startTime: string | null;
  endTime: string | null;
  workDays: string[];
  lisbonDateKey: string;
  hasEntradaToday: boolean;
  hasSaidaToday: boolean;
  subscriptions: StoredPushSubscriptionDoc[];
  updatedAtMs: number;
}

const trackedEmployeeReminders = new Map<string, TrackedEmployeeReminder>();
const sentReminderDedupe = new Map<string, number>();

function loadPersistedRemindersState(): void {
  try {
    if (!fs.existsSync(REMINDERS_STATE_FILE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(REMINDERS_STATE_FILE_PATH, 'utf8')) as {
      tracked?: Array<[string, TrackedEmployeeReminder]>;
      sentDedupe?: Array<[string, number]>;
    };
    const nowMs = Date.now();
    if (Array.isArray(raw.tracked)) {
      for (const [k, v] of raw.tracked) {
        if (k && v && typeof v.companyId === 'string' && Array.isArray(v.subscriptions)) {
          trackedEmployeeReminders.set(k, v);
        }
      }
    }
    if (Array.isArray(raw.sentDedupe)) {
      for (const [k, ts] of raw.sentDedupe) {
        if (typeof k === 'string' && typeof ts === 'number' && nowMs - ts <= 48 * 60 * 60 * 1000) {
          sentReminderDedupe.set(k, ts);
        }
      }
    }
  } catch {
    // Ignora estado persistido inválido e reconstrói com novas sincronizações
  }
}

function persistRemindersState(): void {
  try {
    const tmpPath = `${REMINDERS_STATE_FILE_PATH}.tmp`;
    fs.writeFileSync(
      tmpPath,
      JSON.stringify({
        tracked: Array.from(trackedEmployeeReminders.entries()),
        sentDedupe: Array.from(sentReminderDedupe.entries()),
        savedAtIso: new Date().toISOString(),
      }),
      { mode: 0o600 }
    );
    fs.renameSync(tmpPath, REMINDERS_STATE_FILE_PATH);
  } catch {
    // Não interrompe pedidos em caso de falha de escrita em disco
  }
}

loadPersistedRemindersState();

const WEEKDAY_MAP: Record<string, string> = {
  Sun: 'DOM',
  Mon: 'SEG',
  Tue: 'TER',
  Wed: 'QUA',
  Thu: 'QUI',
  Fri: 'SEX',
  Sat: 'SAB',
};

function getLisbonDateContext(now = new Date()): {
  dateKey: string;
  dateDisplayPT: string;
  weekdayCode: string;
  minutesOfDay: number;
  timeHHMM: string;
} {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const partMap = new Map(parts.map((p) => [p.type, p.value]));
  const year = partMap.get('year') || '2026';
  const month = partMap.get('month') || '01';
  const day = partMap.get('day') || '01';
  const hourRaw = partMap.get('hour') || '00';
  const hourNum = Number(hourRaw) === 24 ? 0 : Number(hourRaw);
  const minuteNum = Number(partMap.get('minute') || '00');
  const weekdayShort = partMap.get('weekday') || 'Mon';

  const hourStr = String(hourNum).padStart(2, '0');
  const minStr = String(minuteNum).padStart(2, '0');

  return {
    dateKey: `${year}-${month}-${day}`,
    dateDisplayPT: `${day}/${month}/${year}`,
    weekdayCode: WEEKDAY_MAP[weekdayShort] || 'SEG',
    minutesOfDay: hourNum * 60 + minuteNum,
    timeHHMM: `${hourStr}:${minStr}`,
  };
}

function getLisbonDateKeyFromIso(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return getLisbonDateContext(parsed).dateKey;
}

function parseHHMMToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [hh, mm] = hhmm.split(':').map(Number);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function assertSafePushEndpoint(rawEndpoint: string): string {
  const url = new URL(rawEndpoint);
  if (url.protocol !== 'https:') {
    throw new Error('O endpoint de notificação Push deve utilizar HTTPS.');
  }

  const host = url.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Endpoint Push inválido ou não autorizado.');
  }

  return url.toString();
}

function getFirestoreBaseUrl(): string {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

interface FirestoreFieldMap {
  [key: string]: {
    stringValue?: string;
    booleanValue?: boolean;
    integerValue?: string;
    doubleValue?: number;
    nullValue?: unknown;
    arrayValue?: { values?: { stringValue?: string }[] };
    mapValue?: { fields?: FirestoreFieldMap };
  };
}

function extractBooleanMapFromFirestoreField(
  field: FirestoreFieldMap[string] | undefined
): Record<string, boolean> | undefined {
  const mapFields = field?.mapValue?.fields;
  if (!mapFields) return undefined;
  const result: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(mapFields)) {
    if (typeof v?.booleanValue === 'boolean') {
      result[k] = v.booleanValue;
    }
  }
  return result;
}

async function fetchModulePermissionsRest(
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<ModulePermissionsFetchResult> {
  try {
    const res = await fetchWithTimeout(
      fetchImpl,
      `${getFirestoreBaseUrl()}/modulePermissions/default`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${userIdToken}` },
      }
    );

    if (res.status === 404) {
      return { status: 'NOT_FOUND' };
    }
    if (!res.ok) {
      return { status: 'ERROR', error: `HTTP ${res.status}` };
    }

    const docJson = (await res.json()) as { fields?: FirestoreFieldMap };
    const fields = docJson.fields;
    if (!fields) {
      return { status: 'NOT_FOUND' };
    }

    const parsed = parsePersistedModulePermissions({
      superadmin: extractBooleanMapFromFirestoreField(fields.superadmin),
      administrador: extractBooleanMapFromFirestoreField(fields.administrador),
      funcionario: extractBooleanMapFromFirestoreField(fields.funcionario),
    });

    if (!parsed) {
      return { status: 'ERROR', error: 'INVALID_MODULE_CONFIG' };
    }

    return { status: 'OK', permissions: parsed };
  } catch (err) {
    return {
      status: 'ERROR',
      error: err instanceof Error ? err.message : 'MODULE_PERMISSIONS_FETCH_FAILED',
    };
  }
}

async function fetchUserSessionRest(
  uid: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<RestDocResult<StoredUserSessionState>> {
  try {
    const res = await fetchWithTimeout(
      fetchImpl,
      `${getFirestoreBaseUrl()}/userSessions/${encodeURIComponent(uid)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${userIdToken}` },
      }
    );
    if (res.status === 404) {
      return { status: 'NOT_FOUND' };
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'FORBIDDEN' };
    }
    if (!res.ok) {
      return { status: 'ERROR', error: `HTTP ${res.status}` };
    }
    const docJson = (await res.json()) as { fields?: FirestoreFieldMap };
    const fields = docJson.fields;
    if (!fields) {
      return { status: 'NOT_FOUND' };
    }

    const activeSessionId = fields.activeSessionId?.stringValue ?? '';
    const version = parseFirestoreNumber(fields.version) ?? 1;

    return {
      status: 'OK',
      data: {
        uid: fields.uid?.stringValue ?? uid,
        activeSessionId,
        version,
        deviceLabel: fields.deviceLabel?.stringValue ?? null,
        issuedAtIso: fields.issuedAtIso?.stringValue ?? null,
      },
    };
  } catch (err) {
    return {
      status: 'ERROR',
      error: err instanceof Error ? err.message : 'SESSION_FETCH_FAILED',
    };
  }
}

async function runFirestoreQueryRest(
  structuredQuery: Record<string, unknown>,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ name: string; fields: FirestoreFieldMap }[]> {
  const res = await fetchWithTimeout(fetchImpl, `${getFirestoreBaseUrl()}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${userIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    throw new Error(`Firestore runQuery falhou (HTTP ${res.status}).`);
  }

  const rows = (await res.json()) as {
    document?: { name?: string; fields?: FirestoreFieldMap };
  }[];

  const docs: { name: string; fields: FirestoreFieldMap }[] = [];
  for (const row of rows) {
    if (row.document?.name && row.document.fields) {
      docs.push({ name: row.document.name, fields: row.document.fields });
    }
  }
  return docs;
}

function extractDocIdFromName(docName: string): string {
  const parts = docName.split('/');
  return parts[parts.length - 1] || '';
}

async function fetchUserProfileRest(
  uid: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<RestDocResult<CallerUserProfile>> {
  try {
    const res = await fetchWithTimeout(
      fetchImpl,
      `${getFirestoreBaseUrl()}/users/${encodeURIComponent(uid)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${userIdToken}` },
      }
    );
    if (res.status === 404) {
      return { status: 'NOT_FOUND' };
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'FORBIDDEN' };
    }
    if (!res.ok) {
      return { status: 'ERROR', error: `HTTP ${res.status}` };
    }
    const docJson = (await res.json()) as { fields?: FirestoreFieldMap };
    const fields = docJson.fields;
    if (!fields) {
      return { status: 'NOT_FOUND' };
    }

    const rawAdminModulesMap = fields.adminModules?.mapValue?.fields;
    const parsedAdminModulesInput: Record<string, unknown> | null = rawAdminModulesMap
      ? Object.fromEntries(
          Object.entries(rawAdminModulesMap).map(([key, val]) => [key, val?.booleanValue])
        )
      : null;

    const rawEmployeeModulesMap = fields.employeeModules?.mapValue?.fields;
    const parsedEmployeeModulesInput: Record<string, unknown> | null = rawEmployeeModulesMap
      ? Object.fromEntries(
          Object.entries(rawEmployeeModulesMap).map(([key, val]) => [key, val?.booleanValue])
        )
      : null;

    return {
      status: 'OK',
      data: {
        role: fields.role?.stringValue ?? '',
        companyId: fields.companyId?.stringValue ?? null,
        active: Boolean(fields.active?.booleanValue),
        accessDeleted: Boolean(fields.accessDeleted?.booleanValue),
        authMode: fields.authMode?.stringValue ?? null,
        revokedAtIso: fields.revokedAtIso?.stringValue ?? null,
        adminModules: normalizeAdminModuleOverrides(parsedAdminModulesInput),
        employeeModules: normalizeEmployeeModuleOverrides(parsedEmployeeModulesInput),
        mobileOnly:
          fields.mobileOnly?.booleanValue === undefined
            ? true
            : Boolean(fields.mobileOnly.booleanValue),
      },
    };
  } catch (err) {
    return {
      status: 'ERROR',
      error: err instanceof Error ? err.message : 'PROFILE_FETCH_FAILED',
    };
  }
}

async function fetchCompanyPushConfigRest(
  companyId: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  name: string;
  status: string;
  pushRemindersEnabled: boolean;
  reminderGraceMinutes: number;
} | null> {
  const res = await fetchWithTimeout(
    fetchImpl,
    `${getFirestoreBaseUrl()}/companies/${encodeURIComponent(companyId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${userIdToken}` },
    }
  );
  if (!res.ok) return null;
  const docJson = (await res.json()) as { fields?: FirestoreFieldMap };
  const fields = docJson.fields;
  if (!fields) return null;

  const graceRaw = parseFirestoreNumber(fields.reminderGraceMinutes) ?? 15;
  return {
    name: fields.name?.stringValue ?? 'Ponto Digital',
    status: fields.status?.stringValue ?? 'ATIVA',
    pushRemindersEnabled:
      fields.pushRemindersEnabled?.booleanValue === undefined
        ? true
        : Boolean(fields.pushRemindersEnabled.booleanValue),
    reminderGraceMinutes: Math.min(120, Math.max(5, graceRaw)),
  };
}

async function fetchScheduleRest(
  scheduleId: string,
  expectedCompanyId: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<StoredScheduleDoc | null> {
  const res = await fetchWithTimeout(
    fetchImpl,
    `${getFirestoreBaseUrl()}/schedules/${encodeURIComponent(scheduleId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${userIdToken}` },
    }
  );
  if (!res.ok) return null;
  const docJson = (await res.json()) as { fields?: FirestoreFieldMap };
  const fields = docJson.fields;
  if (!fields || fields.companyId?.stringValue !== expectedCompanyId) return null;

  return {
    id: scheduleId,
    companyId: expectedCompanyId,
    name: fields.name?.stringValue ?? 'Horário',
    startTime: fields.startTime?.stringValue ?? '09:00',
    endTime: fields.endTime?.stringValue ?? '18:00',
    workDays: (fields.workDays?.arrayValue?.values ?? [])
      .map((v) => v.stringValue)
      .filter((v): v is string => Boolean(v)),
    active: Boolean(fields.active?.booleanValue ?? true),
  };
}

function parseHHMMOrFallback(
  val: string | undefined | null,
  fallback: string | null
): string | null {
  if (val && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(val)) return val;
  return fallback;
}

function parsePushSubscriptionDoc(
  name: string,
  fields: FirestoreFieldMap
): StoredPushSubscriptionDoc | null {
  const id = extractDocIdFromName(name);
  const companyId = fields.companyId?.stringValue;
  const ownerUid = fields.ownerUid?.stringValue;
  const endpoint = fields.endpoint?.stringValue;
  const p256dh = fields.p256dh?.stringValue;
  const auth = fields.auth?.stringValue;
  const vapidPublicKey = fields.vapidPublicKey?.stringValue;
  if (!id || !companyId || !ownerUid || !endpoint || !p256dh || !auth || !vapidPublicKey) {
    return null;
  }

  const rawDays = (fields.reminderDays?.arrayValue?.values ?? [])
    .map((v) => v.stringValue)
    .filter((v): v is string => Boolean(v && WEEKDAY_MAP_CODES.has(v)));

  return {
    id,
    companyId,
    ownerUid,
    employeeName: fields.employeeName?.stringValue ?? 'Colaborador',
    endpoint,
    p256dh,
    auth,
    vapidPublicKey,
    deviceLabel: fields.deviceLabel?.stringValue ?? 'Dispositivo PWA',
    enabled: Boolean(fields.enabled?.booleanValue ?? true),
    dailyReminderEnabled:
      fields.dailyReminderEnabled?.booleanValue === undefined
        ? true
        : Boolean(fields.dailyReminderEnabled.booleanValue),
    useAssignedSchedule:
      fields.useAssignedSchedule?.booleanValue === undefined
        ? true
        : Boolean(fields.useAssignedSchedule.booleanValue),
    reminderEntradaTime: parseHHMMOrFallback(fields.reminderEntradaTime?.stringValue, '09:00'),
    reminderSaidaTime: parseHHMMOrFallback(fields.reminderSaidaTime?.stringValue, '18:00'),
    reminderDays: rawDays.length > 0 ? rawDays : DEFAULT_REMINDER_DAYS,
  };
}

const WEEKDAY_MAP_CODES = new Set(['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB']);

function resolveEffectiveReminderPlan(
  schedule: StoredScheduleDoc | null,
  subs: StoredPushSubscriptionDoc[],
  companyGraceMinutes: number
): EffectiveReminderPlan {
  const primarySub = subs.find((s) => s.enabled) ?? subs[0] ?? null;
  const dailyReminderEnabled = primarySub ? primarySub.dailyReminderEnabled : true;
  const wantsAssigned = primarySub ? primarySub.useAssignedSchedule : true;

  if (wantsAssigned && schedule && schedule.active) {
    return {
      dailyReminderEnabled,
      mode: 'SHIFT_SCHEDULE',
      scheduleName: schedule.name,
      entradaTime: schedule.startTime,
      saidaTime: schedule.endTime,
      workDays: schedule.workDays.length > 0 ? schedule.workDays : DEFAULT_REMINDER_DAYS,
      graceMinutes: companyGraceMinutes,
    };
  }

  return {
    dailyReminderEnabled,
    mode: 'CUSTOM_DAILY',
    scheduleName: schedule?.active ? schedule.name : null,
    entradaTime: primarySub?.reminderEntradaTime ?? schedule?.startTime ?? '09:00',
    saidaTime: primarySub?.reminderSaidaTime ?? schedule?.endTime ?? '18:00',
    workDays:
      primarySub && primarySub.reminderDays.length > 0
        ? primarySub.reminderDays
        : schedule?.workDays.length
          ? schedule.workDays
          : DEFAULT_REMINDER_DAYS,
    // Em lembretes diários personalizados dispara na hora exata configurada pelo colaborador
    graceMinutes: primarySub ? 0 : companyGraceMinutes,
  };
}

async function sendWebPushToSubscription(
  sub: StoredPushSubscriptionDoc,
  payload: { title: string; body: string; url: string; tag: string }
): Promise<{ ok: boolean; expired: boolean }> {
  if (!vapidConfig.configured) {
    return { ok: false, expired: false };
  }

  try {
    const safeEndpoint = assertSafePushEndpoint(sub.endpoint);
    await webpush.sendNotification(
      {
        endpoint: safeEndpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify(payload),
      { TTL: 3600 }
    );
    return { ok: true, expired: false };
  } catch (err) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 0;
    const expired = statusCode === 404 || statusCode === 410;
    return { ok: false, expired };
  }
}

function markTrackedPunchCompleted(
  companyId: string,
  employeeUid: string,
  entryType: 'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'TRANSFERENCIA_OBRA' | 'SAIDA',
  recordedAtIso: string
): void {
  const key = `${companyId}:${employeeUid}`;
  const tracked = trackedEmployeeReminders.get(key);
  if (!tracked) return;

  const entryDateKey = getLisbonDateKeyFromIso(recordedAtIso);
  if (tracked.lisbonDateKey !== entryDateKey) {
    tracked.lisbonDateKey = entryDateKey;
    tracked.hasEntradaToday = false;
    tracked.hasSaidaToday = false;
  }

  if (entryType === 'ENTRADA') {
    tracked.hasEntradaToday = true;
  } else if (entryType === 'SAIDA') {
    tracked.hasSaidaToday = true;
  }
  tracked.updatedAtMs = Date.now();
  persistRemindersState();
}

function evaluateReminderDueType(params: {
  workDays: string[];
  startTime: string | null;
  endTime: string | null;
  graceMinutes: number;
  hasEntradaToday: boolean;
  hasSaidaToday: boolean;
  weekdayCode: string;
  minutesOfDay: number;
}): 'ENTRADA' | 'SAIDA' | null {
  if (!params.workDays.includes(params.weekdayCode)) return null;

  const startMin = parseHHMMToMinutes(params.startTime);
  const endMin = parseHHMMToMinutes(params.endTime);

  if (
    startMin !== null &&
    !params.hasEntradaToday &&
    params.minutesOfDay >= startMin + params.graceMinutes
  ) {
    return 'ENTRADA';
  }

  if (
    endMin !== null &&
    params.hasEntradaToday &&
    !params.hasSaidaToday &&
    params.minutesOfDay >= endMin + params.graceMinutes
  ) {
    return 'SAIDA';
  }

  return null;
}

async function dispatchTrackedReminderForEmployee(
  tracked: TrackedEmployeeReminder,
  dueType: 'ENTRADA' | 'SAIDA',
  lisbonCtx: ReturnType<typeof getLisbonDateContext>
): Promise<boolean> {
  if (!vapidConfig.configured) return false;
  const dedupeKey = `${tracked.companyId}:${tracked.employeeUid}:${lisbonCtx.dateKey}:${dueType}`;
  if (sentReminderDedupe.has(dedupeKey)) return false;

  const activeSubs = tracked.subscriptions.filter(
    (s) => s.enabled && s.dailyReminderEnabled && s.vapidPublicKey === VAPID_PUBLIC_KEY
  );
  if (activeSubs.length === 0) return false;

  const title =
    dueType === 'ENTRADA'
      ? `Lembrete de Entrada · ${tracked.companyName}`
      : `Lembrete de Saída · ${tracked.companyName}`;
  const body =
    dueType === 'ENTRADA'
      ? `Olá ${tracked.employeeName}, ainda não registou a sua entrada de hoje (${tracked.startTime ?? lisbonCtx.timeHHMM}). Toque para bater o ponto.`
      : `Olá ${tracked.employeeName}, falta registar a sua saída de hoje (${tracked.endTime ?? lisbonCtx.timeHHMM}). Toque para bater o ponto.`;

  let deliveredAny = false;
  const expiredIds = new Set<string>();
  for (const sub of activeSubs) {
    const result = await sendWebPushToSubscription(sub, {
      title,
      body,
      url: '/app/bater-ponto',
      tag: `ponto-${dueType.toLowerCase()}-${lisbonCtx.dateKey}`,
    });
    if (result.ok) {
      deliveredAny = true;
    } else if (result.expired) {
      expiredIds.add(sub.id);
    }
  }

  if (deliveredAny) {
    sentReminderDedupe.set(dedupeKey, Date.now());
  }

  if (expiredIds.size > 0) {
    tracked.subscriptions = tracked.subscriptions.filter((s) => !expiredIds.has(s.id));
  }

  if (deliveredAny || expiredIds.size > 0) {
    persistRemindersState();
  }

  return deliveredAny;
}

async function runTrackedReminderSweep(): Promise<void> {
  if (!vapidConfig.configured) return;

  const lisbonCtx = getLisbonDateContext();
  const nowMs = Date.now();
  let stateChanged = false;

  for (const [key, sentAt] of sentReminderDedupe.entries()) {
    if (nowMs - sentAt > 48 * 60 * 60 * 1000) {
      sentReminderDedupe.delete(key);
      stateChanged = true;
    }
  }

  for (const tracked of trackedEmployeeReminders.values()) {
    if (!tracked.pushRemindersEnabled || !tracked.dailyReminderEnabled) continue;
    if (tracked.lisbonDateKey !== lisbonCtx.dateKey) {
      tracked.lisbonDateKey = lisbonCtx.dateKey;
      tracked.hasEntradaToday = false;
      tracked.hasSaidaToday = false;
      stateChanged = true;
    }

    const dueType = evaluateReminderDueType({
      workDays: tracked.workDays,
      startTime: tracked.startTime,
      endTime: tracked.endTime,
      graceMinutes: tracked.graceMinutes,
      hasEntradaToday: tracked.hasEntradaToday,
      hasSaidaToday: tracked.hasSaidaToday,
      weekdayCode: lisbonCtx.weekdayCode,
      minutesOfDay: lisbonCtx.minutesOfDay,
    });

    if (dueType) {
      await dispatchTrackedReminderForEmployee(tracked, dueType, lisbonCtx);
    }
  }

  if (stateChanged) {
    persistRemindersState();
  }
}

if (process.env.VITEST !== 'true' && process.env.NODE_ENV !== 'test') {
  const pushSweepTimer = setInterval(() => {
    if (!PUSH_REMINDERS_FEATURE_ENABLED) return;
    void runTrackedReminderSweep();
  }, 60_000);
  pushSweepTimer.unref?.();
}

const pushCompanySchema = z.object({
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/),
});

const dispatchCompanyRemindersSchema = z.object({
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/),
  dryRun: z.boolean().optional(),
  targetEmployeeUid: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .optional(),
  reminderType: z.enum(['ENTRADA', 'SAIDA']).optional(),
});

function mountPushRoutes(
  targetApp: express.Express,
  requireFirebaseAuth: express.RequestHandler,
  runtime: ServerRuntimeContext
): void {
  targetApp.get(
    '/api/push/vapid-public-key',
    requireFirebaseAuth,
    (_req: AuthenticatedRequest, res: Response) => {
      if (!vapidConfig.configured || !VAPID_PUBLIC_KEY) {
        res.status(503).json({
          error:
            vapidConfig.errorMessage ??
            'Serviço Web Push indisponível: chaves VAPID não configuradas no servidor.',
          configured: false,
        });
        return;
      }

      res.json({
        publicKey: VAPID_PUBLIC_KEY,
        configured: true,
        keySource: vapidConfig.keySource,
        subject: vapidConfig.subject,
      });
    }
  );

  targetApp.post(
    '/api/push/test',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!vapidConfig.configured || !VAPID_PUBLIC_KEY) {
        res.status(503).json({
          error:
            vapidConfig.errorMessage ??
            'Serviço Web Push indisponível: chaves VAPID não configuradas no servidor.',
        });
        return;
      }

      const parsed = pushCompanySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Identificador de empresa inválido.' });
        return;
      }

      const decoded = req.decodedToken!;
      const [callerProfile, companyInfo] = await Promise.all([
        req.callerProfile
          ? Promise.resolve(req.callerProfile)
          : fetchUserProfileRest(decoded.uid, req.rawToken!, runtime.fetchImpl).then((r) =>
              r.status === 'OK' ? r.data : null
            ),
        fetchCompanyPushConfigRest(parsed.data.companyId, req.rawToken!, runtime.fetchImpl),
      ]);

      const tenantDecision = evaluateTenantEndpointAccess({
        callerProfile: callerProfile ? { uid: decoded.uid, ...callerProfile } : null,
        targetCompanyId: parsed.data.companyId,
        company: companyInfo ? { id: parsed.data.companyId, status: companyInfo.status } : null,
        requirement: 'ANY_ACTIVE_MEMBER',
      });
      if (!tenantDecision.allowed) {
        res.status(tenantDecision.statusCode).json({ error: tenantDecision.error });
        return;
      }

      const subDocs = await runFirestoreQueryRest(
        {
          from: [{ collectionId: 'pushSubscriptions' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerUid' },
              op: 'EQUAL',
              value: { stringValue: decoded.uid },
            },
          },
          limit: 20,
        },
        req.rawToken!,
        runtime.fetchImpl
      );

      const subscriptions = subDocs
        .map((d) => parsePushSubscriptionDoc(d.name, d.fields))
        .filter((s): s is StoredPushSubscriptionDoc =>
          Boolean(s && s.enabled && s.companyId === parsed.data.companyId)
        );

      if (subscriptions.length === 0) {
        res.status(404).json({
          error: 'Nenhum dispositivo com notificações Push ativas encontrado para esta conta.',
        });
        return;
      }

      let sentCount = 0;
      let failedCount = 0;
      const sentSubDocIds: string[] = [];
      const expiredSubDocIds: string[] = [];

      for (const sub of subscriptions) {
        if (sub.vapidPublicKey !== VAPID_PUBLIC_KEY) {
          expiredSubDocIds.push(sub.id);
          failedCount += 1;
          continue;
        }

        const result = await sendWebPushToSubscription(sub, {
          title: 'Ponto Digital · Notificações Push ativas',
          body: 'Lembretes diários configurados. Receberá alertas neste dispositivo para bater o ponto.',
          url: '/app/bater-ponto',
          tag: 'ponto-digital-teste',
        });

        if (result.ok) {
          sentCount += 1;
          sentSubDocIds.push(sub.id);
        } else {
          failedCount += 1;
          if (result.expired) {
            expiredSubDocIds.push(sub.id);
          }
        }
      }

      res.json({
        sentCount,
        failedCount,
        sentSubDocIds,
        expiredSubDocIds,
      });
    }
  );

  targetApp.post(
    '/api/push/sync-reminder-state',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!PUSH_REMINDERS_FEATURE_ENABLED) {
        res.json({
          enabled: false,
          disabled: true,
          vapidConfigured: false,
          graceMinutes: 15,
          dailyReminderEnabled: false,
          reminderMode: 'SHIFT_SCHEDULE',
          hasAssignedSchedule: false,
          scheduleName: null,
          startTime: null,
          endTime: null,
          workDays: [],
          hasEntradaToday: false,
          hasSaidaToday: false,
          overdueType: null,
          subscriptionCount: 0,
          staleSubscriptionCount: 0,
        });
        return;
      }

      const parsed = pushCompanySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Identificador de empresa inválido.' });
        return;
      }

      const decoded = req.decodedToken!;
      const companyId = parsed.data.companyId;
      const lisbonCtx = getLisbonDateContext();

      const [companyInfo, empDocs, entryDocs, subDocs] = await Promise.all([
        fetchCompanyPushConfigRest(companyId, req.rawToken!, runtime.fetchImpl),
        runFirestoreQueryRest(
          {
            from: [{ collectionId: 'employees' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'uid' },
                op: 'EQUAL',
                value: { stringValue: decoded.uid },
              },
            },
            limit: 5,
          },
          req.rawToken!,
          runtime.fetchImpl
        ),
        runFirestoreQueryRest(
          {
            from: [{ collectionId: 'timeEntries' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'employeeUid' },
                op: 'EQUAL',
                value: { stringValue: decoded.uid },
              },
            },
            limit: 100,
          },
          req.rawToken!,
          runtime.fetchImpl
        ),
        runFirestoreQueryRest(
          {
            from: [{ collectionId: 'pushSubscriptions' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'ownerUid' },
                op: 'EQUAL',
                value: { stringValue: decoded.uid },
              },
            },
            limit: 20,
          },
          req.rawToken!,
          runtime.fetchImpl
        ),
      ]);

      if (!companyInfo || companyInfo.status === 'SUSPENSA') {
        res.status(403).json({ error: 'Empresa indisponível ou suspensa.' });
        return;
      }

      const matchingEmployee = empDocs.find((d) => d.fields.companyId?.stringValue === companyId);
      const employeeStatus = matchingEmployee?.fields.status?.stringValue ?? 'ATIVO';
      const employeeName =
        matchingEmployee?.fields.fullName?.stringValue ?? (decoded.name as string) ?? 'Colaborador';
      const scheduleId = matchingEmployee?.fields.scheduleId?.stringValue ?? null;

      const schedule =
        scheduleId && employeeStatus === 'ATIVO'
          ? await fetchScheduleRest(scheduleId, companyId, req.rawToken!, runtime.fetchImpl)
          : null;

      let hasEntradaToday = false;
      let hasSaidaToday = false;

      for (const entryDoc of entryDocs) {
        if (entryDoc.fields.companyId?.stringValue !== companyId) continue;
        const iso = entryDoc.fields.recordedAtIso?.stringValue ?? '';
        if (getLisbonDateKeyFromIso(iso) !== lisbonCtx.dateKey) continue;
        const type = entryDoc.fields.type?.stringValue;
        if (type === 'ENTRADA') hasEntradaToday = true;
        if (type === 'SAIDA') hasSaidaToday = true;
      }

      const subscriptions = subDocs
        .map((d) => parsePushSubscriptionDoc(d.name, d.fields))
        .filter((s): s is StoredPushSubscriptionDoc =>
          Boolean(s && s.enabled && s.companyId === companyId)
        );

      const activeMatchingSubs = vapidConfig.configured
        ? subscriptions.filter((s) => s.vapidPublicKey === VAPID_PUBLIC_KEY)
        : [];

      const effectivePlan = resolveEffectiveReminderPlan(
        schedule,
        activeMatchingSubs.length > 0 ? activeMatchingSubs : subscriptions,
        companyInfo.reminderGraceMinutes
      );

      const isTrackable = Boolean(
        vapidConfig.configured &&
        companyInfo.pushRemindersEnabled &&
        effectivePlan.dailyReminderEnabled &&
        employeeStatus === 'ATIVO' &&
        activeMatchingSubs.length > 0
      );

      const trackedKey = `${companyId}:${decoded.uid}`;
      if (isTrackable) {
        trackedEmployeeReminders.set(trackedKey, {
          companyId,
          companyName: companyInfo.name,
          employeeUid: decoded.uid,
          employeeName,
          pushRemindersEnabled: companyInfo.pushRemindersEnabled,
          dailyReminderEnabled: effectivePlan.dailyReminderEnabled,
          reminderMode: effectivePlan.mode,
          graceMinutes: effectivePlan.graceMinutes,
          scheduleName: effectivePlan.scheduleName,
          startTime: effectivePlan.entradaTime,
          endTime: effectivePlan.saidaTime,
          workDays: effectivePlan.workDays,
          lisbonDateKey: lisbonCtx.dateKey,
          hasEntradaToday,
          hasSaidaToday,
          subscriptions: activeMatchingSubs,
          updatedAtMs: Date.now(),
        });
      } else {
        trackedEmployeeReminders.delete(trackedKey);
      }
      persistRemindersState();

      const overdueType =
        companyInfo.pushRemindersEnabled &&
        effectivePlan.dailyReminderEnabled &&
        employeeStatus === 'ATIVO'
          ? evaluateReminderDueType({
              workDays: effectivePlan.workDays,
              startTime: effectivePlan.entradaTime,
              endTime: effectivePlan.saidaTime,
              graceMinutes: effectivePlan.graceMinutes,
              hasEntradaToday,
              hasSaidaToday,
              weekdayCode: lisbonCtx.weekdayCode,
              minutesOfDay: lisbonCtx.minutesOfDay,
            })
          : null;

      res.json({
        enabled: companyInfo.pushRemindersEnabled,
        vapidConfigured: vapidConfig.configured,
        vapidKeySource: vapidConfig.keySource,
        graceMinutes: companyInfo.reminderGraceMinutes,
        dailyReminderEnabled: effectivePlan.dailyReminderEnabled,
        reminderMode: effectivePlan.mode,
        hasAssignedSchedule: Boolean(schedule && schedule.active),
        scheduleName: schedule?.active ? schedule.name : null,
        startTime: effectivePlan.entradaTime,
        endTime: effectivePlan.saidaTime,
        workDays: effectivePlan.workDays,
        hasEntradaToday,
        hasSaidaToday,
        overdueType,
        subscriptionCount: activeMatchingSubs.length,
        staleSubscriptionCount: subscriptions.length - activeMatchingSubs.length,
      });
    }
  );

  targetApp.post(
    '/api/push/dispatch-company-reminders',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!PUSH_REMINDERS_FEATURE_ENABLED) {
        res.json({
          companyPushEnabled: false,
          disabled: true,
          vapidConfigured: false,
          activeDeviceCount: 0,
          graceMinutes: 15,
          lisbonTimeHHMM: getLisbonDateContext().timeHHMM,
          lisbonDatePT: getLisbonDateContext().dateDisplayPT,
          items: [],
          employeesNotified: 0,
          sentCount: 0,
          failedCount: 0,
          notifiedSubDocIds: [],
          expiredSubDocIds: [],
        });
        return;
      }

      const parsed = dispatchCompanyRemindersSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de envio de lembretes inválidos.' });
        return;
      }

      const decoded = req.decodedToken!;
      const { companyId, dryRun = false, targetEmployeeUid, reminderType } = parsed.data;

      const callerProfile = req.callerProfile
        ? req.callerProfile
        : await fetchUserProfileRest(decoded.uid, req.rawToken!, runtime.fetchImpl).then((r) =>
            r.status === 'OK' ? r.data : null
          );
      const isSuperadminCaller = callerProfile?.active && callerProfile.role === 'SUPERADMIN';
      const isCompanyAdminCaller =
        callerProfile?.active &&
        callerProfile.role === 'ADMINISTRADOR' &&
        callerProfile.companyId === companyId;

      if (!isSuperadminCaller && !isCompanyAdminCaller) {
        res.status(403).json({
          error:
            'Apenas administradores ativos da empresa ou superadministradores podem gerir lembretes Push.',
        });
        return;
      }

      if (!dryRun && (!vapidConfig.configured || !VAPID_PUBLIC_KEY)) {
        res.status(503).json({
          error:
            vapidConfig.errorMessage ??
            'Serviço Web Push indisponível: chaves VAPID não configuradas no servidor.',
        });
        return;
      }

      const companyInfo = await fetchCompanyPushConfigRest(
        companyId,
        req.rawToken!,
        runtime.fetchImpl
      );
      if (!companyInfo || companyInfo.status === 'SUSPENSA') {
        res.status(403).json({ error: 'Empresa indisponível ou suspensa.' });
        return;
      }

      const lisbonCtx = getLisbonDateContext();

      const scopeFilter = {
        fieldFilter: {
          field: { fieldPath: 'companyId' },
          op: 'EQUAL',
          value: { stringValue: companyId },
        },
      };

      const [empDocs, schedDocs, entryDocs, subDocs] = await Promise.all([
        runFirestoreQueryRest(
          { from: [{ collectionId: 'employees' }], where: scopeFilter, limit: 300 },
          req.rawToken!,
          runtime.fetchImpl
        ),
        runFirestoreQueryRest(
          { from: [{ collectionId: 'schedules' }], where: scopeFilter, limit: 100 },
          req.rawToken!,
          runtime.fetchImpl
        ),
        runFirestoreQueryRest(
          { from: [{ collectionId: 'timeEntries' }], where: scopeFilter, limit: 1000 },
          req.rawToken!,
          runtime.fetchImpl
        ),
        runFirestoreQueryRest(
          { from: [{ collectionId: 'pushSubscriptions' }], where: scopeFilter, limit: 500 },
          req.rawToken!,
          runtime.fetchImpl
        ),
      ]);

      const schedulesById = new Map<string, StoredScheduleDoc>();
      for (const sDoc of schedDocs) {
        if (sDoc.fields.companyId?.stringValue !== companyId) continue;
        const id = extractDocIdFromName(sDoc.name);
        schedulesById.set(id, {
          id,
          companyId,
          name: sDoc.fields.name?.stringValue ?? 'Horário',
          startTime: sDoc.fields.startTime?.stringValue ?? '09:00',
          endTime: sDoc.fields.endTime?.stringValue ?? '18:00',
          workDays: (sDoc.fields.workDays?.arrayValue?.values ?? [])
            .map((v) => v.stringValue)
            .filter((v): v is string => Boolean(v)),
          active: Boolean(sDoc.fields.active?.booleanValue ?? true),
        });
      }

      const todayPunchesByUid = new Map<string, { entrada: boolean; saida: boolean }>();
      for (const eDoc of entryDocs) {
        if (eDoc.fields.companyId?.stringValue !== companyId) continue;
        const iso = eDoc.fields.recordedAtIso?.stringValue ?? '';
        if (getLisbonDateKeyFromIso(iso) !== lisbonCtx.dateKey) continue;
        const empUid = eDoc.fields.employeeUid?.stringValue ?? '';
        if (!empUid) continue;

        const curr = todayPunchesByUid.get(empUid) ?? { entrada: false, saida: false };
        const type = eDoc.fields.type?.stringValue;
        if (type === 'ENTRADA') curr.entrada = true;
        if (type === 'SAIDA') curr.saida = true;
        todayPunchesByUid.set(empUid, curr);
      }

      const subsByUid = new Map<string, StoredPushSubscriptionDoc[]>();
      for (const subDoc of subDocs) {
        const parsedSub = parsePushSubscriptionDoc(subDoc.name, subDoc.fields);
        if (!parsedSub || parsedSub.companyId !== companyId || !parsedSub.enabled) continue;
        const list = subsByUid.get(parsedSub.ownerUid) ?? [];
        list.push(parsedSub);
        subsByUid.set(parsedSub.ownerUid, list);
      }

      const activeEmployees: StoredEmployeeFull[] = [];
      const seenEmployeeUids = new Set<string>();
      for (const empDoc of empDocs) {
        if (empDoc.fields.companyId?.stringValue !== companyId) continue;
        const uid = empDoc.fields.uid?.stringValue ?? '';
        const status = empDoc.fields.status?.stringValue ?? '';
        if (!uid || uid.startsWith('pendente-') || status !== 'ATIVO') continue;
        seenEmployeeUids.add(uid);
        activeEmployees.push({
          uid,
          companyId,
          fullName: empDoc.fields.fullName?.stringValue ?? 'Colaborador',
          scheduleId: empDoc.fields.scheduleId?.stringValue ?? null,
          status,
        });
      }

      // Inclui também colaboradores/contas com subscrição Push ativa que não estejam na tabela employees (ex.: Superadmin em teste)
      for (const [subUid, list] of subsByUid.entries()) {
        if (seenEmployeeUids.has(subUid) || list.length === 0) continue;
        activeEmployees.push({
          uid: subUid,
          companyId,
          fullName: list[0].employeeName,
          scheduleId: null,
          status: 'ATIVO',
        });
      }

      interface OverdueReminderItem {
        employeeUid: string;
        employeeName: string;
        scheduleName: string | null;
        startTime: string | null;
        endTime: string | null;
        missingType: 'ENTRADA' | 'SAIDA';
        subscriptionCount: number;
        alreadyNotifiedToday: boolean;
      }

      const items: OverdueReminderItem[] = [];
      let sentCount = 0;
      let failedCount = 0;
      let employeesNotified = 0;
      const expiredSubDocIds: string[] = [];
      const notifiedSubDocIds: string[] = [];

      for (const emp of activeEmployees) {
        const schedule = emp.scheduleId ? (schedulesById.get(emp.scheduleId) ?? null) : null;
        const punches = todayPunchesByUid.get(emp.uid) ?? { entrada: false, saida: false };
        const allEmpSubs = subsByUid.get(emp.uid) ?? [];
        const empSubs = vapidConfig.configured
          ? allEmpSubs.filter((s) => s.vapidPublicKey === VAPID_PUBLIC_KEY)
          : [];

        const effectivePlan = resolveEffectiveReminderPlan(
          schedule,
          empSubs.length > 0 ? empSubs : allEmpSubs,
          companyInfo.reminderGraceMinutes
        );

        // Hidrata o estado em segundo plano para todos os colaboradores da empresa com PWA Push ativa
        const trackedKey = `${companyId}:${emp.uid}`;
        if (
          vapidConfig.configured &&
          companyInfo.pushRemindersEnabled &&
          effectivePlan.dailyReminderEnabled &&
          empSubs.length > 0
        ) {
          trackedEmployeeReminders.set(trackedKey, {
            companyId,
            companyName: companyInfo.name,
            employeeUid: emp.uid,
            employeeName: emp.fullName,
            pushRemindersEnabled: companyInfo.pushRemindersEnabled,
            dailyReminderEnabled: effectivePlan.dailyReminderEnabled,
            reminderMode: effectivePlan.mode,
            graceMinutes: effectivePlan.graceMinutes,
            scheduleName: effectivePlan.scheduleName,
            startTime: effectivePlan.entradaTime,
            endTime: effectivePlan.saidaTime,
            workDays: effectivePlan.workDays,
            lisbonDateKey: lisbonCtx.dateKey,
            hasEntradaToday: punches.entrada,
            hasSaidaToday: punches.saida,
            subscriptions: empSubs,
            updatedAtMs: Date.now(),
          });
        }

        if (targetEmployeeUid && emp.uid !== targetEmployeeUid) continue;

        let missingType: 'ENTRADA' | 'SAIDA' | null = null;
        if (targetEmployeeUid) {
          if (reminderType) {
            missingType = reminderType;
          } else {
            missingType = !punches.entrada ? 'ENTRADA' : !punches.saida ? 'SAIDA' : null;
          }
        } else if ((schedule && schedule.active) || empSubs.length > 0) {
          missingType = evaluateReminderDueType({
            workDays: effectivePlan.workDays,
            startTime: effectivePlan.entradaTime,
            endTime: effectivePlan.saidaTime,
            graceMinutes: effectivePlan.graceMinutes,
            hasEntradaToday: punches.entrada,
            hasSaidaToday: punches.saida,
            weekdayCode: lisbonCtx.weekdayCode,
            minutesOfDay: lisbonCtx.minutesOfDay,
          });
        }

        if (!missingType) continue;

        const dedupeKey = `${companyId}:${emp.uid}:${lisbonCtx.dateKey}:${missingType}`;
        const alreadyNotifiedToday = sentReminderDedupe.has(dedupeKey);

        items.push({
          employeeUid: emp.uid,
          employeeName: emp.fullName,
          scheduleName:
            effectivePlan.mode === 'SHIFT_SCHEDULE'
              ? effectivePlan.scheduleName
              : empSubs.length > 0
                ? 'Lembrete diário PWA'
                : null,
          startTime: effectivePlan.entradaTime,
          endTime: effectivePlan.saidaTime,
          missingType,
          subscriptionCount: empSubs.length,
          alreadyNotifiedToday,
        });

        if (dryRun) continue;
        if (!targetEmployeeUid && (alreadyNotifiedToday || !effectivePlan.dailyReminderEnabled))
          continue;
        if (empSubs.length === 0) continue;

        const title =
          missingType === 'ENTRADA'
            ? `Lembrete de Entrada · ${companyInfo.name}`
            : `Lembrete de Saída · ${companyInfo.name}`;
        const body =
          missingType === 'ENTRADA'
            ? `Olá ${emp.fullName}, ainda não registou a entrada de hoje${effectivePlan.entradaTime ? ` (prevista às ${effectivePlan.entradaTime})` : ''}.`
            : `Olá ${emp.fullName}, ainda não registou a saída de hoje${effectivePlan.saidaTime ? ` (prevista às ${effectivePlan.saidaTime})` : ''}.`;

        let empDelivered = false;
        for (const sub of empSubs) {
          const result = await sendWebPushToSubscription(sub, {
            title,
            body,
            url: '/app/bater-ponto',
            tag: `ponto-${missingType.toLowerCase()}-${lisbonCtx.dateKey}`,
          });
          if (result.ok) {
            sentCount += 1;
            empDelivered = true;
            notifiedSubDocIds.push(sub.id);
          } else {
            failedCount += 1;
            if (result.expired) {
              expiredSubDocIds.push(sub.id);
            }
          }
        }

        if (empDelivered) {
          sentReminderDedupe.set(dedupeKey, Date.now());
          employeesNotified += 1;
        }
      }

      persistRemindersState();

      res.json({
        companyPushEnabled: companyInfo.pushRemindersEnabled,
        vapidConfigured: vapidConfig.configured,
        vapidKeySource: vapidConfig.keySource,
        activeDeviceCount: Array.from(subsByUid.values()).reduce(
          (sum, list) => sum + list.length,
          0
        ),
        graceMinutes: companyInfo.reminderGraceMinutes,
        lisbonTimeHHMM: lisbonCtx.timeHHMM,
        lisbonDatePT: lisbonCtx.dateDisplayPT,
        items,
        employeesNotified,
        sentCount,
        failedCount,
        notifiedSubDocIds,
        expiredSubDocIds,
      });
    }
  );
}

// --- Motor de Cálculo de Jornada de Trabalho (Validação Server-Side sobre Registos Imutáveis) ---

async function fetchCompanyCalculationConfigRest(
  companyId: string,
  userIdToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<(WorkdayCompanyInput & { status: string; adminUids: string[] }) | null> {
  const res = await fetchWithTimeout(
    fetchImpl,
    `${getFirestoreBaseUrl()}/companies/${encodeURIComponent(companyId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${userIdToken}` },
    }
  );
  if (!res.ok) return null;
  const docJson = (await res.json()) as { fields?: FirestoreFieldMap };
  const fields = docJson.fields;
  if (!fields) return null;

  const tolerance = parseFirestoreNumber(fields.toleranceMinutes) ?? 10;
  const normalRate = parseFirestoreNumber(fields.normalHourlyRateEur) ?? 8.5;
  const overtimeRate = parseFirestoreNumber(fields.overtimeHourlyRateEur) ?? 12.75;
  const adminUids = (fields.adminUids?.arrayValue?.values ?? [])
    .map((v) => v.stringValue)
    .filter((v): v is string => Boolean(v));

  return {
    id: companyId,
    name: fields.name?.stringValue ?? 'Empresa',
    nif: fields.nif?.stringValue ?? '',
    status: fields.status?.stringValue ?? 'ATIVA',
    toleranceMinutes: Math.max(0, Math.min(180, tolerance)),
    normalHourlyRateEur: Math.max(0, normalRate),
    overtimeHourlyRateEur: Math.max(0, overtimeRate),
    adminUids,
  };
}

function parseTimeEntryRestDoc(
  docName: string,
  fields: FirestoreFieldMap
): WorkdayTimeEntryInput | null {
  const id = extractDocIdFromName(docName);
  const companyId = fields.companyId?.stringValue;
  const employeeUid = fields.employeeUid?.stringValue;
  const recordedAtIso = fields.recordedAtIso?.stringValue;
  const rawType = fields.type?.stringValue as WorkdayEntryType | undefined;

  if (
    !id ||
    !companyId ||
    !employeeUid ||
    !recordedAtIso ||
    (rawType !== 'ENTRADA' &&
      rawType !== 'PAUSA_INICIO' &&
      rawType !== 'PAUSA_FIM' &&
      rawType !== 'TRANSFERENCIA_OBRA' &&
      rawType !== 'SAIDA')
  ) {
    return null;
  }

  return {
    id,
    companyId,
    employeeUid,
    employeeName: fields.employeeName?.stringValue ?? 'Colaborador',
    type: rawType,
    recordedAtIso,
    timezone: fields.timezone?.stringValue ?? 'Europe/Lisbon',
    source: fields.source?.stringValue ?? 'PWA',
    gpsStatus: fields.gpsStatus?.stringValue ?? '',
    gpsCapturedAtIso: fields.gpsCapturedAtIso?.stringValue ?? null,
    latitude: parseFirestoreNumber(fields.latitude),
    longitude: parseFirestoreNumber(fields.longitude),
    accuracyMeters: parseFirestoreNumber(fields.accuracyMeters),
    workplaceId: fields.workplaceId?.stringValue ?? null,
    workplaceName: fields.workplaceName?.stringValue ?? null,
    previousWorkplaceId: fields.previousWorkplaceId?.stringValue ?? null,
    previousWorkplaceName: fields.previousWorkplaceName?.stringValue ?? null,
    distanceMeters: parseFirestoreNumber(fields.distanceMeters),
    geofenceStatus: fields.geofenceStatus?.stringValue ?? null,
    verificationMethod: fields.verificationMethod?.stringValue ?? null,
    biometricCredentialId: fields.biometricCredentialId?.stringValue ?? null,
    integrityHash: fields.integrityHash?.stringValue ?? '',
  };
}

function parseEmployeeRestDoc(
  docName: string,
  fields: FirestoreFieldMap
): WorkdayEmployeeInput | null {
  const id = extractDocIdFromName(docName);
  const companyId = fields.companyId?.stringValue;
  const uid = fields.uid?.stringValue;
  const fullName = fields.fullName?.stringValue;
  if (!id || !companyId || !uid || !fullName) return null;

  const workplaceIds = (fields.workplaceIds?.arrayValue?.values ?? [])
    .map((v) => v.stringValue)
    .filter((v): v is string => Boolean(v));
  const legacyWp = fields.workplaceId?.stringValue ?? null;
  const normalizedWps = Array.from(new Set([...workplaceIds, ...(legacyWp ? [legacyWp] : [])]));

  return {
    id,
    companyId,
    uid,
    fullName,
    jobTitle: fields.jobTitle?.stringValue ?? '',
    employeeGroup: fields.employeeGroup?.stringValue ?? '',
    workplaceId: legacyWp ?? normalizedWps[0] ?? null,
    workplaceIds: normalizedWps,
    scheduleId: fields.scheduleId?.stringValue ?? null,
    normalHourlyRateEur: parseFirestoreNumber(fields.normalHourlyRateEur),
    overtimeHourlyRateEur: parseFirestoreNumber(fields.overtimeHourlyRateEur),
    rateEffectiveFrom: fields.rateEffectiveFrom?.stringValue ?? null,
    status: fields.status?.stringValue ?? 'ATIVO',
  };
}

function parseCompensationRateRestDoc(
  docName: string,
  fields: FirestoreFieldMap
): WorkdayCompensationRateInput | null {
  const id = extractDocIdFromName(docName);
  const companyId = fields.companyId?.stringValue;
  const employeeUid = fields.employeeUid?.stringValue;
  const effectiveFromDate = fields.effectiveFromDate?.stringValue;
  const normalHourlyRateEur = parseFirestoreNumber(fields.normalHourlyRateEur);
  const overtimeHourlyRateEur = parseFirestoreNumber(fields.overtimeHourlyRateEur);
  const createdAtIso = fields.createdAtIso?.stringValue;

  if (
    !id ||
    !companyId ||
    !employeeUid ||
    !effectiveFromDate ||
    normalHourlyRateEur === null ||
    overtimeHourlyRateEur === null
  ) {
    return null;
  }

  return {
    id,
    companyId,
    employeeUid,
    normalHourlyRateEur,
    overtimeHourlyRateEur,
    effectiveFromDate,
    ...(createdAtIso ? { createdAtIso } : {}),
  };
}

function parseScheduleRestDoc(
  docName: string,
  fields: FirestoreFieldMap
): WorkdayScheduleInput | null {
  const id = extractDocIdFromName(docName);
  const companyId = fields.companyId?.stringValue;
  if (!id || !companyId) return null;

  return {
    id,
    companyId,
    name: fields.name?.stringValue ?? 'Horário',
    startTime: fields.startTime?.stringValue ?? '09:00',
    endTime: fields.endTime?.stringValue ?? '18:00',
    breakMinutes: parseFirestoreNumber(fields.breakMinutes) ?? 60,
    dailyMinutes: parseFirestoreNumber(fields.dailyMinutes) ?? 480,
    workDays: (fields.workDays?.arrayValue?.values ?? [])
      .map((v) => v.stringValue)
      .filter((v): v is string => Boolean(v)),
    active: fields.active?.booleanValue === undefined ? true : Boolean(fields.active.booleanValue),
  };
}

function parseWorkplaceRestDoc(
  docName: string,
  fields: FirestoreFieldMap
): WorkdayWorkplaceInput | null {
  const id = extractDocIdFromName(docName);
  const companyId = fields.companyId?.stringValue;
  if (!id || !companyId) return null;
  return {
    id,
    companyId,
    name: fields.name?.stringValue ?? 'Local de trabalho',
  };
}

function verifyServerTimeEntryIntegrity(entry: WorkdayTimeEntryInput): EntryIntegrityResult {
  const storedHash = entry.integrityHash?.trim() ?? '';
  if (!storedHash) return 'MISMATCH';

  // Formato atual (15 campos com verificação biométrica/sessão)
  const payloadV2 = [
    entry.companyId,
    entry.employeeUid,
    entry.type,
    entry.source ?? 'PWA',
    entry.recordedAtIso,
    entry.gpsStatus ?? '',
    entry.gpsCapturedAtIso ?? '',
    entry.geofenceStatus ?? '',
    entry.latitude ?? '',
    entry.longitude ?? '',
    entry.accuracyMeters ?? '',
    entry.workplaceId ?? '',
    entry.distanceMeters ?? '',
    entry.verificationMethod ?? 'SESSAO_PADRAO',
    entry.biometricCredentialId ?? '',
  ].join('|');

  const expectedV2 = crypto.createHash('sha256').update(payloadV2).digest('hex');
  if (storedHash === expectedV2) {
    return 'VERIFIED';
  }

  // Compatibilidade controlada com registos anteriores à introdução dos campos biométricos
  if (!entry.verificationMethod) {
    const payloadV1 = [
      entry.companyId,
      entry.employeeUid,
      entry.type,
      entry.source ?? 'PWA',
      entry.recordedAtIso,
      entry.gpsStatus ?? '',
      entry.gpsCapturedAtIso ?? '',
      entry.geofenceStatus ?? '',
      entry.latitude ?? '',
      entry.longitude ?? '',
      entry.accuracyMeters ?? '',
      entry.workplaceId ?? '',
      entry.distanceMeters ?? '',
    ].join('|');
    const expectedV1 = crypto.createHash('sha256').update(payloadV1).digest('hex');
    if (storedHash === expectedV1) {
      return 'VERIFIED';
    }
  }

  // Registos de seed/legado curtos não produzidos por SHA-256 hex de 64 chars
  if (storedHash.length < 64) {
    return 'LEGACY_UNVERIFIED';
  }

  return 'MISMATCH';
}

async function computeAuthoritativeWorkdayReport(params: {
  companyId: string;
  periodInput: string;
  callerUid: string;
  callerRole: string;
  filterEmployeeUid?: string | null;
  filterWorkplaceId?: string | null;
  userIdToken: string;
  fetchImpl?: typeof fetch;
}): Promise<MonthlyReportData> {
  const {
    companyId,
    periodInput,
    callerUid,
    callerRole,
    filterEmployeeUid = null,
    filterWorkplaceId = null,
    userIdToken,
    fetchImpl = fetch,
  } = params;

  const companyConfig = await fetchCompanyCalculationConfigRest(companyId, userIdToken, fetchImpl);
  if (!companyConfig) {
    throw new Error('Empresa não encontrada ou sem permissão de acesso.');
  }
  if (companyConfig.status === 'SUSPENSA') {
    throw new Error('Empresa suspensa. O apuramento de jornadas está bloqueado.');
  }

  let entries: WorkdayTimeEntryInput[] = [];
  let employees: WorkdayEmployeeInput[] = [];
  let schedules: WorkdayScheduleInput[] = [];
  let workplaces: WorkdayWorkplaceInput[] = [];
  let compensationRates: WorkdayCompensationRateInput[] = [];

  if (callerRole === 'FUNCIONARIO') {
    const [entryDocs, empDocs, rateDocs] = await Promise.all([
      runFirestoreQueryRest(
        {
          from: [{ collectionId: 'timeEntries' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'employeeUid' },
              op: 'EQUAL',
              value: { stringValue: callerUid },
            },
          },
          limit: 2000,
        },
        userIdToken,
        fetchImpl
      ),
      runFirestoreQueryRest(
        {
          from: [{ collectionId: 'employees' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'uid' },
              op: 'EQUAL',
              value: { stringValue: callerUid },
            },
          },
          limit: 20,
        },
        userIdToken,
        fetchImpl
      ),
      runFirestoreQueryRest(
        {
          from: [{ collectionId: 'compensationRates' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'employeeUid' },
              op: 'EQUAL',
              value: { stringValue: callerUid },
            },
          },
          limit: 200,
        },
        userIdToken,
        fetchImpl
      ),
    ]);

    entries = entryDocs
      .map((d) => parseTimeEntryRestDoc(d.name, d.fields))
      .filter((e): e is WorkdayTimeEntryInput => Boolean(e && e.companyId === companyId));
    employees = empDocs
      .map((d) => parseEmployeeRestDoc(d.name, d.fields))
      .filter((e): e is WorkdayEmployeeInput => Boolean(e && e.companyId === companyId));
    compensationRates = rateDocs
      .map((d) => parseCompensationRateRestDoc(d.name, d.fields))
      .filter((r): r is WorkdayCompensationRateInput => Boolean(r && r.companyId === companyId));

    const emp = employees[0];
    if (emp?.scheduleId) {
      const res = await fetchWithTimeout(
        fetchImpl,
        `${getFirestoreBaseUrl()}/schedules/${encodeURIComponent(emp.scheduleId)}`,
        { method: 'GET', headers: { Authorization: `Bearer ${userIdToken}` } }
      );
      if (res.ok) {
        const docJson = (await res.json()) as { name?: string; fields?: FirestoreFieldMap };
        if (docJson.name && docJson.fields) {
          const parsedSched = parseScheduleRestDoc(docJson.name, docJson.fields);
          if (parsedSched && parsedSched.companyId === companyId) {
            schedules.push(parsedSched);
          }
        }
      }
    }

    const wpIdsToFetch = Array.from(
      new Set([
        ...(emp?.workplaceId ? [emp.workplaceId] : []),
        ...(emp?.workplaceIds ?? []),
        ...entries.map((e) => e.workplaceId).filter((id): id is string => Boolean(id)),
      ])
    );
    if (wpIdsToFetch.length > 0) {
      await Promise.all(
        wpIdsToFetch.map(async (wid) => {
          const res = await fetchWithTimeout(
            fetchImpl,
            `${getFirestoreBaseUrl()}/workplaces/${encodeURIComponent(wid)}`,
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${userIdToken}` },
            }
          );
          if (!res.ok) return;
          const docJson = (await res.json()) as { name?: string; fields?: FirestoreFieldMap };
          if (docJson.name && docJson.fields) {
            const parsedWp = parseWorkplaceRestDoc(docJson.name, docJson.fields);
            if (parsedWp && parsedWp.companyId === companyId) {
              workplaces.push(parsedWp);
            }
          }
        })
      );
    }
  } else {
    const scopeField = 'companyId';
    const scopeOp = 'EQUAL';
    const scopeVal = companyId;

    const buildQuery = (collectionId: string, limit: number) =>
      runFirestoreQueryRest(
        {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: scopeField },
              op: scopeOp,
              value: { stringValue: scopeVal },
            },
          },
          limit,
        },
        userIdToken,
        fetchImpl
      );

    const [entryDocs, empDocs, schedDocs, wpDocs, rateDocs] = await Promise.all([
      buildQuery('timeEntries', 2000),
      buildQuery('employees', 500),
      buildQuery('schedules', 200),
      buildQuery('workplaces', 200),
      buildQuery('compensationRates', 1500),
    ]);

    entries = entryDocs
      .map((d) => parseTimeEntryRestDoc(d.name, d.fields))
      .filter((e): e is WorkdayTimeEntryInput => Boolean(e && e.companyId === companyId));
    employees = empDocs
      .map((d) => parseEmployeeRestDoc(d.name, d.fields))
      .filter((e): e is WorkdayEmployeeInput => Boolean(e && e.companyId === companyId));
    schedules = schedDocs
      .map((d) => parseScheduleRestDoc(d.name, d.fields))
      .filter((s): s is WorkdayScheduleInput => Boolean(s && s.companyId === companyId));
    workplaces = wpDocs
      .map((d) => parseWorkplaceRestDoc(d.name, d.fields))
      .filter((w): w is WorkdayWorkplaceInput => Boolean(w && w.companyId === companyId));
    compensationRates = rateDocs
      .map((d) => parseCompensationRateRestDoc(d.name, d.fields))
      .filter((r): r is WorkdayCompensationRateInput => Boolean(r && r.companyId === companyId));

    const loadedSchedIds = new Set(schedules.map((s) => s.id));
    const missingSchedIds = Array.from(
      new Set(
        employees
          .map((e) => e.scheduleId)
          .filter((id): id is string => Boolean(id && !loadedSchedIds.has(id)))
      )
    );
    const loadedWpIds = new Set(workplaces.map((w) => w.id));
    const missingWpIds = Array.from(
      new Set(
        [
          ...employees.flatMap((e) => [
            ...(e.workplaceId ? [e.workplaceId] : []),
            ...(e.workplaceIds ?? []),
          ]),
          ...entries.map((e) => e.workplaceId),
        ].filter((id): id is string => Boolean(id && !loadedWpIds.has(id)))
      )
    );

    if (missingSchedIds.length > 0 || missingWpIds.length > 0) {
      await Promise.all([
        ...missingSchedIds.map(async (sid) => {
          const res = await fetchWithTimeout(
            fetchImpl,
            `${getFirestoreBaseUrl()}/schedules/${encodeURIComponent(sid)}`,
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${userIdToken}` },
            }
          );
          if (!res.ok) return;
          const docJson = (await res.json()) as { name?: string; fields?: FirestoreFieldMap };
          if (docJson.name && docJson.fields) {
            const parsed = parseScheduleRestDoc(docJson.name, docJson.fields);
            if (parsed && parsed.companyId === companyId) schedules.push(parsed);
          }
        }),
        ...missingWpIds.map(async (wid) => {
          const res = await fetchWithTimeout(
            fetchImpl,
            `${getFirestoreBaseUrl()}/workplaces/${encodeURIComponent(wid)}`,
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${userIdToken}` },
            }
          );
          if (!res.ok) return;
          const docJson = (await res.json()) as { name?: string; fields?: FirestoreFieldMap };
          if (docJson.name && docJson.fields) {
            const parsed = parseWorkplaceRestDoc(docJson.name, docJson.fields);
            if (parsed && parsed.companyId === companyId) workplaces.push(parsed);
          }
        }),
      ]);
    }
  }

  const report = computeMonthlyWorkdayReport({
    company: companyConfig,
    periodLabel: periodInput,
    entries,
    employees,
    schedules,
    workplaces,
    compensationRates,
    filterEmployeeUid,
    filterWorkplaceId,
    validatedByServer: true,
    verifyEntryIntegrity: verifyServerTimeEntryIntegrity,
  });

  const calculationHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        companyId: report.companyId,
        periodLabel: report.periodLabel,
        filterEmployeeUid,
        filterWorkplaceId,
        totalDaysCount: report.totalDaysCount,
        totalNormalMinutes: report.totalNormalMinutes,
        totalOvertimeMinutes: report.totalOvertimeMinutes,
        totalPausedMinutes: report.totalPausedMinutes,
        totalWorkedMinutes: report.totalWorkedMinutes,
        totalPayEur: report.totalPayEur,
        entriesCount: report.validation.totalEntriesCount,
      })
    )
    .digest('hex');

  report.validation.calculationHash = calculationHash;
  return report;
}

const calculateWorkdaySchema = z.object({
  companyId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/),
  period: z.string().min(4).max(20),
  employeeUid: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .nullable()
    .optional(),
  workplaceId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .nullable()
    .optional(),
});

function mountWorkdayAndReportRoutes(
  targetApp: express.Express,
  requireFirebaseAuth: express.RequestHandler,
  runtime: ServerRuntimeContext
): void {
  targetApp.post(
    '/api/workday/calculate',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = calculateWorkdaySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de cálculo de jornada inválidos.' });
        return;
      }

      const normalizedPeriod = normalizePeriodToMMYYYY(parsed.data.period);
      if (!normalizedPeriod) {
        res.status(400).json({ error: 'Período inválido. Utilize o formato MM/AAAA ou AAAA-MM.' });
        return;
      }

      const decoded = req.decodedToken!;
      const callerProfile = req.callerProfile
        ? req.callerProfile
        : await fetchUserProfileRest(decoded.uid, req.rawToken!, runtime.fetchImpl).then((r) =>
            r.status === 'OK' ? r.data : null
          );
      if (!callerProfile || !callerProfile.active || callerProfile.accessDeleted) {
        res.status(403).json({ error: 'Conta sem perfil ativo autorizado.' });
        return;
      }

      const isSuperadmin = callerProfile.role === 'SUPERADMIN';
      const isCompanyAdmin =
        callerProfile.role === 'ADMINISTRADOR' && callerProfile.companyId === parsed.data.companyId;
      const isCompanyEmployee =
        callerProfile.role === 'FUNCIONARIO' && callerProfile.companyId === parsed.data.companyId;

      if (!isSuperadmin && !isCompanyAdmin && !isCompanyEmployee) {
        res.status(403).json({ error: 'Sem permissão para calcular jornadas desta empresa.' });
        return;
      }

      let effectiveEmployeeUid = parsed.data.employeeUid ?? null;
      if (isCompanyEmployee) {
        if (effectiveEmployeeUid && effectiveEmployeeUid !== decoded.uid) {
          res
            .status(403)
            .json({ error: 'Colaboradores só podem consultar o próprio apuramento de horas.' });
          return;
        }
        effectiveEmployeeUid = decoded.uid;
      }

      try {
        const report = await computeAuthoritativeWorkdayReport({
          companyId: parsed.data.companyId,
          periodInput: normalizedPeriod.periodLabel,
          callerUid: decoded.uid,
          callerRole: callerProfile.role,
          filterEmployeeUid: effectiveEmployeeUid,
          filterWorkplaceId: parsed.data.workplaceId ?? null,
          userIdToken: req.rawToken!,
          fetchImpl: runtime.fetchImpl,
        });

        res.json(report);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Erro ao processar motor de cálculo de jornada.';
        res.status(400).json({ error: msg });
      }
    }
  );

  targetApp.post(
    '/api/timesheets/prepare-snapshot',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = prepareTimesheetSnapshotSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados de espelho de ponto inválidos.' });
        return;
      }

      const normalizedPeriod = normalizePeriodToMMYYYY(parsed.data.period);
      if (!normalizedPeriod) {
        res.status(400).json({ error: 'Período mensal inválido.' });
        return;
      }

      const decoded = req.decodedToken!;
      const callerProfile = req.callerProfile
        ? req.callerProfile
        : await fetchUserProfileRest(decoded.uid, req.rawToken!, runtime.fetchImpl).then((r) =>
            r.status === 'OK' ? r.data : null
          );
      const isSuperadmin =
        callerProfile?.active &&
        !callerProfile.accessDeleted &&
        callerProfile.role === 'SUPERADMIN';
      const isCompanyAdmin =
        callerProfile?.active &&
        !callerProfile.accessDeleted &&
        callerProfile.role === 'ADMINISTRADOR' &&
        callerProfile.companyId === parsed.data.companyId;

      if (!callerProfile || (!isSuperadmin && !isCompanyAdmin)) {
        res.status(403).json({
          error:
            'Apenas administradores ativos da empresa ou superadministradores podem fechar espelhos de ponto.',
        });
        return;
      }

      try {
        const report = await computeAuthoritativeWorkdayReport({
          companyId: parsed.data.companyId,
          periodInput: normalizedPeriod.periodLabel,
          callerUid: decoded.uid,
          callerRole: callerProfile.role,
          filterEmployeeUid: parsed.data.employeeUid,
          userIdToken: req.rawToken!,
          fetchImpl: runtime.fetchImpl,
        });

        const empSummary = report.employeeSummaries.find(
          (item) => item.employeeUid === parsed.data.employeeUid
        );

        if (!empSummary) {
          res
            .status(404)
            .json({ error: 'Colaborador não encontrado ou sem vínculo ativo nesta empresa.' });
          return;
        }

        const timesheetId = `ts_${crypto
          .createHash('sha256')
          .update(
            `${parsed.data.companyId}:${parsed.data.employeeUid}:${normalizedPeriod.periodLabel}`
          )
          .digest('hex')
          .slice(0, 32)}`;

        const integrityValid =
          empSummary.integrityMismatchCount === 0 && empSummary.incompleteDaysCount === 0;

        res.json({
          timesheetId,
          companyId: parsed.data.companyId,
          employeeUid: empSummary.employeeUid,
          employeeName: empSummary.employeeName,
          periodLabel: normalizedPeriod.periodLabel,
          status: parsed.data.targetStatus,
          daysWorked: empSummary.daysWorked,
          normalMinutes: empSummary.normalMinutes,
          overtimeMinutes: empSummary.overtimeMinutes,
          pausedMinutes: empSummary.pausedMinutes,
          totalWorkedMinutes: empSummary.totalMinutes,
          expectedMinutes: empSummary.expectedMinutes,
          normalHourlyRateEur: empSummary.currentNormalHourlyRateEur ?? report.normalHourlyRateEur,
          overtimeHourlyRateEur:
            empSummary.currentOvertimeHourlyRateEur ?? report.overtimeHourlyRateEur,
          normalPayEur: empSummary.normalPayEur,
          overtimePayEur: empSummary.overtimePayEur,
          totalPayEur: empSummary.totalPayEur,
          incompleteDaysCount: empSummary.incompleteDaysCount,
          verifiedEntriesCount: empSummary.verifiedEntriesCount,
          totalEntriesCount: empSummary.totalEntriesCount,
          integrityValid,
          calculationHash: report.validation.calculationHash ?? '',
          calculatedAtIso: report.validation.calculatedAtIso,
          calculatedByUid: decoded.uid,
          workplaceBreakdowns: empSummary.workplaceBreakdowns,
          dailyBreakdowns: report.dailyBreakdowns,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao consolidar espelho de ponto.';
        res.status(400).json({ error: msg });
      }
    }
  );

  // Prepara metadados de relatório PDF validados para o período solicitado
  targetApp.post(
    '/api/reports/blueprint',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = prepareReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de relatório inválidos.' });
        return;
      }

      const decoded = req.decodedToken!;
      const [callerProfile, companyInfo] = await Promise.all([
        req.callerProfile
          ? Promise.resolve(req.callerProfile)
          : fetchUserProfileRest(decoded.uid, req.rawToken!, runtime.fetchImpl).then((r) =>
              r.status === 'OK' ? r.data : null
            ),
        fetchCompanyPushConfigRest(parsed.data.companyId, req.rawToken!, runtime.fetchImpl),
      ]);

      const tenantDecision = evaluateTenantEndpointAccess({
        callerProfile: callerProfile ? { uid: decoded.uid, ...callerProfile } : null,
        targetCompanyId: parsed.data.companyId,
        company: companyInfo ? { id: parsed.data.companyId, status: companyInfo.status } : null,
        requirement: 'ADMIN_OR_SUPERADMIN',
      });
      if (!tenantDecision.allowed) {
        res.status(tenantDecision.statusCode).json({ error: tenantDecision.error });
        return;
      }

      const normalizedPeriod = normalizePeriodToMMYYYY(parsed.data.periodLabel);
      res.json({
        companyId: parsed.data.companyId,
        title: parsed.data.title.trim(),
        periodLabel: normalizedPeriod?.periodLabel ?? parsed.data.periodLabel.trim(),
        format: 'PDF',
        status: 'GERADO',
        requestedByUid: decoded.uid,
        generatedAtIso: new Date().toISOString(),
      });
    }
  );
}

function mountApiFallbackHandlers(targetApp: express.Express): void {
  // Garante que qualquer rota /api/* desconhecida ou erro JSON devolva sempre JSON (nunca HTML do SPA)
  targetApp.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'Endpoint de API não encontrado.',
      code: 'API_ROUTE_NOT_FOUND',
    });
  });

  targetApp.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    const errObj = typeof err === 'object' && err !== null ? (err as { type?: unknown }) : {};
    if (errObj.type === 'entity.parse.failed') {
      res.status(400).json({
        error: 'Corpo JSON inválido no pedido enviado ao servidor.',
        code: 'INVALID_JSON_PAYLOAD',
      });
      return;
    }
    if (errObj.type === 'entity.too.large') {
      res.status(413).json({
        error: 'O pedido enviado excede o tamanho máximo permitido.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }

    if (req.path.startsWith('/api')) {
      res.status(500).json({
        error: 'Erro interno ao processar o pedido na API.',
        code: 'INTERNAL_API_ERROR',
      });
      return;
    }

    next(err);
  });
}

export function createApiApp(deps: ServerRuntimeDependencies = {}): express.Express {
  const targetApp = express();
  const runtime = createRuntimeContext(deps);
  const requireFirebaseAuth = createRequireFirebaseAuth(runtime);

  mountBaseMiddleware(targetApp);
  mountCoreAuthAndModuleRoutes(targetApp, requireFirebaseAuth, runtime);
  mountTimeEntryRoutes(targetApp, requireFirebaseAuth, runtime);
  mountPushRoutes(targetApp, requireFirebaseAuth, runtime);
  mountWorkdayAndReportRoutes(targetApp, requireFirebaseAuth, runtime);

  if (deps.mountFallbackHandlers !== false) {
    mountApiFallbackHandlers(targetApp);
  }

  return targetApp;
}

export const app = createApiApp({ mountFallbackHandlers: false });

const VITE_NOOP_CLIENT_SCRIPT = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay {
  constructor(err) {
    console.error('[vite]', err);
  }
}
`;

async function startServer(): Promise<void> {
  mountApiFallbackHandlers(app);

  const httpServer = http.createServer(app);
  const hmrDisabled =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.K_SERVICE) ||
    Boolean(process.env.APP_URL);

  if (!isProd) {
    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(VITE_NOOP_CLIENT_SCRIPT);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false }
        : { middlewareMode: true, hmr: { server: httpServer }, ws: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (filePath.endsWith(`${path.sep}sw.js`) || filePath.endsWith('/sw.js')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[Ponto Digital] Servidor ativo na porta ${port} (Europe/Lisbon)`);
  });
}

if (process.env.VITEST !== 'true' && process.env.NODE_ENV !== 'test') {
  void startServer();
}
