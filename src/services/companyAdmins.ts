import { User, createUserWithEmailAndPassword, deleteUser, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AdminModulePermissions,
  normalizeAdminModuleOverrides,
  validateAdminModuleOverridesPayload,
} from '../../shared/modules';
import { db, getProvisioningAuth } from '../config/firebase';
import { apiRequest, isApiBackendUnavailableError } from './api';
import { recordAuditEntry } from './audit';
import { assertActiveDeviceSession } from './sessionGuard';
import { AdminUsernameRecord, UserProfileRecord, UserRole } from '../types/domain';
import { mapFirebaseAuthError } from '../utils/firebaseAuthErrors';

export function normalizeAdminUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidAdminUsernameFormat(username: string): boolean {
  return /^[a-z0-9._\-]{3,40}$/.test(username);
}

export function buildSyntheticAdminEmail(username: string, companyId: string): string {
  const safeUsername = normalizeAdminUsername(username).replace(/[^a-z0-9._\-]/g, '');
  const safeCompany = companyId.toLowerCase().replace(/[^a-z0-9_\-]/g, '');
  return `${safeUsername}.${safeCompany}@adm.lt7ponto.pt`;
}

export async function checkAdminUsernameAvailable(rawUsername: string): Promise<boolean> {
  const username = normalizeAdminUsername(rawUsername);
  if (!isValidAdminUsernameFormat(username)) {
    return false;
  }
  const [adminSnap, appSnap] = await Promise.all([
    getDoc(doc(db, 'adminUsernames', username)),
    getDoc(doc(db, 'appUsernames', username)),
  ]);
  return !adminSnap.exists() && !appSnap.exists();
}

export async function syncCompanyAdminUids(params: {
  companyId: string;
  nextAdminUids: string[];
  callerUid: string;
}): Promise<string[]> {
  const { companyId, nextAdminUids, callerUid } = params;
  await assertActiveDeviceSession(callerUid);
  const normalizedUids = Array.from(
    new Set(nextAdminUids.filter((u): u is string => typeof u === 'string' && u.length > 0))
  ).slice(0, 25);

  await updateDoc(doc(db, 'companies', companyId), {
    adminUids: normalizedUids,
    updatedAt: serverTimestamp(),
  });

  const mutableCollections = [
    'employees',
    'workplaces',
    'schedules',
    'occurrences',
    'adminUsernames',
    'appUsernames',
    'timesheets',
    'signatures',
    'invitations',
  ];

  const refsToUpdate: ReturnType<typeof doc>[] = [];

  for (const colName of mutableCollections) {
    const snap = await getDocs(
      query(collection(db, colName), where('companyId', '==', companyId))
    ).catch(() => null);
    if (!snap) continue;
    for (const d of snap.docs) {
      const data = d.data() as { companyId?: string; status?: string };
      if (data.companyId !== companyId) continue;
      if (colName === 'timesheets' && data.status === 'ASSINADO') continue;
      if (colName === 'signatures' && data.status === 'CONCLUIDA') continue;
      refsToUpdate.push(d.ref);
    }
  }

  for (let i = 0; i < refsToUpdate.length; i += 350) {
    const slice = refsToUpdate.slice(i, i + 350);
    const batch = writeBatch(db);
    for (const ref of slice) {
      batch.update(ref, {
        adminUids: normalizedUids,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  return normalizedUids;
}

export async function createCompanyAdminAccount(params: {
  companyId: string;
  companyName: string;
  currentAdminUids: string[];
  fullName: string;
  username: string;
  password: string;
  phone?: string;
  jobTitle?: string;
  adminModules?: AdminModulePermissions | null;
  actor: {
    uid: string;
    role: UserRole;
    fullName: string;
    username?: string;
  };
}): Promise<{
  uid: string;
  username: string;
  nextAdminUids: string[];
  adminModules: AdminModulePermissions | null;
}> {
  const {
    companyId,
    companyName,
    currentAdminUids,
    fullName,
    username: rawUsername,
    password,
    phone,
    jobTitle,
    adminModules = null,
    actor,
  } = params;

  const username = normalizeAdminUsername(rawUsername);
  if (!isValidAdminUsernameFormat(username)) {
    throw new Error(
      'O nome de utilizador deve ter entre 3 e 40 carateres (letras minúsculas, números, ".", "_" ou "-").'
    );
  }
  if (fullName.trim().length < 2) {
    throw new Error('O nome completo do administrador é obrigatório.');
  }
  if (password.length < 6) {
    throw new Error('A palavra-passe deve ter pelo menos 6 carateres.');
  }
  if (currentAdminUids.length >= 25) {
    throw new Error('Limite máximo de 25 administradores ativos por empresa atingido.');
  }

  let normalizedAdminModules: AdminModulePermissions | null = null;
  if (adminModules !== null && adminModules !== undefined) {
    const validation = validateAdminModuleOverridesPayload(adminModules);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    normalizedAdminModules = validation.normalized;
  }

  await assertActiveDeviceSession(actor.uid);

  const usernameRef = doc(db, 'adminUsernames', username);
  const [existingUsernameSnap, existingAppUsernameSnap] = await Promise.all([
    getDoc(usernameRef),
    getDoc(doc(db, 'appUsernames', username)),
  ]);
  if (existingUsernameSnap.exists() || existingAppUsernameSnap.exists()) {
    throw new Error('Este nome de utilizador já está registado. Escolha outro identificador.');
  }

  const authEmail = buildSyntheticAdminEmail(username, companyId);
  const provisioningAuth = await getProvisioningAuth();

  let provisionedAuthUser: User | null = null;
  let newUid = '';
  let syncedUids: string[] = [];

  try {
    const credential = await createUserWithEmailAndPassword(provisioningAuth, authEmail, password);
    provisionedAuthUser = credential.user;
    newUid = credential.user.uid;

    const nextAdminUids = Array.from(new Set([...currentAdminUids, newUid])).slice(0, 25);

    const userPayload = {
      uid: newUid,
      fullName: fullName.trim().slice(0, 140),
      email: authEmail,
      username,
      authEmail,
      authMode: 'USERNAME_PASSWORD',
      ...(phone?.trim() ? { phone: phone.trim().slice(0, 30) } : {}),
      role: 'ADMINISTRADOR',
      companyId,
      jobTitle: jobTitle?.trim().slice(0, 100) || 'Administrador da Empresa',
      adminModules: normalizedAdminModules,
      active: true,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'users', newUid), userPayload);

    await setDoc(usernameRef, {
      uid: newUid,
      username,
      companyId,
      authEmail,
      active: true,
      createdByUid: actor.uid,
      adminUids: nextAdminUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    syncedUids = await syncCompanyAdminUids({
      companyId,
      nextAdminUids,
      callerUid: actor.uid,
    });

    await recordAuditEntry({
      companyId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: actor.fullName,
      actorUsername: actor.username,
      action: 'ADMIN_CRIADO',
      targetCollection: 'users',
      targetId: newUid,
      summary: `Administrador "${fullName.trim()}" (@${username}) criado na empresa ${companyName}.`,
      adminUids: syncedUids,
    });
  } catch (err) {
    if (provisionedAuthUser) {
      await deleteUser(provisionedAuthUser).catch(() => undefined);
    }
    throw new Error(mapFirebaseAuthError(err, 'PROVISION'));
  } finally {
    await signOut(provisioningAuth).catch(() => undefined);
  }

  return { uid: newUid, username, nextAdminUids: syncedUids, adminModules: normalizedAdminModules };
}

export async function updateCompanyAdminPermissions(params: {
  companyId: string;
  companyName: string;
  companyAdminUids: string[];
  targetProfile: UserProfileRecord;
  adminModules: AdminModulePermissions | null;
  actor: {
    uid: string;
    role: UserRole;
    fullName: string;
    username?: string;
  };
}): Promise<AdminModulePermissions | null> {
  const { companyId, companyName, companyAdminUids, targetProfile, adminModules, actor } = params;

  if (targetProfile.companyId !== companyId || targetProfile.role !== 'ADMINISTRADOR') {
    throw new Error('Administrador não pertence a esta empresa.');
  }
  if (actor.role !== 'SUPERADMIN' && targetProfile.uid === actor.uid) {
    throw new Error('Por segurança, não pode alterar os seus próprios blocos de acesso.');
  }

  let normalizedModules: AdminModulePermissions | null = null;
  if (adminModules !== null) {
    const validation = validateAdminModuleOverridesPayload(adminModules);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    normalizedModules = validation.normalized;
  }

  await assertActiveDeviceSession(actor.uid);

  await updateDoc(doc(db, 'users', targetProfile.uid), {
    adminModules: normalizedModules,
    updatedAt: serverTimestamp(),
  });

  await recordAuditEntry({
    companyId,
    actorUid: actor.uid,
    actorRole: actor.role,
    actorName: actor.fullName,
    actorUsername: actor.username,
    action: 'ADMIN_PERMISSOES_ATUALIZADAS',
    targetCollection: 'users',
    targetId: targetProfile.uid,
    summary: `Blocos de acesso de "${targetProfile.fullName}"${targetProfile.username ? ` (@${targetProfile.username})` : ''} atualizados na empresa ${companyName}.`,
    adminUids: companyAdminUids.slice(0, 25),
  });

  return normalizedModules;
}

export async function toggleCompanyAdminStatus(params: {
  companyId: string;
  currentAdminUids: string[];
  targetProfile: UserProfileRecord;
  nextActive: boolean;
  actor: {
    uid: string;
    role: UserRole;
    fullName: string;
    username?: string;
  };
}): Promise<string[]> {
  const { companyId, currentAdminUids, targetProfile, nextActive, actor } = params;

  if (targetProfile.uid === actor.uid && !nextActive) {
    throw new Error('Não pode desativar a sua própria conta de administrador.');
  }
  if (targetProfile.companyId !== companyId || targetProfile.role !== 'ADMINISTRADOR') {
    throw new Error('Administrador não pertence a esta empresa.');
  }

  await assertActiveDeviceSession(actor.uid);

  const nextAdminUids = nextActive
    ? Array.from(new Set([...currentAdminUids, targetProfile.uid])).slice(0, 25)
    : currentAdminUids.filter((u) => u !== targetProfile.uid);

  const revokedAtIso = nextActive ? null : new Date().toISOString();

  await updateDoc(doc(db, 'users', targetProfile.uid), {
    active: nextActive,
    revokedAtIso,
    updatedAt: serverTimestamp(),
  });

  if (targetProfile.username) {
    const usernameRef = doc(db, 'adminUsernames', normalizeAdminUsername(targetProfile.username));
    const snap = await getDoc(usernameRef);
    if (snap.exists()) {
      await updateDoc(usernameRef, {
        active: nextActive,
        adminUids: nextAdminUids,
        updatedAt: serverTimestamp(),
      });
    }
  }

  const syncedUids = await syncCompanyAdminUids({
    companyId,
    nextAdminUids,
    callerUid: actor.uid,
  });

  try {
    await apiRequest('/api/auth/revoke-user', {
      method: 'POST',
      body: JSON.stringify({
        targetUid: targetProfile.uid,
        companyId,
        disabled: !nextActive,
      }),
    });
  } catch (err) {
    if (!isApiBackendUnavailableError(err)) {
      console.warn('[LT7 Ponto] Falha ao sincronizar revogação de administrador:', err);
    }
  }

  await recordAuditEntry({
    companyId,
    actorUid: actor.uid,
    actorRole: actor.role,
    actorName: actor.fullName,
    actorUsername: actor.username,
    action: nextActive ? 'ADMIN_ATIVADO' : 'ADMIN_DESATIVADO',
    targetCollection: 'users',
    targetId: targetProfile.uid,
    summary: `Administrador "${targetProfile.fullName}"${targetProfile.username ? ` (@${targetProfile.username})` : ''} ${nextActive ? 'ativado' : 'desativado'}.`,
    adminUids: syncedUids,
  });

  return syncedUids;
}

export async function listCompanyAdmins(params: {
  companyId: string;
  companyAdminUids: string[];
  callerUid: string;
}): Promise<UserProfileRecord[]> {
  const { companyId, companyAdminUids, callerUid } = params;

  await assertActiveDeviceSession(callerUid);

  const [usersSnap, usernameSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), where('companyId', '==', companyId))),
    getDocs(query(collection(db, 'adminUsernames'), where('companyId', '==', companyId))).catch(
      () => null
    ),
  ]);

  const byUid = new Map<string, UserProfileRecord>();
  for (const d of usersSnap.docs) {
    const data = d.data() as UserProfileRecord;
    if (data.companyId !== companyId || data.role !== 'ADMINISTRADOR') continue;
    byUid.set(data.uid, {
      ...data,
      adminModules: normalizeAdminModuleOverrides(data.adminModules),
    });
  }

  const missingUids = new Set<string>(companyAdminUids);
  const usernameRecordsByUid = new Map<string, AdminUsernameRecord>();
  if (usernameSnap) {
    for (const d of usernameSnap.docs) {
      const rec = { id: d.id, ...d.data() } as AdminUsernameRecord;
      if (rec.companyId !== companyId) continue;
      missingUids.add(rec.uid);
      usernameRecordsByUid.set(rec.uid, rec);
    }
  }

  await Promise.all(
    Array.from(missingUids)
      .filter((uid) => !byUid.has(uid))
      .map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'users', uid));
          if (snap.exists()) {
            const data = snap.data() as UserProfileRecord;
            if (data.companyId === companyId && data.role === 'ADMINISTRADOR') {
              byUid.set(data.uid, {
                ...data,
                adminModules: normalizeAdminModuleOverrides(data.adminModules),
              });
              return;
            }
          }
        } catch {
          // fallback abaixo
        }
        const fallback = usernameRecordsByUid.get(uid);
        if (fallback) {
          byUid.set(fallback.uid, {
            uid: fallback.uid,
            fullName: fallback.username,
            email: fallback.authEmail,
            username: fallback.username,
            authEmail: fallback.authEmail,
            authMode: 'USERNAME_PASSWORD',
            role: 'ADMINISTRADOR',
            companyId: fallback.companyId,
            active: fallback.active,
            adminModules: null,
          });
        }
      })
  );

  return Array.from(byUid.values()).sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'));
}
