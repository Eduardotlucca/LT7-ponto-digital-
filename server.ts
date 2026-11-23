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

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  decodedToken?: DecodedIdToken;
  rawToken?: string;
}

const app = express();
const isProd = process.env.NODE_ENV === 'production';

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);

const allowedOrigins = [
  process.env.APP_URL,
  'http://localhost:3000',
  'http://127.0.0.1:3000',
].filter((origin): origin is string => Boolean(origin));

app.use(
  cors((req, callback) => {
    const origin = req.header('Origin');
    if (!origin) {
      callback(null, { origin: false });
      return;
    }

    if (allowedOrigins.includes(origin)) {
      callback(null, { origin: true, credentials: true });
      return;
    }

    const requestHost = (req.header('X-Forwarded-Host') || req.header('Host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();

    try {
      const originUrl = new URL(origin);
      if (requestHost && originUrl.host.toLowerCase() === requestHost) {
        callback(null, { origin: true, credentials: true });
        return;
      }
    } catch {
      // Origem malformada rejeitada abaixo
    }

    callback(null, { origin: false });
  })
);

app.use(express.json({ limit: '1mb' }));

const WEBAUTHN_CHALLENGE_SECRET =
  process.env.WEBAUTHN_CHALLENGE_SECRET || crypto.randomBytes(32).toString('hex');
const CHALLENGE_TTL_MS = 120_000;
const activeChallenges = new Map<string, number>();

interface ChallengeTokenPayload {
  nonce: string;
  challenge: string;
  uid: string;
  purpose: 'register' | 'clock_in';
  rpId: string;
  exp: number;
}

function pruneExpiredChallenges(now = Date.now()): void {
  if (activeChallenges.size <= 200) return;
  for (const [nonce, exp] of activeChallenges.entries()) {
    if (exp <= now) {
      activeChallenges.delete(nonce);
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
  expectedPurpose: 'register' | 'clock_in'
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

  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as ChallengeTokenPayload;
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

  const storedExp = activeChallenges.get(payload.nonce);
  if (!storedExp || storedExp <= now) {
    activeChallenges.delete(payload.nonce);
    throw new Error('Desafio biométrico já utilizado ou expirado. Tente novamente.');
  }
  activeChallenges.delete(payload.nonce);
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
  userIdToken: string
): Promise<StoredBiometricDoc> {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/biometricCredentials/${encodeURIComponent(credDocId)}`;

  const res = await fetch(url, {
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

async function requireFirebaseAuth(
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

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'O endereço de e-mail da conta precisa de estar verificado.' });
      return;
    }
    req.decodedToken = decoded;
    req.rawToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Sessão expirada ou token inválido.' });
  }
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    service: 'ponto-digital-api',
    status: 'ok',
    timezone: 'Europe/Lisbon',
    currency: 'EUR',
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/auth/verify-session', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const decoded = req.decodedToken!;
  res.json({
    uid: decoded.uid,
    email: decoded.email ?? '',
    emailVerified: Boolean(decoded.email_verified),
    timezone: 'Europe/Lisbon',
  });
});

const biometricChallengeSchema = z.object({
  purpose: z.enum(['register', 'clock_in']),
});

app.post('/api/biometrics/challenge', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = biometricChallengeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Finalidade de desafio biométrico inválida.' });
    return;
  }

  const decoded = req.decodedToken!;
  const now = Date.now();
  pruneExpiredChallenges(now);

  const nonce = crypto.randomBytes(16).toString('hex');
  const challenge = crypto.randomBytes(32).toString('base64url');
  const rpId = resolveExpectedRpId(req);
  const exp = now + CHALLENGE_TTL_MS;

  activeChallenges.set(nonce, exp);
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
});

const verifyRegistrationSchema = z.object({
  challengeToken: z.string().min(10).max(2048),
  credentialId: z.string().min(8).max(512).regex(/^[a-zA-Z0-9_\-]+$/),
  clientDataJSON: z.string().min(10).max(4096),
  publicKeySpki: z.string().min(32).max(1024),
  algorithm: z.union([z.literal(-7), z.literal(-257)]),
  authenticatorData: z.string().min(32).max(2048).optional(),
});

app.post('/api/biometrics/verify-registration', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = verifyRegistrationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados de registo biométrico inválidos.' });
    return;
  }

  const decoded = req.decodedToken!;
  try {
    const payload = consumeAndVerifyChallengeToken(parsed.data.challengeToken, decoded.uid, 'register');
    validateClientDataJson(parsed.data.clientDataJSON, 'webauthn.create', payload.challenge, payload.rpId);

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

    const credDocId = crypto.createHash('sha256').update(parsed.data.credentialId).digest('hex');

    res.json({
      verified: true,
      credDocId,
      credentialId: parsed.data.credentialId,
      publicKeySpki: parsed.data.publicKeySpki,
      algorithm: parsed.data.algorithm,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Falha na validação da credencial biométrica.',
    });
  }
});

interface StoredCompanyDoc {
  status: string;
  requireGpsOnClock: boolean;
  maxGpsAccuracyMeters: number;
  workplaceIds: string[];
}

interface StoredEmployeeContext {
  status: string;
  workplaceId: string | null;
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

function calculateHaversineMeters(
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

function parseFirestoreNumber(field?: { integerValue?: string; doubleValue?: number }): number | null {
  if (!field) return null;
  if (typeof field.doubleValue === 'number') return field.doubleValue;
  if (typeof field.integerValue === 'string') {
    const parsed = Number(field.integerValue);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function fetchCompanyForGeofence(
  companyId: string,
  userIdToken: string
): Promise<StoredCompanyDoc> {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/companies/${encodeURIComponent(companyId)}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${userIdToken}` },
  });

  if (!res.ok) {
    throw new GeofenceBlockedError(
      403,
      'COMPANY_UNAVAILABLE',
      'Não foi possível validar as regras de localização da empresa.'
    );
  }

  const docJson = (await res.json()) as {
    fields?: {
      status?: { stringValue?: string };
      requireGpsOnClock?: { booleanValue?: boolean };
      maxGpsAccuracyMeters?: { integerValue?: string; doubleValue?: number };
      workplaceIds?: { arrayValue?: { values?: { stringValue?: string }[] } };
    };
  };

  const fields = docJson.fields ?? {};
  const maxAcc = parseFirestoreNumber(fields.maxGpsAccuracyMeters) ?? 30;
  const rawWorkplaceIds = fields.workplaceIds?.arrayValue?.values ?? [];
  const workplaceIds = rawWorkplaceIds
    .map((v) => v.stringValue)
    .filter((v): v is string => typeof v === 'string' && /^[a-zA-Z0-9_\-]+$/.test(v));

  return {
    status: fields.status?.stringValue ?? 'ATIVA',
    requireGpsOnClock: Boolean(fields.requireGpsOnClock?.booleanValue ?? true),
    maxGpsAccuracyMeters: Math.min(2000, Math.max(5, maxAcc)),
    workplaceIds,
  };
}

async function fetchEmployeeForGeofence(
  companyId: string,
  uid: string,
  userIdToken: string
): Promise<StoredEmployeeContext | null> {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(databaseId)}/documents:runQuery`;

  const res = await fetch(url, {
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

  if (!res.ok) {
    return null;
  }

  const rows = (await res.json()) as {
    document?: {
      fields?: {
        companyId?: { stringValue?: string };
        status?: { stringValue?: string };
        workplaceId?: { stringValue?: string; nullValue?: unknown };
      };
    };
  }[];

  for (const row of rows) {
    const fields = row.document?.fields;
    if (fields && fields.companyId?.stringValue === companyId) {
      const wpId = fields.workplaceId?.stringValue;
      return {
        status: fields.status?.stringValue ?? 'ATIVO',
        workplaceId: wpId && /^[a-zA-Z0-9_\-]+$/.test(wpId) ? wpId : null,
      };
    }
  }

  return null;
}

async function fetchWorkplaceForGeofence(
  workplaceId: string,
  expectedCompanyId: string,
  userIdToken: string
): Promise<StoredWorkplaceDoc | null> {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/workplaces/${encodeURIComponent(workplaceId)}`;

  const res = await fetch(url, {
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

  const radius = parseFirestoreNumber(fields.radiusMeters) ?? 150;
  return {
    id: workplaceId,
    name: fields.name?.stringValue ?? 'Local de trabalho',
    active: Boolean(fields.active?.booleanValue),
    latitude: parseFirestoreNumber(fields.latitude),
    longitude: parseFirestoreNumber(fields.longitude),
    radiusMeters: Math.min(5000, Math.max(10, radius)),
  };
}

type ServerTimeEntryType = 'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'SAIDA';

interface RecentPreparedPunch {
  type: ServerTimeEntryType;
  recordedAtIso: string;
  recordedAtMs: number;
  lisbonDateKey: string;
  clientRequestId?: string;
}

const recentPreparedPunches = new Map<string, RecentPreparedPunch>();

function pruneRecentPreparedPunches(nowMs = Date.now()): void {
  if (recentPreparedPunches.size <= 300) return;
  for (const [k, v] of recentPreparedPunches.entries()) {
    if (nowMs - v.recordedAtMs > 5 * 60_000) {
      recentPreparedPunches.delete(k);
    }
  }
}

function getAllowedNextServerEntryTypes(lastType: ServerTimeEntryType | null): ServerTimeEntryType[] {
  switch (lastType) {
    case null:
    case 'SAIDA':
      return ['ENTRADA'];
    case 'ENTRADA':
      return ['PAUSA_INICIO', 'SAIDA'];
    case 'PAUSA_INICIO':
      return ['PAUSA_FIM'];
    case 'PAUSA_FIM':
      return ['SAIDA'];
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
    case 'SAIDA':
      return 'Saída';
  }
}

async function fetchLatestTodayEntryRest(
  companyId: string,
  employeeUid: string,
  lisbonDateKey: string,
  userIdToken: string
): Promise<{ type: ServerTimeEntryType; recordedAtIso: string } | null> {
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
    userIdToken
  );

  let latest: { type: ServerTimeEntryType; recordedAtIso: string } | null = null;
  for (const d of docs) {
    if (d.fields.companyId?.stringValue !== companyId) continue;
    const iso = d.fields.recordedAtIso?.stringValue ?? '';
    const entryType = d.fields.type?.stringValue as ServerTimeEntryType | undefined;
    if (!iso || !entryType) continue;
    if (
      entryType !== 'ENTRADA' &&
      entryType !== 'PAUSA_INICIO' &&
      entryType !== 'PAUSA_FIM' &&
      entryType !== 'SAIDA'
    ) {
      continue;
    }
    if (getLisbonDateKeyFromIso(iso) !== lisbonDateKey) continue;
    if (!latest || iso.localeCompare(latest.recordedAtIso) > 0) {
      latest = { type: entryType, recordedAtIso: iso };
    }
  }
  return latest;
}

const prepareTimeEntrySchema = z.object({
  companyId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
  type: z.enum(['ENTRADA', 'PAUSA_INICIO', 'PAUSA_FIM', 'SAIDA']),
  source: z.enum(['PWA', 'PAINEL']).default('PWA'),
  clientRequestId: z
    .string()
    .min(8)
    .max(128)
    .regex(/^[a-zA-Z0-9_\-]+$/)
    .optional(),
  gps: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyMeters: z.number().min(0).max(100000),
      capturedAtIso: z.string().min(10).max(40).optional(),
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

// Prepara carimbo temporal autoritativo do servidor + validação de sequência + GPS de alta precisão + hash SHA-256
app.post('/api/time-entries/prepare', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = prepareTimeEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados de marcação inválidos.' });
    return;
  }

  const decoded = req.decodedToken!;
  const nowDate = new Date();
  const nowMs = nowDate.getTime();
  const recordedAtIso = nowDate.toISOString();
  const lisbonToday = getLisbonDateContext(nowDate);
  pruneRecentPreparedPunches(nowMs);

  let verificationMethod: 'BIOMETRIA_WEBAUTHN' | 'SESSAO_PADRAO' = 'SESSAO_PADRAO';
  let biometricCredentialId: string | null = null;
  let biometricVerifiedAtIso: string | null = null;

  if (parsed.data.biometricProof) {
    const proof = parsed.data.biometricProof;
    try {
      const payload = consumeAndVerifyChallengeToken(proof.challengeToken, decoded.uid, 'clock_in');
      const storedCredential = await fetchVerifiedBiometricCredential(
        proof.credDocId,
        decoded.uid,
        parsed.data.companyId,
        req.rawToken!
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
        throw new Error('A verificação biométrica do utilizador (Face ID / Touch ID) não foi confirmada.');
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

  // Validação autoritativa de sequência diária, anti-duplicação, GPS (<= 30 m) e geofencing
  let gpsStatus: 'VALIDADO_PERIMETRO' | 'CAPTURADO' | 'DISPENSA_GPS' = 'DISPENSA_GPS';
  let geofenceStatus: 'DENTRO_PERIMETRO' | 'FORA_PERIMETRO' | 'SEM_PERIMETRO_ATIVO' =
    'SEM_PERIMETRO_ATIVO';
  const latitude: number | null = parsed.data.gps ? Number(parsed.data.gps.latitude.toFixed(6)) : null;
  const longitude: number | null = parsed.data.gps ? Number(parsed.data.gps.longitude.toFixed(6)) : null;
  const accuracyMeters: number | null = parsed.data.gps
    ? Math.round(parsed.data.gps.accuracyMeters)
    : null;
  let gpsCapturedAtIso: string | null = null;
  if (parsed.data.gps) {
    const rawCap = parsed.data.gps.capturedAtIso;
    if (rawCap && !Number.isNaN(Date.parse(rawCap))) {
      gpsCapturedAtIso = new Date(rawCap).toISOString();
    } else {
      gpsCapturedAtIso = recordedAtIso;
    }
  }

  let workplaceId: string | null = null;
  let workplaceName: string | null = null;
  let distanceMeters: number | null = null;
  let geofenceRadiusMeters: number | null = null;

  const punchDedupeKey = `${parsed.data.companyId}:${decoded.uid}`;

  try {
    const [companyDoc, employeeCtx, latestTodayEntry] = await Promise.all([
      fetchCompanyForGeofence(parsed.data.companyId, req.rawToken!),
      fetchEmployeeForGeofence(parsed.data.companyId, decoded.uid, req.rawToken!),
      fetchLatestTodayEntryRest(parsed.data.companyId, decoded.uid, lisbonToday.dateKey, req.rawToken!),
    ]);

    if (companyDoc.status === 'SUSPENSA') {
      throw new GeofenceBlockedError(
        403,
        'COMPANY_SUSPENDED',
        'A conta desta empresa encontra-se temporariamente suspensa.'
      );
    }

    if (employeeCtx && employeeCtx.status !== 'ATIVO') {
      throw new GeofenceBlockedError(
        403,
        'EMPLOYEE_INACTIVE',
        'A sua ficha de colaborador encontra-se inativa. Contacte o administrador.'
      );
    }

    // Impedir duplicação imediata (duplo clique ou reenvio idempotente)
    const recentPrepared = recentPreparedPunches.get(punchDedupeKey);
    if (recentPrepared && recentPrepared.lisbonDateKey === lisbonToday.dateKey) {
      if (
        parsed.data.clientRequestId &&
        recentPrepared.clientRequestId === parsed.data.clientRequestId
      ) {
        throw new GeofenceBlockedError(
          409,
          'DUPLICATE_TIME_ENTRY',
          'Esta marcação já foi processada anteriormente. Atualize o ecrã antes de tentar novamente.'
        );
      }
      if (recentPrepared.type === parsed.data.type && nowMs - recentPrepared.recordedAtMs < 60_000) {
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

    // Validar sequência lógica das marcações do dia
    let effectiveLastType: ServerTimeEntryType | null = latestTodayEntry?.type ?? null;
    if (
      recentPrepared &&
      recentPrepared.lisbonDateKey === lisbonToday.dateKey &&
      nowMs - recentPrepared.recordedAtMs < 15_000 &&
      (!latestTodayEntry || recentPrepared.recordedAtIso.localeCompare(latestTodayEntry.recordedAtIso) > 0)
    ) {
      effectiveLastType = recentPrepared.type;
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

    const assignedWorkplaceId = employeeCtx?.workplaceId ?? null;
    const enforceGeofence = companyDoc.requireGpsOnClock || Boolean(assignedWorkplaceId);

    // Exigir captura GPS real em todas as marcações da PWA (nunca substituir por IP)
    if (parsed.data.source === 'PWA' && (!parsed.data.gps || latitude === null || longitude === null || accuracyMeters === null)) {
      throw new GeofenceBlockedError(
        403,
        'GPS_REQUIRED',
        'A localização GPS é obrigatória para registar o ponto. Ative a localização do dispositivo e tente novamente.'
      );
    }

    // Rejeitar qualquer leitura GPS com precisão superior ao limite configurado (inicialmente 30 m)
    if (accuracyMeters !== null && accuracyMeters > companyDoc.maxGpsAccuracyMeters) {
      throw new GeofenceBlockedError(
        403,
        'GPS_LOW_ACCURACY',
        `Precisão GPS insuficiente (±${accuracyMeters} m; limite máximo permitido: ±${companyDoc.maxGpsAccuracyMeters} m). Solicite uma nova captura em zona aberta.`
      );
    }

    const candidateIds = assignedWorkplaceId
      ? [assignedWorkplaceId]
      : Array.from(new Set(companyDoc.workplaceIds));

    const fetchedWorkplaces = await Promise.all(
      candidateIds.map((id) => fetchWorkplaceForGeofence(id, parsed.data.companyId, req.rawToken!))
    );

    const activeGeofencedWorkplaces = fetchedWorkplaces.filter(
      (wp): wp is StoredWorkplaceDoc & { latitude: number; longitude: number } =>
        Boolean(wp && wp.active && wp.latitude !== null && wp.longitude !== null)
    );

    if (enforceGeofence) {
      if (!parsed.data.gps || latitude === null || longitude === null || accuracyMeters === null) {
        throw new GeofenceBlockedError(
          403,
          'GPS_REQUIRED',
          'A localização GPS é obrigatória para registar o ponto. Ative a localização do dispositivo e tente novamente.'
        );
      }

      if (activeGeofencedWorkplaces.length === 0) {
        throw new GeofenceBlockedError(
          403,
          'NO_GEOFENCED_WORKPLACE',
          assignedWorkplaceId
            ? 'O seu local de trabalho autorizado está inativo ou sem coordenadas GPS configuradas. Contacte o administrador.'
            : 'Nenhum local de trabalho ativo possui coordenadas GPS configuradas para validação de perímetro. Contacte o administrador.'
        );
      }

      let bestInside: { wp: StoredWorkplaceDoc; distance: number } | null = null;
      let nearest: { wp: StoredWorkplaceDoc; distance: number } | null = null;

      for (const wp of activeGeofencedWorkplaces) {
        const dist = calculateHaversineMeters(latitude, longitude, wp.latitude, wp.longitude);
        if (!nearest || dist < nearest.distance) {
          nearest = { wp, distance: dist };
        }
        if (dist <= wp.radiusMeters && (!bestInside || dist < bestInside.distance)) {
          bestInside = { wp, distance: dist };
        }
      }

      if (!bestInside) {
        const nearestDistRounded = nearest ? Math.round(nearest.distance) : null;
        throw new GeofenceBlockedError(
          403,
          'OUT_OF_GEOFENCE',
          nearest
            ? `Marcação bloqueada: encontra-se a ${nearestDistRounded} m de "${nearest.wp.name}", fora do raio autorizado de ${nearest.wp.radiusMeters} m.`
            : 'Marcação bloqueada: localização fora dos locais de trabalho autorizados.',
          nearest
            ? {
                nearestWorkplaceName: nearest.wp.name,
                distanceMeters: nearestDistRounded,
                allowedRadiusMeters: nearest.wp.radiusMeters,
              }
            : undefined
        );
      }

      gpsStatus = 'VALIDADO_PERIMETRO';
      geofenceStatus = 'DENTRO_PERIMETRO';
      workplaceId = bestInside.wp.id;
      workplaceName = bestInside.wp.name;
      distanceMeters = Math.round(bestInside.distance);
      geofenceRadiusMeters = bestInside.wp.radiusMeters;
    } else if (parsed.data.gps && latitude !== null && longitude !== null) {
      let bestInside: { wp: StoredWorkplaceDoc; distance: number } | null = null;
      for (const wp of activeGeofencedWorkplaces) {
        const dist = calculateHaversineMeters(latitude, longitude, wp.latitude, wp.longitude);
        if (dist <= wp.radiusMeters && (!bestInside || dist < bestInside.distance)) {
          bestInside = { wp, distance: dist };
        }
      }

      if (bestInside) {
        gpsStatus = 'VALIDADO_PERIMETRO';
        geofenceStatus = 'DENTRO_PERIMETRO';
        workplaceId = bestInside.wp.id;
        workplaceName = bestInside.wp.name;
        distanceMeters = Math.round(bestInside.distance);
        geofenceRadiusMeters = bestInside.wp.radiusMeters;
      } else {
        gpsStatus = 'CAPTURADO';
        geofenceStatus = activeGeofencedWorkplaces.length > 0 ? 'FORA_PERIMETRO' : 'SEM_PERIMETRO_ATIVO';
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

  recentPreparedPunches.set(punchDedupeKey, {
    type: parsed.data.type,
    recordedAtIso,
    recordedAtMs: nowMs,
    lisbonDateKey: lisbonToday.dateKey,
    clientRequestId: parsed.data.clientRequestId,
  });

  markTrackedPunchCompleted(parsed.data.companyId, decoded.uid, parsed.data.type, recordedAtIso);

  res.json({
    companyId: parsed.data.companyId,
    employeeUid: decoded.uid,
    type: parsed.data.type,
    source: parsed.data.source,
    recordedAtIso,
    gpsCapturedAtIso,
    timezone: 'Europe/Lisbon',
    gpsStatus,
    geofenceStatus,
    latitude,
    longitude,
    accuracyMeters,
    workplaceId,
    workplaceName,
    distanceMeters,
    geofenceRadiusMeters,
    verificationMethod,
    biometricCredentialId,
    biometricVerifiedAtIso,
    integrityHash,
    allowedNextTypes: getAllowedNextServerEntryTypes(parsed.data.type),
  });
});

// --- Módulo de Notificações Push PWA (Web Push + Lembretes de Esquecimento de Ponto) ---

const envVapidPublic = process.env.VAPID_PUBLIC_KEY?.trim();
const envVapidPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
const ephemeralVapidKeys =
  !envVapidPublic || !envVapidPrivate ? webpush.generateVAPIDKeys() : null;
const VAPID_PUBLIC_KEY = envVapidPublic || ephemeralVapidKeys!.publicKey;
const VAPID_PRIVATE_KEY = envVapidPrivate || ephemeralVapidKeys!.privateKey;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT?.trim() || 'mailto:suporte@pontodigital.pt';

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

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

interface TrackedEmployeeReminder {
  companyId: string;
  companyName: string;
  employeeUid: string;
  employeeName: string;
  pushRemindersEnabled: boolean;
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
  };
}

async function runFirestoreQueryRest(
  structuredQuery: Record<string, unknown>,
  userIdToken: string
): Promise<{ name: string; fields: FirestoreFieldMap }[]> {
  const res = await fetch(`${getFirestoreBaseUrl()}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${userIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    return [];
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
  userIdToken: string
): Promise<{ role: string; companyId: string | null; active: boolean } | null> {
  const res = await fetch(`${getFirestoreBaseUrl()}/users/${encodeURIComponent(uid)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${userIdToken}` },
  });
  if (!res.ok) return null;
  const docJson = (await res.json()) as { fields?: FirestoreFieldMap };
  const fields = docJson.fields;
  if (!fields) return null;

  return {
    role: fields.role?.stringValue ?? '',
    companyId: fields.companyId?.stringValue ?? null,
    active: Boolean(fields.active?.booleanValue),
  };
}

async function fetchCompanyPushConfigRest(
  companyId: string,
  userIdToken: string
): Promise<{
  name: string;
  status: string;
  pushRemindersEnabled: boolean;
  reminderGraceMinutes: number;
} | null> {
  const res = await fetch(`${getFirestoreBaseUrl()}/companies/${encodeURIComponent(companyId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${userIdToken}` },
  });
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
  userIdToken: string
): Promise<StoredScheduleDoc | null> {
  const res = await fetch(`${getFirestoreBaseUrl()}/schedules/${encodeURIComponent(scheduleId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${userIdToken}` },
  });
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

function parsePushSubscriptionDoc(name: string, fields: FirestoreFieldMap): StoredPushSubscriptionDoc | null {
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
  };
}

async function sendWebPushToSubscription(
  sub: StoredPushSubscriptionDoc,
  payload: { title: string; body: string; url: string; tag: string }
): Promise<{ ok: boolean; expired: boolean }> {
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
  entryType: 'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'SAIDA',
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

  if (startMin !== null && !params.hasEntradaToday && params.minutesOfDay >= startMin + params.graceMinutes) {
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
): Promise<void> {
  const dedupeKey = `${tracked.companyId}:${tracked.employeeUid}:${lisbonCtx.dateKey}:${dueType}`;
  if (sentReminderDedupe.has(dedupeKey)) return;

  const activeSubs = tracked.subscriptions.filter(
    (s) => s.enabled && s.vapidPublicKey === VAPID_PUBLIC_KEY
  );
  if (activeSubs.length === 0) return;

  sentReminderDedupe.set(dedupeKey, Date.now());

  const title =
    dueType === 'ENTRADA'
      ? `Lembrete de Entrada · ${tracked.companyName}`
      : `Lembrete de Saída · ${tracked.companyName}`;
  const body =
    dueType === 'ENTRADA'
      ? `Olá ${tracked.employeeName}, o seu turno começou às ${tracked.startTime ?? 'hora prevista'} e ainda não registou a entrada hoje.`
      : `Olá ${tracked.employeeName}, o seu turno terminou às ${tracked.endTime ?? 'hora prevista'} e falta registar a sua saída de hoje.`;

  const expiredIds = new Set<string>();
  for (const sub of activeSubs) {
    const result = await sendWebPushToSubscription(sub, {
      title,
      body,
      url: '/app/bater-ponto',
      tag: `ponto-${dueType.toLowerCase()}-${lisbonCtx.dateKey}`,
    });
    if (result.expired) {
      expiredIds.add(sub.id);
    }
  }

  if (expiredIds.size > 0) {
    tracked.subscriptions = tracked.subscriptions.filter((s) => !expiredIds.has(s.id));
  }
}

async function runTrackedReminderSweep(): Promise<void> {
  const lisbonCtx = getLisbonDateContext();
  const nowMs = Date.now();

  for (const [key, sentAt] of sentReminderDedupe.entries()) {
    if (nowMs - sentAt > 48 * 60 * 60 * 1000) {
      sentReminderDedupe.delete(key);
    }
  }

  for (const tracked of trackedEmployeeReminders.values()) {
    if (!tracked.pushRemindersEnabled) continue;
    if (tracked.lisbonDateKey !== lisbonCtx.dateKey) {
      tracked.lisbonDateKey = lisbonCtx.dateKey;
      tracked.hasEntradaToday = false;
      tracked.hasSaidaToday = false;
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
}

setInterval(() => {
  void runTrackedReminderSweep();
}, 60_000);

app.get('/api/push/vapid-public-key', requireFirebaseAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ publicKey: VAPID_PUBLIC_KEY });
});

const pushCompanySchema = z.object({
  companyId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
});

app.post('/api/push/test', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = pushCompanySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Identificador de empresa inválido.' });
    return;
  }

  const decoded = req.decodedToken!;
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
    req.rawToken!
  );

  const subscriptions = subDocs
    .map((d) => parsePushSubscriptionDoc(d.name, d.fields))
    .filter(
      (s): s is StoredPushSubscriptionDoc =>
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
  const expiredSubDocIds: string[] = [];

  for (const sub of subscriptions) {
    if (sub.vapidPublicKey !== VAPID_PUBLIC_KEY) {
      expiredSubDocIds.push(sub.id);
      failedCount += 1;
      continue;
    }

    const result = await sendWebPushToSubscription(sub, {
      title: 'Ponto Digital · Notificações ativas',
      body: 'Receberá lembretes automáticos neste dispositivo caso se esqueça de marcar o ponto.',
      url: '/app/bater-ponto',
      tag: 'ponto-digital-teste',
    });

    if (result.ok) {
      sentCount += 1;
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
    expiredSubDocIds,
  });
});

app.post('/api/push/sync-reminder-state', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = pushCompanySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Identificador de empresa inválido.' });
    return;
  }

  const decoded = req.decodedToken!;
  const companyId = parsed.data.companyId;
  const lisbonCtx = getLisbonDateContext();

  const [companyInfo, empDocs, entryDocs, subDocs] = await Promise.all([
    fetchCompanyPushConfigRest(companyId, req.rawToken!),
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
      req.rawToken!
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
      req.rawToken!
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
      req.rawToken!
    ),
  ]);

  if (!companyInfo || companyInfo.status === 'SUSPENSA') {
    res.status(403).json({ error: 'Empresa indisponível ou suspensa.' });
    return;
  }

  const matchingEmployee = empDocs.find((d) => d.fields.companyId?.stringValue === companyId);
  const employeeStatus = matchingEmployee?.fields.status?.stringValue ?? 'ATIVO';
  const employeeName = matchingEmployee?.fields.fullName?.stringValue ?? (decoded.name as string) ?? 'Colaborador';
  const scheduleId = matchingEmployee?.fields.scheduleId?.stringValue ?? null;

  const schedule =
    scheduleId && employeeStatus === 'ATIVO'
      ? await fetchScheduleRest(scheduleId, companyId, req.rawToken!)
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
    .filter(
      (s): s is StoredPushSubscriptionDoc =>
        Boolean(s && s.enabled && s.companyId === companyId)
    );

  const activeMatchingSubs = subscriptions.filter((s) => s.vapidPublicKey === VAPID_PUBLIC_KEY);
  const isTrackable = Boolean(
    companyInfo.pushRemindersEnabled &&
      employeeStatus === 'ATIVO' &&
      schedule &&
      schedule.active
  );

  const trackedKey = `${companyId}:${decoded.uid}`;
  if (isTrackable && schedule && activeMatchingSubs.length > 0) {
    trackedEmployeeReminders.set(trackedKey, {
      companyId,
      companyName: companyInfo.name,
      employeeUid: decoded.uid,
      employeeName,
      pushRemindersEnabled: companyInfo.pushRemindersEnabled,
      graceMinutes: companyInfo.reminderGraceMinutes,
      scheduleName: schedule.name,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      workDays: schedule.workDays,
      lisbonDateKey: lisbonCtx.dateKey,
      hasEntradaToday,
      hasSaidaToday,
      subscriptions: activeMatchingSubs,
      updatedAtMs: Date.now(),
    });
  } else {
    trackedEmployeeReminders.delete(trackedKey);
  }

  const overdueType =
    isTrackable && schedule
      ? evaluateReminderDueType({
          workDays: schedule.workDays,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          graceMinutes: companyInfo.reminderGraceMinutes,
          hasEntradaToday,
          hasSaidaToday,
          weekdayCode: lisbonCtx.weekdayCode,
          minutesOfDay: lisbonCtx.minutesOfDay,
        })
      : null;

  res.json({
    enabled: companyInfo.pushRemindersEnabled,
    graceMinutes: companyInfo.reminderGraceMinutes,
    scheduleName: schedule?.name ?? null,
    startTime: schedule?.startTime ?? null,
    endTime: schedule?.endTime ?? null,
    workDays: schedule?.workDays ?? [],
    hasEntradaToday,
    hasSaidaToday,
    overdueType,
    subscriptionCount: activeMatchingSubs.length,
    staleSubscriptionCount: subscriptions.length - activeMatchingSubs.length,
  });
});

const dispatchCompanyRemindersSchema = z.object({
  companyId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
  dryRun: z.boolean().optional(),
  targetEmployeeUid: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/).optional(),
  reminderType: z.enum(['ENTRADA', 'SAIDA']).optional(),
});

app.post('/api/push/dispatch-company-reminders', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = dispatchCompanyRemindersSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Parâmetros de envio de lembretes inválidos.' });
    return;
  }

  const decoded = req.decodedToken!;
  const { companyId, dryRun = false, targetEmployeeUid, reminderType } = parsed.data;

  const callerProfile = await fetchUserProfileRest(decoded.uid, req.rawToken!);
  const isSuperadminCaller = callerProfile?.active && callerProfile.role === 'SUPERADMIN';
  const isCompanyAdminCaller =
    callerProfile?.active &&
    callerProfile.role === 'ADMINISTRADOR' &&
    callerProfile.companyId === companyId;

  if (!isSuperadminCaller && !isCompanyAdminCaller) {
    res.status(403).json({
      error: 'Apenas administradores ativos da empresa ou superadministradores podem gerir lembretes Push.',
    });
    return;
  }

  const companyInfo = await fetchCompanyPushConfigRest(companyId, req.rawToken!);
  if (!companyInfo || companyInfo.status === 'SUSPENSA') {
    res.status(403).json({ error: 'Empresa indisponível ou suspensa.' });
    return;
  }

  const lisbonCtx = getLisbonDateContext();

  const scopeFilter = isSuperadminCaller
    ? {
        fieldFilter: {
          field: { fieldPath: 'companyId' },
          op: 'EQUAL',
          value: { stringValue: companyId },
        },
      }
    : {
        fieldFilter: {
          field: { fieldPath: 'adminUids' },
          op: 'ARRAY_CONTAINS',
          value: { stringValue: decoded.uid },
        },
      };

  const [empDocs, schedDocs, entryDocs, subDocs] = await Promise.all([
    runFirestoreQueryRest(
      { from: [{ collectionId: 'employees' }], where: scopeFilter, limit: 300 },
      req.rawToken!
    ),
    runFirestoreQueryRest(
      { from: [{ collectionId: 'schedules' }], where: scopeFilter, limit: 100 },
      req.rawToken!
    ),
    runFirestoreQueryRest(
      { from: [{ collectionId: 'timeEntries' }], where: scopeFilter, limit: 1000 },
      req.rawToken!
    ),
    runFirestoreQueryRest(
      { from: [{ collectionId: 'pushSubscriptions' }], where: scopeFilter, limit: 500 },
      req.rawToken!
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
  for (const empDoc of empDocs) {
    if (empDoc.fields.companyId?.stringValue !== companyId) continue;
    const uid = empDoc.fields.uid?.stringValue ?? '';
    const status = empDoc.fields.status?.stringValue ?? '';
    if (!uid || uid.startsWith('pendente-') || status !== 'ATIVO') continue;
    activeEmployees.push({
      uid,
      companyId,
      fullName: empDoc.fields.fullName?.stringValue ?? 'Colaborador',
      scheduleId: empDoc.fields.scheduleId?.stringValue ?? null,
      status,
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

  for (const emp of activeEmployees) {
    if (targetEmployeeUid && emp.uid !== targetEmployeeUid) continue;

    const schedule = emp.scheduleId ? schedulesById.get(emp.scheduleId) ?? null : null;
    const punches = todayPunchesByUid.get(emp.uid) ?? { entrada: false, saida: false };

    let missingType: 'ENTRADA' | 'SAIDA' | null = null;
    if (targetEmployeeUid) {
      if (reminderType) {
        missingType = reminderType;
      } else {
        missingType = !punches.entrada ? 'ENTRADA' : !punches.saida ? 'SAIDA' : null;
      }
    } else if (schedule && schedule.active) {
      missingType = evaluateReminderDueType({
        workDays: schedule.workDays,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        graceMinutes: companyInfo.reminderGraceMinutes,
        hasEntradaToday: punches.entrada,
        hasSaidaToday: punches.saida,
        weekdayCode: lisbonCtx.weekdayCode,
        minutesOfDay: lisbonCtx.minutesOfDay,
      });
    }

    if (!missingType) continue;

    const empSubs = (subsByUid.get(emp.uid) ?? []).filter(
      (s) => s.vapidPublicKey === VAPID_PUBLIC_KEY
    );
    const dedupeKey = `${companyId}:${emp.uid}:${lisbonCtx.dateKey}:${missingType}`;
    const alreadyNotifiedToday = sentReminderDedupe.has(dedupeKey);

    items.push({
      employeeUid: emp.uid,
      employeeName: emp.fullName,
      scheduleName: schedule?.name ?? null,
      startTime: schedule?.startTime ?? null,
      endTime: schedule?.endTime ?? null,
      missingType,
      subscriptionCount: empSubs.length,
      alreadyNotifiedToday,
    });

    if (dryRun) continue;
    if (!targetEmployeeUid && alreadyNotifiedToday) continue;
    if (empSubs.length === 0) continue;

    const title =
      missingType === 'ENTRADA'
        ? `Lembrete de Entrada · ${companyInfo.name}`
        : `Lembrete de Saída · ${companyInfo.name}`;
    const body =
      missingType === 'ENTRADA'
        ? `Olá ${emp.fullName}, ainda não registou a entrada de hoje${schedule ? ` (início previsto às ${schedule.startTime})` : ''}.`
        : `Olá ${emp.fullName}, ainda não registou a saída de hoje${schedule ? ` (saída prevista às ${schedule.endTime})` : ''}.`;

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

  res.json({
    companyPushEnabled: companyInfo.pushRemindersEnabled,
    graceMinutes: companyInfo.reminderGraceMinutes,
    lisbonTimeHHMM: lisbonCtx.timeHHMM,
    lisbonDatePT: lisbonCtx.dateDisplayPT,
    items,
    employeesNotified,
    sentCount,
    failedCount,
    expiredSubDocIds,
  });
});

const prepareReportSchema = z.object({
  companyId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
  title: z.string().min(3).max(140),
  periodLabel: z.string().min(4).max(40),
});

// Prepara estrutura de metadados para geração futura de relatórios PDF
app.post('/api/reports/blueprint', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = prepareReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Parâmetros de relatório inválidos.' });
    return;
  }

  const decoded = req.decodedToken!;
  res.json({
    companyId: parsed.data.companyId,
    title: parsed.data.title.trim(),
    periodLabel: parsed.data.periodLabel.trim(),
    format: 'PDF',
    status: 'GERADO',
    requestedByUid: decoded.uid,
    generatedAtIso: new Date().toISOString(),
  });
});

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
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[Ponto Digital] Servidor ativo na porta ${port} (Europe/Lisbon)`);
  });
}

void startServer();
