import {
  User,
  createUserWithEmailAndPassword,
  deleteUser,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  EmployeeModulePermissions,
  normalizeEmployeeModuleOverrides,
  validateEmployeeModuleOverridesPayload,
} from '../../shared/modules';
import { auth, db, getProvisioningAuth } from '../config/firebase';
import { SupportedLanguage } from '../i18n/translations';
import { EmployeeRecord, UserRole } from '../types/domain';
import { apiRequest, isApiBackendUnavailableError } from './api';
import { recordAuditEntry } from './audit';
import { applyCompensationRateUpdate } from './compensation';
import { assertActiveDeviceSession } from './sessionGuard';
import type { CompensationRateRecord } from '../types/domain';
import { mapFirebaseAuthError } from '../utils/firebaseAuthErrors';

async function notifyBackendRevokeUser(
  targetUid: string,
  companyId: string,
  disabled: boolean
): Promise<void> {
  if (!targetUid || targetUid.startsWith('pendente-')) return;
  try {
    await apiRequest('/api/auth/revoke-user', {
      method: 'POST',
      body: JSON.stringify({ targetUid, companyId, disabled }),
    });
  } catch (err) {
    if (!isApiBackendUnavailableError(err)) {
      console.warn('[LT7 Ponto] Falha ao sincronizar revogação de sessão no backend:', err);
    }
  }
}

export function isFirestorePermissionDeniedError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code?: unknown }).code).toLowerCase();
    if (code === 'permission-denied' || code.endsWith('/permission-denied')) {
      return true;
    }
  }
  return err instanceof Error && /missing or insufficient permissions/i.test(err.message);
}

async function safeGetDoc(ref: ReturnType<typeof doc>) {
  try {
    return await getDoc(ref);
  } catch (err) {
    if (isFirestorePermissionDeniedError(err)) {
      return null;
    }
    throw err;
  }
}

export async function syncEmployeeEmailInvitationSafe(params: {
  email: string;
  fullName: string;
  companyId: string;
  jobTitle?: string;
  adminUids: string[];
}): Promise<void> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (
    !cleanEmail ||
    cleanEmail.length < 5 ||
    cleanEmail.length > 160 ||
    !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanEmail) ||
    isSyntheticAuthEmail(cleanEmail)
  ) {
    return;
  }

  const safeFullName = params.fullName.trim().slice(0, 140);
  if (safeFullName.length < 2) return;
  const safeJobTitle = (params.jobTitle ?? '').trim().slice(0, 100);
  const safeAdmins = sanitizeEmployeeAdminUids(params.adminUids);
  const inviteRef = doc(db, 'invitations', cleanEmail);

  try {
    const existingSnap = await getDoc(inviteRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as { companyId?: string; role?: string };
      if (existingData.companyId === params.companyId && existingData.role === 'FUNCIONARIO') {
        await updateDoc(inviteRef, {
          fullName: safeFullName,
          jobTitle: safeJobTitle,
          adminUids: safeAdmins,
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }

    await setDoc(inviteRef, {
      email: cleanEmail,
      fullName: safeFullName,
      role: 'FUNCIONARIO',
      companyId: params.companyId,
      jobTitle: safeJobTitle,
      status: 'PENDENTE',
      adminUids: safeAdmins,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Company admins receive permission-denied on getDoc when the invite does not exist yet
    // because firestore.rules requires `resource != null` to prevent cross-tenant probing.
    if (isFirestorePermissionDeniedError(err)) {
      await setDoc(inviteRef, {
        email: cleanEmail,
        fullName: safeFullName,
        role: 'FUNCIONARIO',
        companyId: params.companyId,
        jobTitle: safeJobTitle,
        status: 'PENDENTE',
        adminUids: safeAdmins,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }
}

export function normalizeEmployeeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function sanitizeEmployeeAdminUids(adminUids?: string[] | null): string[] {
  if (!Array.isArray(adminUids)) return [];
  return Array.from(
    new Set(
      adminUids.filter(
        (uid): uid is string =>
          typeof uid === 'string' &&
          uid.length >= 1 &&
          uid.length <= 128 &&
          /^[a-zA-Z0-9_-]+$/.test(uid)
      )
    )
  ).slice(0, 25);
}

export function isValidEmployeeUsernameFormat(username: string): boolean {
  return /^[a-z0-9._-]{3,40}$/.test(username);
}

export function buildSyntheticEmployeeAuthEmail(
  username: string,
  companyId: string,
  reissueTag?: string
): string {
  const safeUsername = normalizeEmployeeUsername(username).replace(/[^a-z0-9._-]/g, '');
  const safeCompany = companyId.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const safeTag = reissueTag ? reissueTag.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  return safeTag
    ? `${safeUsername}.${safeTag}.${safeCompany}@usr.lt7ponto.pt`
    : `${safeUsername}.${safeCompany}@usr.lt7ponto.pt`;
}

export type EmployeeAccessStatus = 'SEM_ACESSO' | 'ATIVO' | 'SUSPENSO';

export function getEmployeeAccessStatus(
  employee: Pick<EmployeeRecord, 'uid' | 'accessActive'>
): EmployeeAccessStatus {
  if (!employee.uid || employee.uid.startsWith('pendente-')) {
    return 'SEM_ACESSO';
  }
  return (employee.accessActive ?? true) ? 'ATIVO' : 'SUSPENSO';
}

export function generateSecureTemporaryPassword(length = 12): string {
  const safeLen = Math.max(10, Math.min(24, length));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%*?';
  const all = upper + lower + digits + symbols;

  const bytes = new Uint32Array(safeLen);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Gerador criptográfico indisponível neste navegador.');
  }

  const chars: string[] = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];

  for (let i = 4; i < safeLen; i++) {
    chars.push(all[bytes[i] % all.length]);
  }

  // Embaralhar deterministicamente com os bytes criptográficos
  const shuffleBytes = new Uint32Array(chars.length);
  globalThis.crypto.getRandomValues(shuffleBytes);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffleBytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function isSyntheticAuthEmail(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  return lower.endsWith('@usr.lt7ponto.pt') || lower.endsWith('@adm.lt7ponto.pt');
}

export interface ValidateEmployeeAccessInputParams {
  createAccess: boolean;
  username: string;
  password: string;
  confirmPassword: string;
  language?: SupportedLanguage;
}

export function validateEmployeeAccessInput(params: ValidateEmployeeAccessInputParams): {
  ok: boolean;
  normalizedUsername: string;
  error?: string;
} {
  const en = params.language === 'en';
  if (!params.createAccess) {
    return { ok: true, normalizedUsername: '' };
  }

  const normalizedUsername = normalizeEmployeeUsername(params.username);
  if (!isValidEmployeeUsernameFormat(normalizedUsername)) {
    return {
      ok: false,
      normalizedUsername,
      error: en
        ? 'Username must be 3 to 40 characters (lowercase letters, numbers, ".", "_" or "-").'
        : 'O nome de utilizador deve ter entre 3 e 40 carateres (letras minúsculas, números, ".", "_" ou "-").',
    };
  }

  if (params.password.length < 6) {
    return {
      ok: false,
      normalizedUsername,
      error: en
        ? 'Initial password must be at least 6 characters.'
        : 'A palavra-passe inicial deve ter pelo menos 6 carateres.',
    };
  }

  if (params.password !== params.confirmPassword) {
    return {
      ok: false,
      normalizedUsername,
      error: en
        ? 'Password confirmation does not match the initial password.'
        : 'A confirmação da palavra-passe não coincide com a palavra-passe inicial.',
    };
  }

  return { ok: true, normalizedUsername };
}

export async function isUsernameGloballyAvailable(rawUsername: string): Promise<boolean> {
  const username = normalizeEmployeeUsername(rawUsername);
  if (!isValidEmployeeUsernameFormat(username)) {
    return false;
  }

  const [appSnap, adminSnap] = await Promise.all([
    getDoc(doc(db, 'appUsernames', username)),
    getDoc(doc(db, 'adminUsernames', username)),
  ]);

  return !appSnap.exists() && !adminSnap.exists();
}

export interface EmployeeActorContext {
  uid: string;
  role: UserRole;
  fullName: string;
  username?: string;
}

export interface CreateEmployeeWithOptionalAccessParams {
  companyId: string;
  companyName: string;
  adminUids: string[];
  companyNormalRateEur?: number;
  companyOvertimeRateEur?: number;
  existingRates: CompensationRateRecord[];
  employeeData: {
    fullName: string;
    email: string;
    phone: string;
    nif: string;
    jobTitle: string;
    department: string;
    employeeGroup: string;
    scheduleId: string | null;
    workplaceId: string | null;
    workplaceIds: string[];
    normalHourlyRateEur: number | null;
    overtimeHourlyRateEur: number | null;
    rateEffectiveFrom: string | null;
    applyImmediateRate: boolean;
    parsedNormalRate: number | null;
    parsedOvertimeRate: number | null;
    rawRateEffectiveFrom: string;
  };
  accessConfig?: {
    enabled: true;
    username: string;
    password: string;
    confirmPassword: string;
    accessActive: boolean;
    forcePasswordChange: boolean;
    employeeModules?: EmployeeModulePermissions | null;
  };
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}

export async function createEmployeeWithOptionalAccess(
  params: CreateEmployeeWithOptionalAccessParams
): Promise<{
  employeeId: string;
  uid: string;
  username: string | null;
  temporaryPassword: string | null;
}> {
  const { companyId, companyName, adminUids, employeeData, accessConfig, actor } = params;
  const lang = params.language ?? 'pt';
  const en = lang === 'en';

  await assertActiveDeviceSession(actor.uid);

  const empRef = doc(collection(db, 'employees'));
  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);

  let provisionedAuthUser: User | null = null;
  let batchCommitted = false;
  const provisioningAuth = accessConfig ? await getProvisioningAuth() : null;

  try {
    let linkedUid = `pendente-${empRef.id}`;
    let normalizedUsername: string | null = null;
    let authEmail = '';
    let accessActive = false;
    let forcePasswordChange = false;
    let normalizedEmployeeModules: EmployeeModulePermissions | null = null;

    if (accessConfig && provisioningAuth) {
      if (accessConfig.employeeModules !== null && accessConfig.employeeModules !== undefined) {
        const modValidation = validateEmployeeModuleOverridesPayload(accessConfig.employeeModules);
        if (!modValidation.valid) {
          throw new Error(modValidation.error);
        }
        normalizedEmployeeModules = modValidation.normalized;
      }

      const validation = validateEmployeeAccessInput({
        createAccess: true,
        username: accessConfig.username,
        password: accessConfig.password,
        confirmPassword: accessConfig.confirmPassword,
        language: lang,
      });
      if (!validation.ok) {
        throw new Error(validation.error);
      }

      normalizedUsername = validation.normalizedUsername;
      const available = await isUsernameGloballyAvailable(normalizedUsername);
      if (!available) {
        throw new Error(
          en
            ? `Username "@${normalizedUsername}" is already in use on the platform. Choose another identifier.`
            : `O nome de utilizador "@${normalizedUsername}" já está em utilização na plataforma. Escolha outro identificador.`
        );
      }

      authEmail = buildSyntheticEmployeeAuthEmail(normalizedUsername, companyId);
      const credential = await createUserWithEmailAndPassword(
        provisioningAuth,
        authEmail,
        accessConfig.password
      );
      provisionedAuthUser = credential.user;
      linkedUid = credential.user.uid;
      accessActive = accessConfig.accessActive;
      forcePasswordChange = accessConfig.forcePasswordChange;
    }

    const batch = writeBatch(db);

    const safeFullName = employeeData.fullName.trim().slice(0, 140);
    const safeEmail = employeeData.email.trim().toLowerCase().slice(0, 160);
    const safePhone = employeeData.phone.trim().slice(0, 30);
    const safeNif = employeeData.nif.trim();
    const safeJobTitle = employeeData.jobTitle.trim().slice(0, 100);
    const safeDepartment = employeeData.department.trim().slice(0, 100);
    const safeGroup = employeeData.employeeGroup.trim().slice(0, 100);
    const safeWorkplaceIds = Array.from(new Set(employeeData.workplaceIds)).slice(0, 50);
    const safeWorkplaceId = safeWorkplaceIds[0] ?? employeeData.workplaceId ?? null;

    const nowIso = new Date().toISOString();
    const newEmpPayload = {
      companyId,
      uid: linkedUid,
      fullName: safeFullName,
      email: safeEmail,
      phone: safePhone,
      nif: safeNif,
      jobTitle: safeJobTitle,
      department: safeDepartment,
      employeeGroup: safeGroup,
      scheduleId: employeeData.scheduleId,
      workplaceId: safeWorkplaceId,
      workplaceIds: safeWorkplaceIds,
      normalHourlyRateEur: employeeData.applyImmediateRate ? employeeData.parsedNormalRate : null,
      overtimeHourlyRateEur: employeeData.applyImmediateRate
        ? employeeData.parsedOvertimeRate
        : null,
      rateEffectiveFrom: employeeData.applyImmediateRate ? employeeData.rawRateEffectiveFrom : null,
      ...(normalizedUsername
        ? {
            username: normalizedUsername,
            temporaryPassword: accessConfig?.password ?? null,
            accessActive,
            forcePasswordChange,
            accessCreatedAtIso: nowIso,
            accessSuspendedAtIso: accessActive ? null : nowIso,
            accessRevokedAtIso: null,
            employeeModules: normalizedEmployeeModules,
            mobileOnly: true,
          }
        : {
            temporaryPassword: null,
            accessActive: false,
            forcePasswordChange: false,
            accessCreatedAtIso: null,
            accessSuspendedAtIso: null,
            employeeModules: normalizedEmployeeModules,
            mobileOnly: true,
          }),
      status: 'ATIVO' as const,
      adminUids: normalizedAdmins,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(empRef, newEmpPayload);

    if (normalizedUsername && provisionedAuthUser) {
      batch.set(doc(db, 'users', linkedUid), {
        uid: linkedUid,
        fullName: safeFullName,
        email: safeEmail || authEmail,
        username: normalizedUsername,
        authEmail,
        authMode: 'USERNAME_PASSWORD',
        ...(safePhone ? { phone: safePhone } : {}),
        role: 'FUNCIONARIO',
        companyId,
        ...(safeJobTitle ? { jobTitle: safeJobTitle } : {}),
        employeeModules: normalizedEmployeeModules,
        mobileOnly: true,
        active: accessActive,
        forcePasswordChange,
        createdByUid: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'appUsernames', normalizedUsername), {
        uid: linkedUid,
        username: normalizedUsername,
        role: 'FUNCIONARIO',
        companyId,
        employeeId: empRef.id,
        authEmail,
        active: accessActive,
        createdByUid: actor.uid,
        adminUids: normalizedAdmins,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    batchCommitted = true;

    if (!normalizedUsername && safeEmail.length > 0) {
      await syncEmployeeEmailInvitationSafe({
        email: safeEmail,
        fullName: safeFullName,
        companyId,
        jobTitle: safeJobTitle,
        adminUids: normalizedAdmins,
      });
    }

    // Remuneração inicial (se indicada) + Auditoria após confirmação atómica do lote
    if (employeeData.parsedNormalRate !== null && employeeData.parsedOvertimeRate !== null) {
      const empRecord: EmployeeRecord = {
        id: empRef.id,
        companyId,
        uid: linkedUid,
        fullName: employeeData.fullName,
        email: employeeData.email,
        phone: employeeData.phone,
        nif: employeeData.nif,
        jobTitle: employeeData.jobTitle,
        department: employeeData.department,
        employeeGroup: employeeData.employeeGroup,
        scheduleId: employeeData.scheduleId,
        workplaceId: employeeData.workplaceId,
        workplaceIds: employeeData.workplaceIds,
        normalHourlyRateEur: employeeData.applyImmediateRate ? employeeData.parsedNormalRate : null,
        overtimeHourlyRateEur: employeeData.applyImmediateRate
          ? employeeData.parsedOvertimeRate
          : null,
        rateEffectiveFrom: employeeData.applyImmediateRate
          ? employeeData.rawRateEffectiveFrom
          : null,
        username: normalizedUsername,
        accessActive,
        forcePasswordChange,
        status: 'ATIVO',
        adminUids: normalizedAdmins,
      };
      try {
        await applyCompensationRateUpdate({
          companyId,
          companyNormalRateEur: params.companyNormalRateEur,
          companyOvertimeRateEur: params.companyOvertimeRateEur,
          employees: [empRecord],
          existingRates: params.existingRates,
          normalHourlyRateEur: employeeData.parsedNormalRate,
          overtimeHourlyRateEur: employeeData.parsedOvertimeRate,
          effectiveFromDate: employeeData.rawRateEffectiveFrom,
          scope: 'INDIVIDUAL',
          reason: 'Remuneração inicial definida no registo do funcionário',
          adminUids: normalizedAdmins,
          actor,
        });
      } catch (compErr) {
        console.warn(
          '[LT7 Ponto] Funcionário criado, mas falhou o registo da taxa horária inicial:',
          compErr
        );
        throw new Error(
          en
            ? 'Employee record was created, but saving the initial hourly rate failed. Open the Compensation module to set the rate.'
            : 'O funcionário foi registado, mas não foi possível guardar a remuneração horária inicial. Atualize o valor na secção Remunerações.'
        );
      }
    }

    try {
      await recordAuditEntry({
        companyId,
        actorUid: actor.uid,
        actorRole: actor.role,
        actorName: actor.fullName,
        actorUsername: actor.username,
        action: 'FUNCIONARIO_REGISTADO',
        targetCollection: 'employees',
        targetId: empRef.id,
        summary:
          `Funcionário ${employeeData.fullName}${normalizedUsername ? ` (@${normalizedUsername})` : ''} registado na empresa ${companyName}.`.slice(
            0,
            290
          ),
        adminUids: normalizedAdmins,
      });

      if (normalizedUsername) {
        await recordAuditEntry({
          companyId,
          actorUid: actor.uid,
          actorRole: actor.role,
          actorName: actor.fullName,
          actorUsername: actor.username,
          action: 'FUNCIONARIO_ACESSO_CRIADO',
          targetCollection: 'users',
          targetId: linkedUid,
          summary:
            `Acesso ao aplicativo criado para ${employeeData.fullName} (@${normalizedUsername}, estado: ${accessActive ? 'ativo' : 'desativado'}).`.slice(
              0,
              290
            ),
          adminUids: normalizedAdmins,
        });
      }
    } catch (auditErr) {
      console.warn('[LT7 Ponto] Falha ao registar auditoria da criação de funcionário:', auditErr);
    }

    return {
      employeeId: empRef.id,
      uid: linkedUid,
      username: normalizedUsername,
      temporaryPassword: normalizedUsername && accessConfig ? accessConfig.password : null,
    };
  } catch (err) {
    // Reverter conta Firebase Auth criada apenas se o lote Firestore ainda não tiver sido confirmado
    if (provisionedAuthUser && !batchCommitted) {
      await deleteUser(provisionedAuthUser).catch(() => undefined);
    }
    if (batchCommitted && err instanceof Error) {
      throw err;
    }
    throw new Error(mapFirebaseAuthError(err, 'PROVISION', lang));
  } finally {
    if (provisioningAuth) {
      await signOut(provisioningAuth).catch(() => undefined);
    }
  }
}

export async function provisionAccessForExistingEmployee(params: {
  companyId: string;
  adminUids: string[];
  employee: EmployeeRecord;
  username: string;
  password: string;
  confirmPassword: string;
  accessActive: boolean;
  forcePasswordChange: boolean;
  employeeModules?: EmployeeModulePermissions | null;
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}): Promise<{
  uid: string;
  username: string;
  accessCreatedAtIso: string;
  temporaryPassword: string;
  employeeModules: EmployeeModulePermissions | null;
}> {
  const {
    companyId,
    adminUids,
    employee,
    username,
    password,
    confirmPassword,
    accessActive,
    forcePasswordChange,
    employeeModules,
    actor,
  } = params;
  const lang = params.language ?? 'pt';
  const en = lang === 'en';

  if (employee.companyId !== companyId) {
    throw new Error(
      en
        ? 'Employee does not belong to the selected company.'
        : 'Funcionário não pertence à empresa selecionada.'
    );
  }

  if (!employee.uid.startsWith('pendente-')) {
    throw new Error(
      en
        ? 'This employee already has an associated app access account.'
        : 'Este funcionário já possui uma conta de acesso associada.'
    );
  }

  const validation = validateEmployeeAccessInput({
    createAccess: true,
    username,
    password,
    confirmPassword,
    language: lang,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  let normalizedEmployeeModules: EmployeeModulePermissions | null =
    normalizeEmployeeModuleOverrides(
      employeeModules !== undefined ? employeeModules : employee.employeeModules
    );
  if (employeeModules !== null && employeeModules !== undefined) {
    const modValidation = validateEmployeeModuleOverridesPayload(employeeModules);
    if (!modValidation.valid) {
      throw new Error(modValidation.error);
    }
    normalizedEmployeeModules = modValidation.normalized;
  }

  await assertActiveDeviceSession(actor.uid);

  const normalizedUsername = validation.normalizedUsername;
  const available = await isUsernameGloballyAvailable(normalizedUsername);
  if (!available) {
    throw new Error(
      en
        ? `Username "@${normalizedUsername}" is already in use on the platform.`
        : `O nome de utilizador "@${normalizedUsername}" já está em utilização na plataforma.`
    );
  }

  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);
  const authEmail = buildSyntheticEmployeeAuthEmail(normalizedUsername, companyId);
  const provisioningAuth = await getProvisioningAuth();
  let provisionedAuthUser: User | null = null;
  let batchCommitted = false;
  const accessCreatedAtIso = new Date().toISOString();

  try {
    const credential = await createUserWithEmailAndPassword(provisioningAuth, authEmail, password);
    provisionedAuthUser = credential.user;
    const newUid = credential.user.uid;

    const batch = writeBatch(db);

    batch.set(doc(db, 'users', newUid), {
      uid: newUid,
      fullName: employee.fullName.slice(0, 140),
      email: employee.email || authEmail,
      username: normalizedUsername,
      authEmail,
      authMode: 'USERNAME_PASSWORD',
      ...(employee.phone ? { phone: employee.phone.slice(0, 30) } : {}),
      role: 'FUNCIONARIO',
      companyId,
      ...(employee.jobTitle ? { jobTitle: employee.jobTitle.slice(0, 100) } : {}),
      employeeModules: normalizedEmployeeModules,
      mobileOnly: true,
      active: accessActive,
      forcePasswordChange,
      accessDeleted: false,
      revokedAtIso: null,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'appUsernames', normalizedUsername), {
      uid: newUid,
      username: normalizedUsername,
      role: 'FUNCIONARIO',
      companyId,
      employeeId: employee.id,
      authEmail,
      active: accessActive,
      createdByUid: actor.uid,
      adminUids: normalizedAdmins,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'employees', employee.id), {
      uid: newUid,
      username: normalizedUsername,
      temporaryPassword: password,
      accessActive,
      forcePasswordChange,
      accessCreatedAtIso,
      accessSuspendedAtIso: accessActive ? null : accessCreatedAtIso,
      accessRevokedAtIso: null,
      employeeModules: normalizedEmployeeModules,
      mobileOnly: true,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    batchCommitted = true;

    try {
      await recordAuditEntry({
        companyId,
        actorUid: actor.uid,
        actorRole: actor.role,
        actorName: actor.fullName,
        actorUsername: actor.username,
        action: 'FUNCIONARIO_ACESSO_CRIADO',
        targetCollection: 'users',
        targetId: newUid,
        summary:
          `Acesso ao aplicativo criado para ${employee.fullName} (@${normalizedUsername}, papel FUNCIONARIO, exclusivo mobile).`.slice(
            0,
            290
          ),
        adminUids: normalizedAdmins,
      });
    } catch (auditErr) {
      console.warn('[LT7 Ponto] Falha ao registar auditoria da criação de acesso:', auditErr);
    }

    return {
      uid: newUid,
      username: normalizedUsername,
      accessCreatedAtIso,
      temporaryPassword: password,
      employeeModules: normalizedEmployeeModules,
    };
  } catch (err) {
    if (provisionedAuthUser && !batchCommitted) {
      await deleteUser(provisionedAuthUser).catch(() => undefined);
    }
    throw new Error(mapFirebaseAuthError(err, 'PROVISION', lang));
  } finally {
    await signOut(provisioningAuth).catch(() => undefined);
  }
}

export async function toggleEmployeeAppAccess(params: {
  companyId: string;
  adminUids: string[];
  employee: EmployeeRecord;
  nextAccessActive: boolean;
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}): Promise<{ accessSuspendedAtIso: string | null }> {
  const { companyId, adminUids, employee, nextAccessActive, actor } = params;
  const en = params.language === 'en';
  if (employee.companyId !== companyId) {
    throw new Error(
      en ? 'Employee does not belong to this company.' : 'Funcionário não pertence a esta empresa.'
    );
  }
  if (employee.uid.startsWith('pendente-')) {
    throw new Error(
      en
        ? 'This employee does not have app access created yet.'
        : 'Este funcionário ainda não possui acesso ao aplicativo criado.'
    );
  }

  await assertActiveDeviceSession(actor.uid);

  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);
  const accessSuspendedAtIso = nextAccessActive ? null : new Date().toISOString();
  const batch = writeBatch(db);

  const userRef = doc(db, 'users', employee.uid);
  const userSnap = await safeGetDoc(userRef);
  if (userSnap?.exists()) {
    batch.update(userRef, {
      active: nextAccessActive,
      revokedAtIso: accessSuspendedAtIso,
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'employees', employee.id), {
    accessActive: nextAccessActive,
    accessSuspendedAtIso,
    updatedAt: serverTimestamp(),
  });

  if (employee.username) {
    const normalizedUsername = normalizeEmployeeUsername(employee.username);
    if (isValidEmployeeUsernameFormat(normalizedUsername)) {
      const appUsernameRef = doc(db, 'appUsernames', normalizedUsername);
      const snap = await safeGetDoc(appUsernameRef);
      if (snap?.exists()) {
        batch.update(appUsernameRef, {
          active: nextAccessActive,
          adminUids: normalizedAdmins,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  await batch.commit();

  await notifyBackendRevokeUser(employee.uid, companyId, !nextAccessActive);

  try {
    await recordAuditEntry({
      companyId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: actor.fullName,
      actorUsername: actor.username,
      action: nextAccessActive ? 'FUNCIONARIO_ACESSO_REATIVADO' : 'FUNCIONARIO_ACESSO_SUSPENSO',
      targetCollection: 'users',
      targetId: employee.uid,
      summary:
        `Acesso ao aplicativo de ${employee.fullName}${employee.username ? ` (@${employee.username})` : ''} ${nextAccessActive ? 'reativado' : 'suspenso'} (histórico preservado).`.slice(
          0,
          290
        ),
      adminUids: normalizedAdmins,
    });
  } catch (auditErr) {
    console.warn('[LT7 Ponto] Falha ao registar auditoria da suspensão/reativação:', auditErr);
  }

  return { accessSuspendedAtIso };
}

export async function deleteEmployeeAppAccess(params: {
  companyId: string;
  adminUids: string[];
  employee: EmployeeRecord;
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}): Promise<{
  revokedUid: string;
  revokedAtIso: string;
  previousUids: string[];
}> {
  const { companyId, adminUids, employee, actor } = params;
  const en = params.language === 'en';
  if (employee.companyId !== companyId) {
    throw new Error(
      en
        ? 'Employee does not belong to the selected company.'
        : 'Funcionário não pertence à empresa selecionada.'
    );
  }
  if (!employee.uid || employee.uid.startsWith('pendente-')) {
    throw new Error(
      en
        ? 'This employee does not have app access to delete.'
        : 'Este funcionário não possui acesso ao aplicativo para excluir.'
    );
  }

  await assertActiveDeviceSession(actor.uid);

  const revokedUid = employee.uid;
  const revokedAtIso = new Date().toISOString();
  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);
  const previousUids = Array.from(
    new Set([...(Array.isArray(employee.previousUids) ? employee.previousUids : []), revokedUid])
  ).slice(-20);

  const batch = writeBatch(db);

  const userRef = doc(db, 'users', revokedUid);
  const userSnap = await safeGetDoc(userRef);
  if (userSnap?.exists()) {
    batch.update(userRef, {
      active: false,
      accessDeleted: true,
      revokedAtIso,
      updatedAt: serverTimestamp(),
    });
  }

  if (employee.username) {
    const normalizedUsername = normalizeEmployeeUsername(employee.username);
    if (isValidEmployeeUsernameFormat(normalizedUsername)) {
      const appUsernameRef = doc(db, 'appUsernames', normalizedUsername);
      const usernameSnap = await safeGetDoc(appUsernameRef);
      if (usernameSnap?.exists()) {
        batch.delete(appUsernameRef);
      }
    }
  }

  batch.update(doc(db, 'employees', employee.id), {
    uid: `pendente-${employee.id}`,
    username: null,
    temporaryPassword: null,
    accessActive: false,
    forcePasswordChange: false,
    accessCreatedAtIso: null,
    accessSuspendedAtIso: null,
    accessRevokedAtIso: revokedAtIso,
    previousUids,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  await notifyBackendRevokeUser(revokedUid, companyId, true);

  try {
    await recordAuditEntry({
      companyId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: actor.fullName,
      actorUsername: actor.username,
      action: 'FUNCIONARIO_ACESSO_EXCLUIDO',
      targetCollection: 'employees',
      targetId: employee.id,
      summary:
        `Acesso ao aplicativo de ${employee.fullName}${employee.username ? ` (@${employee.username})` : ''} excluído (registo e histórico de ponto preservados).`.slice(
          0,
          290
        ),
      adminUids: normalizedAdmins,
    });
  } catch (auditErr) {
    console.warn('[LT7 Ponto] Falha ao registar auditoria da exclusão de acesso:', auditErr);
  }

  return {
    revokedUid,
    revokedAtIso,
    previousUids,
  };
}

export async function forceEmployeePasswordChangeOnNextLogin(params: {
  companyId: string;
  adminUids: string[];
  employee: EmployeeRecord;
  force: boolean;
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}): Promise<void> {
  const { companyId, adminUids, employee, force, actor } = params;
  const en = params.language === 'en';
  if (employee.companyId !== companyId || employee.uid.startsWith('pendente-')) {
    throw new Error(
      en
        ? 'Employee does not have an active access account to configure.'
        : 'Funcionário sem conta de acesso ativa para configurar.'
    );
  }

  await assertActiveDeviceSession(actor.uid);

  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);
  const batch = writeBatch(db);

  const userRef = doc(db, 'users', employee.uid);
  const userSnap = await safeGetDoc(userRef);
  if (userSnap?.exists()) {
    batch.update(userRef, {
      forcePasswordChange: force,
      updatedAt: serverTimestamp(),
    });
  }
  batch.update(doc(db, 'employees', employee.id), {
    forcePasswordChange: force,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  try {
    await recordAuditEntry({
      companyId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: actor.fullName,
      actorUsername: actor.username,
      action: 'FUNCIONARIO_ALTERACAO_PASSWORD_FORCADA',
      targetCollection: 'users',
      targetId: employee.uid,
      summary: force
        ? `Alteração obrigatória de palavra-passe ativada no próximo login para ${employee.fullName}.`
        : `Obrigatoriedade de alteração de palavra-passe removida para ${employee.fullName}.`,
      adminUids: normalizedAdmins,
    });
  } catch (auditErr) {
    console.warn(
      '[LT7 Ponto] Falha ao registar auditoria da alteração de palavra-passe:',
      auditErr
    );
  }
}

export async function resetEmployeePassword(params: {
  companyId: string;
  adminUids: string[];
  employee: EmployeeRecord;
  mode: 'SEND_RESET_EMAIL' | 'WITH_CURRENT_PASSWORD' | 'FORCE_ON_NEXT_LOGIN';
  currentPassword?: string;
  newUsername?: string;
  newPassword?: string;
  confirmNewPassword?: string;
  forcePasswordChange?: boolean;
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}): Promise<{ message: string; username: string | null; temporaryPassword: string | null }> {
  const {
    companyId,
    adminUids,
    employee,
    mode,
    currentPassword,
    newUsername,
    newPassword,
    confirmNewPassword,
    forcePasswordChange = true,
    actor,
  } = params;
  const lang = params.language ?? 'pt';
  const en = lang === 'en';

  if (employee.companyId !== companyId || employee.uid.startsWith('pendente-')) {
    throw new Error(
      en
        ? 'This employee does not have an access account created.'
        : 'Este funcionário não tem conta de acesso criada.'
    );
  }

  await assertActiveDeviceSession(actor.uid);

  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);

  if (mode === 'FORCE_ON_NEXT_LOGIN') {
    await forceEmployeePasswordChangeOnNextLogin({
      companyId,
      adminUids: normalizedAdmins,
      employee,
      force: true,
      actor,
      language: lang,
    });
    return {
      message: en
        ? `Employee "${employee.fullName}" will be required to set a new password on next sign-in.`
        : `O colaborador "${employee.fullName}" será obrigado a definir uma nova palavra-passe no próximo início de sessão.`,
      username: employee.username ?? null,
      temporaryPassword: employee.temporaryPassword ?? null,
    };
  }

  if (mode === 'SEND_RESET_EMAIL') {
    const email = employee.email?.trim().toLowerCase() ?? '';
    if (!email || isSyntheticAuthEmail(email)) {
      throw new Error(
        en
          ? 'This employee does not have a personal email associated with authentication. Use "Create new password and/or username".'
          : 'Este colaborador não tem um e-mail pessoal associado à autenticação. Utilize "Criar nova senha e/ou utilizador".'
      );
    }
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'PASSWORD_RESET', lang));
    }
    await recordAuditEntry({
      companyId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: actor.fullName,
      actorUsername: actor.username,
      action: 'FUNCIONARIO_PASSWORD_REDEFINIDA',
      targetCollection: 'users',
      targetId: employee.uid,
      summary: `E-mail de reposição de palavra-passe enviado para ${employee.fullName}.`,
      adminUids: normalizedAdmins,
    });
    return {
      message: en
        ? `Password reset email sent to ${email}.`
        : `E-mail de reposição de palavra-passe enviado para ${email}.`,
      username: employee.username ?? null,
      temporaryPassword: employee.temporaryPassword ?? null,
    };
  }

  // mode === 'WITH_CURRENT_PASSWORD'
  const effectiveCurrentPassword = currentPassword?.trim()
    ? currentPassword
    : (employee.temporaryPassword ?? '');

  if (!effectiveCurrentPassword || !newPassword || !confirmNewPassword) {
    throw new Error(
      en
        ? 'Fill in the current password, new password, and confirmation.'
        : 'Preencha a palavra-passe atual, a nova palavra-passe e a confirmação.'
    );
  }
  if (newPassword.length < 6) {
    throw new Error(
      en
        ? 'The new password must be at least 6 characters.'
        : 'A nova palavra-passe deve ter pelo menos 6 carateres.'
    );
  }
  if (newPassword !== confirmNewPassword) {
    throw new Error(
      en
        ? 'New password confirmation does not match.'
        : 'A confirmação da nova palavra-passe não coincide.'
    );
  }

  const currentUsername = employee.username ? normalizeEmployeeUsername(employee.username) : null;
  const requestedUsername = newUsername?.trim()
    ? normalizeEmployeeUsername(newUsername)
    : currentUsername;

  if (requestedUsername && !isValidEmployeeUsernameFormat(requestedUsername)) {
    throw new Error(
      en
        ? 'Username must be 3 to 40 characters (lowercase letters, numbers, ".", "_" or "-").'
        : 'O nome de utilizador deve ter entre 3 e 40 carateres (letras minúsculas, números, ".", "_" ou "-").'
    );
  }

  const usernameChanged = Boolean(requestedUsername && requestedUsername !== currentUsername);
  if (usernameChanged && requestedUsername) {
    const available = await isUsernameGloballyAvailable(requestedUsername);
    if (!available) {
      throw new Error(
        en
          ? `Username "@${requestedUsername}" is already in use on the platform.`
          : `O nome de utilizador "@${requestedUsername}" já está em utilização na plataforma.`
      );
    }
  }

  const userSnap = await safeGetDoc(doc(db, 'users', employee.uid));
  const userData = userSnap?.exists()
    ? (userSnap.data() as { authEmail?: string; email?: string; active?: boolean })
    : null;
  const authEmail =
    userData?.authEmail ||
    (currentUsername ? buildSyntheticEmployeeAuthEmail(currentUsername, companyId) : '') ||
    employee.email ||
    '';

  if (!authEmail) {
    throw new Error(
      en
        ? 'Could not identify the employee authentication credential.'
        : 'Não foi possível identificar a credencial de autenticação do colaborador.'
    );
  }

  const provisioningAuth = await getProvisioningAuth();
  try {
    const cred = await signInWithEmailAndPassword(
      provisioningAuth,
      authEmail,
      effectiveCurrentPassword
    );
    await updatePassword(cred.user, newPassword);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'PASSWORD_UPDATE', lang));
  } finally {
    await signOut(provisioningAuth).catch(() => undefined);
  }

  const batch = writeBatch(db);
  if (userSnap?.exists()) {
    batch.update(doc(db, 'users', employee.uid), {
      ...(usernameChanged && requestedUsername ? { username: requestedUsername } : {}),
      forcePasswordChange,
      updatedAt: serverTimestamp(),
    });
  }
  batch.update(doc(db, 'employees', employee.id), {
    ...(usernameChanged && requestedUsername ? { username: requestedUsername } : {}),
    temporaryPassword: newPassword,
    forcePasswordChange,
    updatedAt: serverTimestamp(),
  });

  if (usernameChanged && requestedUsername) {
    if (currentUsername && isValidEmployeeUsernameFormat(currentUsername)) {
      const oldUsernameRef = doc(db, 'appUsernames', currentUsername);
      const oldUsernameSnap = await safeGetDoc(oldUsernameRef);
      if (oldUsernameSnap?.exists()) {
        batch.delete(oldUsernameRef);
      }
    }
    batch.set(doc(db, 'appUsernames', requestedUsername), {
      uid: employee.uid,
      username: requestedUsername,
      role: 'FUNCIONARIO',
      companyId,
      employeeId: employee.id,
      authEmail,
      active: employee.accessActive ?? userData?.active ?? true,
      createdByUid: actor.uid,
      adminUids: normalizedAdmins,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();

  try {
    await recordAuditEntry({
      companyId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: actor.fullName,
      actorUsername: actor.username,
      action: 'FUNCIONARIO_PASSWORD_REDEFINIDA',
      targetCollection: 'users',
      targetId: employee.uid,
      summary:
        `Credenciais de ${employee.fullName} atualizadas${usernameChanged && requestedUsername ? ` (novo utilizador @${requestedUsername})` : ''}${forcePasswordChange ? ' (troca exigida no próximo login)' : ''}.`.slice(
          0,
          290
        ),
      adminUids: normalizedAdmins,
    });
  } catch (auditErr) {
    console.warn('[LT7 Ponto] Falha ao registar auditoria da redefinição de senha:', auditErr);
  }

  return {
    message:
      usernameChanged && requestedUsername
        ? en
          ? `Username (@${requestedUsername}) and password for "${employee.fullName}" updated successfully.`
          : `Utilizador (@${requestedUsername}) e palavra-passe de "${employee.fullName}" atualizados com sucesso.`
        : en
          ? `Password for "${employee.fullName}" updated successfully.`
          : `Palavra-passe de "${employee.fullName}" atualizada com sucesso.`,
    username: requestedUsername ?? currentUsername,
    temporaryPassword: newPassword,
  };
}

function generateReissueTag(): string {
  const bytes = new Uint32Array(2);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    return `${Date.now().toString(36).slice(-4)}${(bytes[0] % 1296).toString(36)}`;
  }
  return Date.now().toString(36).slice(-5);
}

export async function reissueEmployeeCredentials(params: {
  companyId: string;
  adminUids: string[];
  employee: EmployeeRecord;
  newUsername: string;
  newPassword: string;
  confirmNewPassword: string;
  forcePasswordChange: boolean;
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}): Promise<{
  uid: string;
  username: string;
  temporaryPassword: string;
  accessCreatedAtIso: string;
  previousUids: string[];
  message: string;
}> {
  const {
    companyId,
    adminUids,
    employee,
    newUsername,
    newPassword,
    confirmNewPassword,
    forcePasswordChange,
    actor,
  } = params;
  const lang = params.language ?? 'pt';
  const en = lang === 'en';

  if (employee.companyId !== companyId) {
    throw new Error(
      en
        ? 'Employee does not belong to the selected company.'
        : 'Funcionário não pertence à empresa selecionada.'
    );
  }
  if (!employee.uid || employee.uid.startsWith('pendente-')) {
    throw new Error(
      en
        ? 'This employee does not have app access yet. Use "Create access".'
        : 'Este funcionário ainda não possui acesso criado. Utilize "Criar acesso".'
    );
  }

  const validation = validateEmployeeAccessInput({
    createAccess: true,
    username: newUsername,
    password: newPassword,
    confirmPassword: confirmNewPassword,
    language: lang,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  await assertActiveDeviceSession(actor.uid);

  const targetUsername = validation.normalizedUsername;
  const oldUsername = employee.username ? normalizeEmployeeUsername(employee.username) : null;

  if (targetUsername !== oldUsername) {
    const available = await isUsernameGloballyAvailable(targetUsername);
    if (!available) {
      throw new Error(
        en
          ? `Username "@${targetUsername}" is already in use on the platform.`
          : `O nome de utilizador "@${targetUsername}" já está em utilização na plataforma.`
      );
    }
  }

  const oldUid = employee.uid;
  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);
  const previousUids = Array.from(
    new Set([...(Array.isArray(employee.previousUids) ? employee.previousUids : []), oldUid])
  ).slice(-20);

  const authEmail = buildSyntheticEmployeeAuthEmail(
    targetUsername,
    companyId,
    generateReissueTag()
  );
  const provisioningAuth = await getProvisioningAuth();
  let provisionedAuthUser: User | null = null;
  let batchCommitted = false;
  const nowIso = new Date().toISOString();

  try {
    const credential = await createUserWithEmailAndPassword(
      provisioningAuth,
      authEmail,
      newPassword
    );
    provisionedAuthUser = credential.user;
    const newUid = credential.user.uid;

    const batch = writeBatch(db);

    const oldUserRef = doc(db, 'users', oldUid);
    const oldUserSnap = await safeGetDoc(oldUserRef);
    if (oldUserSnap?.exists()) {
      batch.update(oldUserRef, {
        active: false,
        accessDeleted: true,
        revokedAtIso: nowIso,
        updatedAt: serverTimestamp(),
      });
    }

    if (
      oldUsername &&
      oldUsername !== targetUsername &&
      isValidEmployeeUsernameFormat(oldUsername)
    ) {
      const oldUsernameRef = doc(db, 'appUsernames', oldUsername);
      const oldUsernameSnap = await safeGetDoc(oldUsernameRef);
      if (oldUsernameSnap?.exists()) {
        batch.delete(oldUsernameRef);
      }
    }

    const preservedEmployeeModules = normalizeEmployeeModuleOverrides(employee.employeeModules);

    batch.set(doc(db, 'users', newUid), {
      uid: newUid,
      fullName: employee.fullName.slice(0, 140),
      email: employee.email || authEmail,
      username: targetUsername,
      authEmail,
      authMode: 'USERNAME_PASSWORD',
      ...(employee.phone ? { phone: employee.phone.slice(0, 30) } : {}),
      role: 'FUNCIONARIO',
      companyId,
      ...(employee.jobTitle ? { jobTitle: employee.jobTitle.slice(0, 100) } : {}),
      employeeModules: preservedEmployeeModules,
      mobileOnly: true,
      active: true,
      forcePasswordChange,
      accessDeleted: false,
      revokedAtIso: null,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const targetUsernameRef = doc(db, 'appUsernames', targetUsername);
    const targetUsernameSnap =
      oldUsername === targetUsername ? await safeGetDoc(targetUsernameRef) : null;

    if (targetUsernameSnap?.exists()) {
      batch.update(targetUsernameRef, {
        uid: newUid,
        authEmail,
        active: true,
        adminUids: normalizedAdmins,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(targetUsernameRef, {
        uid: newUid,
        username: targetUsername,
        role: 'FUNCIONARIO',
        companyId,
        employeeId: employee.id,
        authEmail,
        active: true,
        createdByUid: actor.uid,
        adminUids: normalizedAdmins,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'employees', employee.id), {
      uid: newUid,
      username: targetUsername,
      temporaryPassword: newPassword,
      accessActive: true,
      forcePasswordChange,
      accessCreatedAtIso: nowIso,
      accessSuspendedAtIso: null,
      accessRevokedAtIso: null,
      mobileOnly: true,
      previousUids,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    batchCommitted = true;

    await notifyBackendRevokeUser(oldUid, companyId, true);

    try {
      await recordAuditEntry({
        companyId,
        actorUid: actor.uid,
        actorRole: actor.role,
        actorName: actor.fullName,
        actorUsername: actor.username,
        action: 'FUNCIONARIO_CREDENCIAIS_REEMITIDAS',
        targetCollection: 'users',
        targetId: newUid,
        summary:
          `Novas credenciais emitidas para ${employee.fullName} (@${targetUsername}) em recuperação de utilizador/palavra-passe.`.slice(
            0,
            290
          ),
        adminUids: normalizedAdmins,
      });
    } catch (auditErr) {
      console.warn('[LT7 Ponto] Falha ao registar auditoria de reemissão:', auditErr);
    }

    return {
      uid: newUid,
      username: targetUsername,
      temporaryPassword: newPassword,
      accessCreatedAtIso: nowIso,
      previousUids,
      message: en
        ? `New credentials issued for ${employee.fullName} (@${targetUsername}).`
        : `Novas credenciais criadas para ${employee.fullName} (@${targetUsername}).`,
    };
  } catch (err) {
    if (provisionedAuthUser && !batchCommitted) {
      await deleteUser(provisionedAuthUser).catch(() => undefined);
    }
    throw new Error(mapFirebaseAuthError(err, 'PROVISION', lang));
  } finally {
    await signOut(provisioningAuth).catch(() => undefined);
  }
}

export async function updateEmployeeModulePermissions(params: {
  companyId: string;
  adminUids: string[];
  employee: EmployeeRecord;
  employeeModules: EmployeeModulePermissions | null;
  actor: EmployeeActorContext;
  language?: SupportedLanguage;
}): Promise<EmployeeModulePermissions | null> {
  const { companyId, adminUids, employee, employeeModules, actor } = params;
  const en = params.language === 'en';

  if (employee.companyId !== companyId) {
    throw new Error(
      en
        ? 'Employee does not belong to the selected company.'
        : 'Funcionário não pertence à empresa selecionada.'
    );
  }

  let normalizedModules: EmployeeModulePermissions | null = null;
  if (employeeModules !== null) {
    const validation = validateEmployeeModuleOverridesPayload(employeeModules);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    normalizedModules = validation.normalized;
  }

  await assertActiveDeviceSession(actor.uid);

  const normalizedAdmins = sanitizeEmployeeAdminUids(adminUids);
  const batch = writeBatch(db);

  batch.update(doc(db, 'employees', employee.id), {
    employeeModules: normalizedModules,
    mobileOnly: true,
    updatedAt: serverTimestamp(),
  });

  if (employee.uid && !employee.uid.startsWith('pendente-')) {
    const userRef = doc(db, 'users', employee.uid);
    const userSnap = await safeGetDoc(userRef);
    if (userSnap?.exists()) {
      batch.update(userRef, {
        employeeModules: normalizedModules,
        mobileOnly: true,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();

  try {
    await recordAuditEntry({
      companyId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: actor.fullName,
      actorUsername: actor.username,
      action: 'FUNCIONARIO_MODULOS_ATUALIZADOS',
      targetCollection: 'employees',
      targetId: employee.id,
      summary:
        `Módulos mobile de "${employee.fullName}"${employee.username ? ` (@${employee.username})` : ''} atualizados na empresa.`.slice(
          0,
          290
        ),
      adminUids: normalizedAdmins,
    });
  } catch (auditErr) {
    console.warn('[LT7 Ponto] Falha ao registar auditoria dos módulos do funcionário:', auditErr);
  }

  return normalizedModules;
}
