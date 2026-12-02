import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  User,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AppModuleKey,
  ModulePermissionsState,
  createDefaultModulePermissions,
  createLockedDownModulePermissions,
  isModuleEnabledForRole,
  parsePersistedModulePermissions,
  validateStrictModulePermissionsPayload,
} from '../../shared/modules';
import {
  SESSION_LOGGED_OUT_MARKER,
  SESSION_REPLACED_MESSAGE_EN,
  SESSION_REPLACED_MESSAGE_PT,
  isValidSessionTokenFormat,
} from '../../shared/sessionControl';
import { auth, db, googleProvider, handleFirestoreError } from '../config/firebase';
import { normalizeLanguage, translate } from '../i18n/translations';
import {
  ApiError,
  apiRequest,
  isApiBackendUnavailableError,
  registerSessionReplacedHandler,
} from '../services/api';
import { recordAuditEntry } from '../services/audit';
import {
  ImpersonationSession,
  auditImpersonationEnd,
  auditImpersonationStart,
  createImpersonationSessionPayload,
  loadStoredImpersonationSession,
  saveStoredImpersonationSession,
} from '../services/impersonation';
import {
  clearStoredDeviceSessionId,
  generateDeviceSessionId,
  getCurrentDeviceSessionLabel,
  getStoredDeviceSessionId,
  setStoredDeviceSessionId,
} from '../services/session';
import { assertActiveDeviceSession } from '../services/sessionGuard';
import {
  AdminUsernameRecord,
  AppUsernameRecord,
  CompanyRecord,
  EmployeeRecord,
  OperationType,
  UserProfileRecord,
  UserSessionRecord,
} from '../types/domain';
import { extractFirebaseAuthErrorCode } from '../utils/firebaseAuthErrors';
import { isEmployeeMobileDeviceAllowed } from '../utils/experienceMode';

const SUPERADMIN_EMAIL = 'lucas.torres9158@gmail.com';
const SUPERADMIN_COMPANY_STORAGE_KEY = 'pd_superadmin_company_id';
const PLATFORM_SEED_SESSION_KEY = 'lt7_platform_seeded_v1';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfileRecord | null;
  company: CompanyRecord | null;
  employeeRecord: EmployeeRecord | null;
  effectiveEmployeeRecord: EmployeeRecord | null;
  effectiveEmployeeUid: string | null;
  effectiveEmployeeName: string;
  impersonationSession: ImpersonationSession | null;
  isImpersonating: boolean;
  isSuperadmin: boolean;
  availableCompanies: CompanyRecord[];
  selectedCompanyId: string | null;
  selectCompany: (companyId: string) => void;
  startEmployeePreview: (
    targetCompany: CompanyRecord,
    targetEmployee: EmployeeRecord
  ) => Promise<void>;
  startCompanyAdminAccess: (targetCompany: CompanyRecord) => Promise<void>;
  exitEnvironmentAccess: () => Promise<void>;
  reloadCompanies: () => Promise<void>;
  modulePermissions: ModulePermissionsState;
  isModuleEnabled: (moduleKey: AppModuleKey) => boolean;
  updateModulePermissions: (nextPermissions: ModulePermissionsState) => Promise<void>;
  loading: boolean;
  authError: string | null;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  loginWithIdentifier: (identifier: string, password: string) => Promise<void>;
  recoverPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function seedDefaultPlatformData(superadminUid: string): Promise<void> {
  try {
    if (window.sessionStorage.getItem(PLATFORM_SEED_SESSION_KEY) === '1') {
      return;
    }
  } catch {
    // Ignorar erros de armazenamento privado
  }

  const settingsRef = doc(db, 'globalSettings', 'default');
  const modulesRef = doc(db, 'modulePermissions', 'default');

  const [plansSnap, settingsSnap, modulesSnap] = await Promise.all([
    getDocs(collection(db, 'plans')),
    getDoc(settingsRef),
    getDoc(modulesRef),
  ]);

  const tasks: Promise<unknown>[] = [];

  if (plansSnap.empty) {
    const defaultPlans = [
      {
        id: 'starter',
        name: 'Starter',
        monthlyPriceEur: 29,
        maxEmployees: 15,
        features: ['Até 15 funcionários', 'PWA mobile e painel web', 'Auditoria base'],
        active: true,
      },
      {
        id: 'profissional',
        name: 'Profissional',
        monthlyPriceEur: 69,
        maxEmployees: 60,
        features: [
          'Até 60 funcionários',
          'Locais com perímetro GPS',
          'Relatórios PDF e assinaturas',
        ],
        active: true,
      },
      {
        id: 'enterprise',
        name: 'Enterprise',
        monthlyPriceEur: 149,
        maxEmployees: 250,
        features: ['Até 250 funcionários', 'Múltiplas sedes', 'Suporte prioritário PT-PT'],
        active: true,
      },
    ];

    for (const plan of defaultPlans) {
      tasks.push(
        setDoc(doc(db, 'plans', plan.id), {
          name: plan.name,
          monthlyPriceEur: plan.monthlyPriceEur,
          maxEmployees: plan.maxEmployees,
          features: plan.features,
          active: plan.active,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  if (!settingsSnap.exists()) {
    tasks.push(
      setDoc(settingsRef, {
        defaultTimezone: 'Europe/Lisbon',
        defaultCurrency: 'EUR',
        auditRetentionDays: 1825,
        requireGpsByDefault: true,
        updatedByUid: superadminUid,
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (!modulesSnap.exists()) {
    const defaults = createDefaultModulePermissions();
    tasks.push(
      setDoc(modulesRef, {
        ...defaults,
        updatedByUid: superadminUid,
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }

  try {
    window.sessionStorage.setItem(PLATFORM_SEED_SESSION_KEY, '1');
  } catch {
    // Ignorar erros de armazenamento privado
  }
}

function getStoredSuperadminCompanyId(): string | null {
  try {
    return window.localStorage.getItem(SUPERADMIN_COMPANY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredSuperadminCompanyId(companyId: string | null): void {
  try {
    if (companyId) {
      window.localStorage.setItem(SUPERADMIN_COMPANY_STORAGE_KEY, companyId);
    } else {
      window.localStorage.removeItem(SUPERADMIN_COMPANY_STORAGE_KEY);
    }
  } catch {
    // Ignorar erros de armazenamento privado
  }
}

function resolveGuestLanguage() {
  try {
    return normalizeLanguage(window.localStorage.getItem('lt7_lang_guest'));
  } catch {
    return 'pt' as const;
  }
}

function getSessionReplacedMessage(lang: 'pt' | 'en'): string {
  return lang === 'en' ? SESSION_REPLACED_MESSAGE_EN : SESSION_REPLACED_MESSAGE_PT;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [rawProfile, setRawProfile] = useState<UserProfileRecord | null>(null);
  const [memberCompany, setMemberCompany] = useState<CompanyRecord | null>(null);
  const [availableCompanies, setAvailableCompanies] = useState<CompanyRecord[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(() =>
    getStoredSuperadminCompanyId()
  );
  const [myEmployeeDocs, setMyEmployeeDocs] = useState<EmployeeRecord[]>([]);
  const [modulePermissions, setModulePermissions] = useState<ModulePermissionsState>(() =>
    createLockedDownModulePermissions()
  );
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [impersonationSession, setImpersonationSession] = useState<ImpersonationSession | null>(
    null
  );
  const [impersonatedEmployeeRecord, setImpersonatedEmployeeRecord] =
    useState<EmployeeRecord | null>(null);

  const lastLoginIdentifierRef = useRef<string | null>(null);
  const pendingNewLoginRef = useRef(false);
  const claimingSessionRef = useRef(false);
  const pendingAuthErrorRef = useRef<string | null>(null);
  const revalidationInFlightRef = useRef<Promise<void> | null>(null);

  const forceSignOutWithError = useCallback(async (uid: string | null, message: string) => {
    pendingAuthErrorRef.current = message;
    if (uid) {
      clearStoredDeviceSessionId(uid);
    }
    setRawProfile(null);
    setMemberCompany(null);
    setAvailableCompanies([]);
    setMyEmployeeDocs([]);
    setImpersonationSession(null);
    setImpersonatedEmployeeRecord(null);
    saveStoredImpersonationSession(null);
    setAuthError(message);
    await signOut(auth).catch(() => undefined);
  }, []);

  const claimOrValidateDeviceSession = useCallback(
    async (uid: string, forceClaimNewSession: boolean, userLang: 'pt' | 'en'): Promise<boolean> => {
      const sessionRef = doc(db, 'userSessions', uid);
      const localSessionId = getStoredDeviceSessionId(uid);
      const deviceLabel = getCurrentDeviceSessionLabel();

      if (forceClaimNewSession) {
        const nextSessionId = generateDeviceSessionId();
        claimingSessionRef.current = true;
        try {
          setStoredDeviceSessionId(uid, nextSessionId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(sessionRef);
            const currentVersion =
              snap.exists() && typeof snap.data()?.version === 'number'
                ? (snap.data().version as number)
                : 0;
            const nextVersion = currentVersion + 1;
            const nowIso = new Date().toISOString();

            tx.set(sessionRef, {
              uid,
              activeSessionId: nextSessionId,
              version: nextVersion,
              deviceLabel,
              issuedAtIso: nowIso,
              updatedAt: serverTimestamp(),
            });
          });
          return true;
        } finally {
          claimingSessionRef.current = false;
        }
      }

      // Restauração de sessão após recarregar página/app ou reconexão (fail-closed se documento ausente)
      if (!localSessionId || !isValidSessionTokenFormat(localSessionId)) {
        await forceSignOutWithError(uid, getSessionReplacedMessage(userLang));
        return false;
      }

      claimingSessionRef.current = true;
      try {
        const outcome = await runTransaction(db, async (tx) => {
          const snap = await tx.get(sessionRef);
          if (!snap.exists()) {
            return { allowed: false as const };
          }

          const existing = snap.data() as Partial<UserSessionRecord>;
          if (
            !existing.activeSessionId ||
            existing.activeSessionId === SESSION_LOGGED_OUT_MARKER ||
            existing.activeSessionId !== localSessionId
          ) {
            return { allowed: false as const };
          }

          return { allowed: true as const, sessionId: localSessionId };
        });

        if (!outcome.allowed) {
          await forceSignOutWithError(uid, getSessionReplacedMessage(userLang));
          return false;
        }

        setStoredDeviceSessionId(uid, outcome.sessionId);
        return true;
      } finally {
        claimingSessionRef.current = false;
      }
    },
    [forceSignOutWithError]
  );

  const fetchAllCompaniesForSuperadmin = useCallback(async (preferredId?: string | null) => {
    const snap = await getDocs(collection(db, 'companies'));
    const list = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as CompanyRecord)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));

    setAvailableCompanies(list);

    const candidateId = preferredId ?? getStoredSuperadminCompanyId();
    const matched = candidateId ? list.find((c) => c.id === candidateId) : undefined;
    const fallback = list.find((c) => c.status === 'ATIVA') ?? list[0] ?? null;
    const nextId = matched?.id ?? fallback?.id ?? null;

    setSelectedCompanyId(nextId);
    setStoredSuperadminCompanyId(nextId);
  }, []);

  const loadUserContext = useCallback(
    async (user: User | null) => {
      if (!user) {
        setRawProfile(null);
        setMemberCompany(null);
        setAvailableCompanies([]);
        setMyEmployeeDocs([]);
        setImpersonationSession(null);
        setImpersonatedEmployeeRecord(null);
        saveStoredImpersonationSession(null);
        setModulePermissions(createLockedDownModulePermissions());

        if (pendingAuthErrorRef.current) {
          setAuthError(pendingAuthErrorRef.current);
          pendingAuthErrorRef.current = null;
        } else {
          setAuthError(null);
        }
        setLoading(false);
        return;
      }

      setLoading(true);
      setAuthError(null);
      pendingAuthErrorRef.current = null;

      const isExplicitNewLogin = pendingNewLoginRef.current;
      pendingNewLoginRef.current = false;
      const loginIdentifier = lastLoginIdentifierRef.current;
      lastLoginIdentifierRef.current = null;

      try {
        const emailLower = (user.email ?? '').trim().toLowerCase();
        const userRef = doc(db, 'users', user.uid);
        let [userSnap, initialModulesSnap] = await Promise.all([
          getDoc(userRef),
          getDocFromServer(doc(db, 'modulePermissions', 'default')).catch(() => null),
        ]);

        const parsedInitialModules = initialModulesSnap?.exists()
          ? parsePersistedModulePermissions(initialModulesSnap.data())
          : null;
        if (parsedInitialModules) {
          setModulePermissions(parsedInitialModules);
        } else {
          setModulePermissions(createLockedDownModulePermissions());
        }

        // Arranque automático para Superadministrador ou reivindicação de convite verificado
        if (!userSnap.exists()) {
          if (emailLower === SUPERADMIN_EMAIL && user.emailVerified) {
            await setDoc(userRef, {
              uid: user.uid,
              fullName: user.displayName?.trim() || 'Superadministrador',
              email: emailLower,
              role: 'SUPERADMIN',
              companyId: null,
              jobTitle: 'Administração Global',
              active: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            userSnap = await getDoc(userRef);
          } else if (emailLower && user.emailVerified) {
            const inviteRef = doc(db, 'invitations', emailLower);
            const inviteSnap = await getDoc(inviteRef);
            if (inviteSnap.exists() && inviteSnap.data().status === 'PENDENTE') {
              const invite = inviteSnap.data() as {
                fullName: string;
                role: 'ADMINISTRADOR' | 'FUNCIONARIO';
                companyId: string;
                jobTitle?: string;
              };

              await setDoc(userRef, {
                uid: user.uid,
                fullName: invite.fullName,
                email: emailLower,
                role: invite.role,
                companyId: invite.companyId,
                ...(invite.jobTitle ? { jobTitle: invite.jobTitle } : {}),
                active: true,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });

              if (invite.role === 'ADMINISTRADOR') {
                await updateDoc(doc(db, 'companies', invite.companyId), {
                  adminUids: arrayUnion(user.uid),
                  updatedAt: serverTimestamp(),
                });
              } else if (invite.role === 'FUNCIONARIO') {
                const empSnap = await getDocs(
                  query(collection(db, 'employees'), where('email', '==', emailLower))
                );
                await Promise.all(
                  empSnap.docs.map((empDoc) =>
                    updateDoc(empDoc.ref, {
                      uid: user.uid,
                      updatedAt: serverTimestamp(),
                    })
                  )
                );
              }

              await updateDoc(inviteRef, {
                status: 'ACEITE',
                updatedAt: serverTimestamp(),
              });

              userSnap = await getDoc(userRef);
            }
          }
        }

        const guestLang = resolveGuestLanguage();

        if (!userSnap.exists()) {
          await forceSignOutWithError(user.uid, translate(guestLang, 'auth.login.noProfile'));
          return;
        }

        const loadedProfile = userSnap.data() as UserProfileRecord;
        const userLang = loadedProfile.preferredLanguage
          ? normalizeLanguage(loadedProfile.preferredLanguage)
          : guestLang;

        if (!loadedProfile.active || loadedProfile.accessDeleted) {
          await forceSignOutWithError(
            user.uid,
            translate(userLang, 'auth.login.accountDeactivated')
          );
          return;
        }

        if (loadedProfile.authMode !== 'USERNAME_PASSWORD' && !user.emailVerified) {
          await forceSignOutWithError(
            user.uid,
            userLang === 'en'
              ? 'Please verify your email address before accessing the platform.'
              : 'Confirme o seu e-mail antes de aceder à plataforma.'
          );
          return;
        }

        // Controlo atómico de sessão única (substitui sessão anterior se for um novo login)
        const sessionValid = await claimOrValidateDeviceSession(
          user.uid,
          isExplicitNewLogin,
          userLang
        );
        if (!sessionValid) {
          return;
        }

        // Validação de token + sessão no backend Node.js em paralelo com carregamento inicial de dados
        const verifyPromise = apiRequest('/api/auth/verify-session', {
          method: 'POST',
          body: JSON.stringify(loginIdentifier ? { identifier: loginIdentifier } : {}),
        }).catch((verifyErr) => {
          if (isApiBackendUnavailableError(verifyErr)) {
            console.warn(
              '[LT7 Ponto] Servidor Node.js indisponível para /api/auth/verify-session; a validar sessão diretamente com Firebase.'
            );
            return null;
          }
          throw verifyErr;
        });

        if (loadedProfile.role === 'SUPERADMIN') {
          if (!parsedInitialModules) {
            setModulePermissions(createDefaultModulePermissions());
          }
          const storedPreview = loadStoredImpersonationSession();
          const empPreviewPromise =
            storedPreview && storedPreview.startedByUid === user.uid
              ? getDoc(doc(db, 'employees', storedPreview.employeeId)).catch(() => null)
              : Promise.resolve(null);

          const [, , , empPreviewSnap, ownEmpSnap] = await Promise.all([
            verifyPromise,
            seedDefaultPlatformData(user.uid),
            fetchAllCompaniesForSuperadmin(storedPreview?.companyId),
            empPreviewPromise,
            getDocs(query(collection(db, 'employees'), where('uid', '==', user.uid))).catch(
              () => null
            ),
          ]);

          setRawProfile(loadedProfile);
          setMemberCompany(null);

          if (storedPreview && storedPreview.startedByUid === user.uid) {
            setImpersonationSession(storedPreview);
            setImpersonatedEmployeeRecord(
              empPreviewSnap?.exists()
                ? ({ id: empPreviewSnap.id, ...empPreviewSnap.data() } as EmployeeRecord)
                : null
            );
          } else {
            setImpersonationSession(null);
            setImpersonatedEmployeeRecord(null);
            saveStoredImpersonationSession(null);
          }

          setMyEmployeeDocs(
            ownEmpSnap
              ? ownEmpSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
              : []
          );
        } else {
          setAvailableCompanies([]);
          setImpersonationSession(null);
          setImpersonatedEmployeeRecord(null);
          saveStoredImpersonationSession(null);

          if (loadedProfile.companyId) {
            const companyPath = `companies/${loadedProfile.companyId}`;
            const companyPromise = getDoc(doc(db, 'companies', loadedProfile.companyId)).catch(
              (err) => {
                handleFirestoreError(err, OperationType.GET, companyPath);
                return null;
              }
            );
            const employeesPromise =
              loadedProfile.role === 'FUNCIONARIO'
                ? getDocs(query(collection(db, 'employees'), where('uid', '==', user.uid))).catch(
                    (err) => {
                      handleFirestoreError(err, OperationType.LIST, 'employees');
                      return null;
                    }
                  )
                : Promise.resolve(null);

            const [, companySnap, empSnap] = await Promise.all([
              verifyPromise,
              companyPromise,
              employeesPromise,
            ]);

            const loadedCompany =
              companySnap && companySnap.exists()
                ? ({ id: companySnap.id, ...companySnap.data() } as CompanyRecord)
                : null;

            if (!loadedCompany || loadedCompany.status === 'SUSPENSA') {
              await forceSignOutWithError(
                user.uid,
                translate(userLang, 'auth.login.companySuspended')
              );
              return;
            }

            let loadedEmpDocs: EmployeeRecord[] = [];
            if (loadedProfile.role === 'FUNCIONARIO' && empSnap) {
              loadedEmpDocs = empSnap.docs.map(
                (d) => ({ id: d.id, ...d.data() }) as EmployeeRecord
              );

              const targetEmpDoc =
                loadedEmpDocs.find((e) => e.companyId === loadedCompany.id) ??
                loadedEmpDocs[0] ??
                null;

              if (
                targetEmpDoc &&
                (targetEmpDoc.status !== 'ATIVO' || targetEmpDoc.accessActive === false)
              ) {
                await forceSignOutWithError(
                  user.uid,
                  translate(userLang, 'auth.login.accountDeactivated')
                );
                return;
              }
            }

            setRawProfile(loadedProfile);
            setMemberCompany(loadedCompany);
            setMyEmployeeDocs(loadedEmpDocs);

            // Registos de auditoria / último acesso executam em segundo plano sem atrasar a abertura
            if (loadedProfile.role === 'ADMINISTRADOR') {
              const accessKey = `lt7_admin_access_${user.uid}`;
              let alreadyLogged = false;
              try {
                alreadyLogged = window.sessionStorage.getItem(accessKey) === '1';
              } catch {
                alreadyLogged = false;
              }
              if (!alreadyLogged) {
                void (async () => {
                  try {
                    const nowIso = new Date().toISOString();
                    await Promise.all([
                      updateDoc(doc(db, 'users', user.uid), {
                        lastLoginAtIso: nowIso,
                        updatedAt: serverTimestamp(),
                      }),
                      recordAuditEntry({
                        companyId: loadedCompany.id,
                        actorUid: user.uid,
                        actorRole: loadedProfile.role,
                        actorName: loadedProfile.fullName,
                        actorUsername: loadedProfile.username,
                        action: 'ADMIN_ACESSO_PAINEL',
                        targetCollection: 'users',
                        targetId: user.uid,
                        summary: `Acesso ao painel por "${loadedProfile.fullName}"${loadedProfile.username ? ` (@${loadedProfile.username})` : ''}.`,
                        adminUids: loadedCompany.adminUids ?? [user.uid],
                      }),
                    ]);
                    window.sessionStorage.setItem(accessKey, '1');
                  } catch {
                    // Não bloquear sessão caso o registo de último acesso falhe
                  }
                })();
              }
            }

            if (
              loadedProfile.role === 'FUNCIONARIO' &&
              isEmployeeMobileDeviceAllowed({ role: loadedProfile.role })
            ) {
              const empAccessKey = `lt7_emp_access_${user.uid}`;
              let alreadyLoggedEmp = false;
              try {
                alreadyLoggedEmp = window.sessionStorage.getItem(empAccessKey) === '1';
              } catch {
                alreadyLoggedEmp = false;
              }
              if (!alreadyLoggedEmp) {
                const targetEmpDoc =
                  loadedEmpDocs.find((e) => e.companyId === loadedCompany.id) ?? loadedEmpDocs[0];
                void (async () => {
                  try {
                    const nowIso = new Date().toISOString();
                    await Promise.all([
                      updateDoc(doc(db, 'users', user.uid), {
                        lastLoginAtIso: nowIso,
                        updatedAt: serverTimestamp(),
                      }),
                      targetEmpDoc
                        ? updateDoc(doc(db, 'employees', targetEmpDoc.id), {
                            lastLoginAtIso: nowIso,
                            updatedAt: serverTimestamp(),
                          }).catch(() => undefined)
                        : Promise.resolve(),
                      recordAuditEntry({
                        companyId: loadedCompany.id,
                        actorUid: user.uid,
                        actorRole: loadedProfile.role,
                        actorName: loadedProfile.fullName,
                        actorUsername: loadedProfile.username,
                        action: 'FUNCIONARIO_ACESSO_APP',
                        targetCollection: 'users',
                        targetId: user.uid,
                        summary: `Sessão iniciada na aplicação por "${loadedProfile.fullName}"${loadedProfile.username ? ` (@${loadedProfile.username})` : ''}.`,
                        adminUids: loadedCompany.adminUids ?? [],
                      }),
                    ]);
                    window.sessionStorage.setItem(empAccessKey, '1');
                  } catch {
                    // Não bloquear sessão se a atualização de último acesso falhar
                  }
                })();
              }
            }
          } else {
            await verifyPromise;
            setRawProfile(loadedProfile);
            setMemberCompany(null);
            setMyEmployeeDocs([]);
          }
        }
      } catch (err) {
        const fallbackLang = resolveGuestLanguage();
        const message =
          err instanceof Error && err.message
            ? err.message
            : translate(fallbackLang, 'auth.login.sessionExpired');
        await forceSignOutWithError(user.uid, message);
      } finally {
        setLoading(false);
      }
    },
    [claimOrValidateDeviceSession, fetchAllCompaniesForSuperadmin, forceSignOutWithError]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      void loadUserContext(user);
    });
    return () => unsubscribe();
  }, [loadUserContext]);

  const activeUserUid = firebaseUser?.uid ?? null;
  const activeUserRole = rawProfile?.role ?? null;
  const activeMemberCompanyId =
    rawProfile && rawProfile.role !== 'SUPERADMIN' ? (rawProfile.companyId ?? null) : null;
  const activeEmployeeDocId =
    rawProfile?.role === 'FUNCIONARIO'
      ? (myEmployeeDocs.find((e) => e.companyId === rawProfile.companyId)?.id ??
        myEmployeeDocs[0]?.id ??
        null)
      : null;

  const revalidateActiveSessionFromServer = useCallback(
    async (reason: string) => {
      if (
        !activeUserUid ||
        !activeUserRole ||
        claimingSessionRef.current ||
        !auth.currentUser ||
        auth.currentUser.uid !== activeUserUid
      ) {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      if (revalidationInFlightRef.current) {
        return revalidationInFlightRef.current;
      }

      const currentLang = rawProfile?.preferredLanguage
        ? normalizeLanguage(rawProfile.preferredLanguage)
        : resolveGuestLanguage();

      const task = (async () => {
        try {
          const localSessionId = getStoredDeviceSessionId(activeUserUid);
          if (!localSessionId || !isValidSessionTokenFormat(localSessionId)) {
            await forceSignOutWithError(activeUserUid, getSessionReplacedMessage(currentLang));
            return;
          }

          const sessionSnap = await getDocFromServer(doc(db, 'userSessions', activeUserUid));
          const serverSessionId = sessionSnap.exists()
            ? ((sessionSnap.data() as Partial<UserSessionRecord>).activeSessionId ?? '')
            : '';

          if (
            !sessionSnap.exists() ||
            !serverSessionId ||
            serverSessionId === SESSION_LOGGED_OUT_MARKER ||
            serverSessionId !== localSessionId
          ) {
            await forceSignOutWithError(activeUserUid, getSessionReplacedMessage(currentLang));
            return;
          }

          try {
            await apiRequest('/api/auth/verify-session', {
              method: 'POST',
              body: JSON.stringify({ reason }),
            });
          } catch (apiErr) {
            if (!isApiBackendUnavailableError(apiErr)) {
              const errMsg =
                apiErr instanceof Error && apiErr.message
                  ? apiErr.message
                  : getSessionReplacedMessage(currentLang);
              await forceSignOutWithError(activeUserUid, errMsg);
              return;
            }
          }

          const modulesSnap = await getDocFromServer(doc(db, 'modulePermissions', 'default')).catch(
            () => null
          );
          if (modulesSnap?.exists()) {
            const parsed = parsePersistedModulePermissions(modulesSnap.data());
            setModulePermissions(parsed ?? createLockedDownModulePermissions());
          } else if (activeUserRole !== 'SUPERADMIN') {
            setModulePermissions(createLockedDownModulePermissions());
          }
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code)
              : '';
          if (code === 'permission-denied' || code === 'unauthenticated') {
            await forceSignOutWithError(activeUserUid, getSessionReplacedMessage(currentLang));
          } else if (activeUserRole !== 'SUPERADMIN') {
            setModulePermissions(createLockedDownModulePermissions());
          }
        } finally {
          revalidationInFlightRef.current = null;
        }
      })();

      revalidationInFlightRef.current = task;
      return task;
    },
    [activeUserRole, activeUserUid, forceSignOutWithError, rawProfile?.preferredLanguage]
  );

  // Subscrição em tempo real às permissões de módulos definidas pela Superadministração (fail-closed)
  useEffect(() => {
    if (!activeUserUid || !activeUserRole) {
      setModulePermissions(createLockedDownModulePermissions());
      return;
    }

    const unsubscribe = onSnapshot(
      doc(db, 'modulePermissions', 'default'),
      (snap) => {
        if (!snap.exists()) {
          setModulePermissions(
            activeUserRole === 'SUPERADMIN'
              ? createDefaultModulePermissions()
              : createLockedDownModulePermissions()
          );
          return;
        }
        const parsed = parsePersistedModulePermissions(snap.data());
        setModulePermissions(parsed ?? createLockedDownModulePermissions());
      },
      async () => {
        try {
          const freshSnap = await getDocFromServer(doc(db, 'modulePermissions', 'default'));
          if (freshSnap.exists()) {
            const parsed = parsePersistedModulePermissions(freshSnap.data());
            if (parsed) {
              setModulePermissions(parsed);
              return;
            }
          }
        } catch {
          // Falha ao ler permissões no servidor aplica política fail-closed abaixo
        }
        setModulePermissions(
          activeUserRole === 'SUPERADMIN'
            ? createDefaultModulePermissions()
            : createLockedDownModulePermissions()
        );
        void revalidateActiveSessionFromServer('modules_snapshot_error');
      }
    );

    return () => unsubscribe();
  }, [activeUserRole, activeUserUid, revalidateActiveSessionFromServer]);

  // Escuta imediata de substituição de sessão noutro dispositivo + fallback API + recuperação em reconexão
  useEffect(() => {
    if (!activeUserUid || !activeUserRole) return;

    const currentLang = rawProfile?.preferredLanguage
      ? normalizeLanguage(rawProfile.preferredLanguage)
      : resolveGuestLanguage();

    const unregisterApiHandler = registerSessionReplacedHandler((apiMessage) => {
      if (claimingSessionRef.current) return;
      void forceSignOutWithError(
        activeUserUid,
        apiMessage || getSessionReplacedMessage(currentLang)
      );
    });

    const unsubscribeSnapshot = onSnapshot(
      doc(db, 'userSessions', activeUserUid),
      (snap) => {
        if (claimingSessionRef.current) return;
        if (!snap.exists()) {
          void forceSignOutWithError(activeUserUid, getSessionReplacedMessage(currentLang));
          return;
        }
        const data = snap.data() as Partial<UserSessionRecord>;
        const localSessionId = getStoredDeviceSessionId(activeUserUid);
        if (
          !localSessionId ||
          !data.activeSessionId ||
          data.activeSessionId === SESSION_LOGGED_OUT_MARKER ||
          data.activeSessionId !== localSessionId
        ) {
          void forceSignOutWithError(activeUserUid, getSessionReplacedMessage(currentLang));
        }
      },
      () => {
        void revalidateActiveSessionFromServer('user_session_snapshot_error');
      }
    );

    const handleReconnectEvent = () => {
      void revalidateActiveSessionFromServer('reconnect_or_foreground');
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void revalidateActiveSessionFromServer('visibility_visible');
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleReconnectEvent);
      window.addEventListener('focus', handleReconnectEvent);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const periodicTimer =
      typeof window !== 'undefined'
        ? window.setInterval(() => {
            if (typeof document === 'undefined' || document.visibilityState === 'visible') {
              void revalidateActiveSessionFromServer('foreground_heartbeat');
            }
          }, 45_000)
        : null;

    return () => {
      unregisterApiHandler();
      unsubscribeSnapshot();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleReconnectEvent);
        window.removeEventListener('focus', handleReconnectEvent);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (periodicTimer !== null && typeof window !== 'undefined') {
        window.clearInterval(periodicTimer);
      }
    };
  }, [
    activeUserRole,
    activeUserUid,
    forceSignOutWithError,
    rawProfile?.preferredLanguage,
    revalidateActiveSessionFromServer,
  ]);

  useEffect(() => {
    if (!activeUserUid || !activeUserRole) return;

    const unsubscribe = onSnapshot(
      doc(db, 'users', activeUserUid),
      (snap) => {
        if (!snap.exists()) {
          void forceSignOutWithError(
            activeUserUid,
            translate(resolveGuestLanguage(), 'auth.login.accountDeactivated')
          );
          return;
        }
        const data = snap.data() as UserProfileRecord;
        const lang = data.preferredLanguage
          ? normalizeLanguage(data.preferredLanguage)
          : resolveGuestLanguage();

        if (!data.active || data.accessDeleted) {
          void forceSignOutWithError(
            activeUserUid,
            translate(lang, 'auth.login.accountDeactivated')
          );
          return;
        }

        setRawProfile((prev) => {
          if (!prev) return data;
          const prevModulesJson = JSON.stringify(prev.adminModules ?? null);
          const nextModulesJson = JSON.stringify(data.adminModules ?? null);
          const prevEmpModulesJson = JSON.stringify(prev.employeeModules ?? null);
          const nextEmpModulesJson = JSON.stringify(data.employeeModules ?? null);
          if (
            prev.preferredLanguage === data.preferredLanguage &&
            prev.forcePasswordChange === data.forcePasswordChange &&
            prev.fullName === data.fullName &&
            prev.jobTitle === data.jobTitle &&
            prev.phone === data.phone &&
            prev.revokedAtIso === data.revokedAtIso &&
            prev.mobileOnly === data.mobileOnly &&
            prevModulesJson === nextModulesJson &&
            prevEmpModulesJson === nextEmpModulesJson
          ) {
            return prev;
          }
          return { ...prev, ...data };
        });
      },
      () => {
        void revalidateActiveSessionFromServer('user_profile_snapshot_error');
      }
    );

    return () => unsubscribe();
  }, [activeUserRole, activeUserUid, forceSignOutWithError, revalidateActiveSessionFromServer]);

  useEffect(() => {
    if (!activeUserUid || !activeMemberCompanyId) return;

    const unsubscribe = onSnapshot(
      doc(db, 'companies', activeMemberCompanyId),
      (snap) => {
        if (!snap.exists()) {
          void forceSignOutWithError(
            activeUserUid,
            translate(resolveGuestLanguage(), 'auth.login.companySuspended')
          );
          return;
        }
        const comp = { id: snap.id, ...snap.data() } as CompanyRecord;
        if (comp.status === 'SUSPENSA') {
          void forceSignOutWithError(
            activeUserUid,
            translate(resolveGuestLanguage(), 'auth.login.companySuspended')
          );
          return;
        }
        setMemberCompany(comp);
      },
      () => {
        void revalidateActiveSessionFromServer('company_snapshot_error');
      }
    );

    return () => unsubscribe();
  }, [
    activeMemberCompanyId,
    activeUserUid,
    forceSignOutWithError,
    revalidateActiveSessionFromServer,
  ]);

  useEffect(() => {
    if (!activeUserUid || activeUserRole !== 'FUNCIONARIO' || !activeEmployeeDocId) return;

    const unsubscribe = onSnapshot(
      doc(db, 'employees', activeEmployeeDocId),
      (snap) => {
        if (!snap.exists()) {
          void forceSignOutWithError(
            activeUserUid,
            translate(resolveGuestLanguage(), 'auth.login.accountDeactivated')
          );
          return;
        }
        const emp = { id: snap.id, ...snap.data() } as EmployeeRecord;
        if (emp.status !== 'ATIVO' || emp.accessActive === false) {
          void forceSignOutWithError(
            activeUserUid,
            translate(resolveGuestLanguage(), 'auth.login.accountDeactivated')
          );
          return;
        }
        setMyEmployeeDocs((prev) => prev.map((item) => (item.id === emp.id ? emp : item)));
      },
      () => {
        void revalidateActiveSessionFromServer('employee_snapshot_error');
      }
    );

    return () => unsubscribe();
  }, [
    activeEmployeeDocId,
    activeUserRole,
    activeUserUid,
    forceSignOutWithError,
    revalidateActiveSessionFromServer,
  ]);

  const isSuperadmin = rawProfile?.role === 'SUPERADMIN';

  const activeSuperadminCompany = useMemo(() => {
    if (!isSuperadmin) return null;
    if (availableCompanies.length === 0) return null;
    return (
      availableCompanies.find((c) => c.id === selectedCompanyId) ?? availableCompanies[0] ?? null
    );
  }, [availableCompanies, isSuperadmin, selectedCompanyId]);

  const company = isSuperadmin ? activeSuperadminCompany : memberCompany;

  const profile = useMemo<UserProfileRecord | null>(() => {
    if (!rawProfile) return null;
    if (rawProfile.role === 'SUPERADMIN') {
      return {
        ...rawProfile,
        companyId: activeSuperadminCompany?.id ?? null,
      };
    }
    return rawProfile;
  }, [activeSuperadminCompany?.id, rawProfile]);

  const employeeRecord = useMemo<EmployeeRecord | null>(() => {
    const activeCompanyId = company?.id;
    if (!activeCompanyId) return null;
    return myEmployeeDocs.find((e) => e.companyId === activeCompanyId) ?? myEmployeeDocs[0] ?? null;
  }, [company?.id, myEmployeeDocs]);

  const activeImpersonation = isSuperadmin ? impersonationSession : null;
  const isImpersonating = Boolean(activeImpersonation);

  const effectiveEmployeeRecord = isImpersonating ? impersonatedEmployeeRecord : employeeRecord;
  const effectiveEmployeeUid = isImpersonating
    ? activeImpersonation!.employeeUid
    : (profile?.uid ?? null);
  const effectiveEmployeeName = isImpersonating
    ? activeImpersonation!.employeeName
    : (profile?.fullName ?? '');

  const selectCompany = useCallback((companyId: string) => {
    setSelectedCompanyId(companyId);
    setStoredSuperadminCompanyId(companyId);
  }, []);

  const exitEnvironmentAccess = useCallback(async () => {
    if (rawProfile?.role === 'SUPERADMIN' && impersonationSession) {
      await auditImpersonationEnd({
        actor: rawProfile,
        session: impersonationSession,
      }).catch(() => undefined);
    }
    setImpersonationSession(null);
    setImpersonatedEmployeeRecord(null);
    saveStoredImpersonationSession(null);
  }, [impersonationSession, rawProfile]);

  const startEmployeePreview = useCallback(
    async (targetCompany: CompanyRecord, targetEmployee: EmployeeRecord) => {
      if (!rawProfile || rawProfile.role !== 'SUPERADMIN') {
        throw new Error('Apenas o Superadministrador pode aceder ao ambiente de funcionários.');
      }

      if (impersonationSession) {
        await auditImpersonationEnd({
          actor: rawProfile,
          session: impersonationSession,
        }).catch(() => undefined);
      }

      setSelectedCompanyId(targetCompany.id);
      setStoredSuperadminCompanyId(targetCompany.id);

      const nextSession = createImpersonationSessionPayload({
        actor: rawProfile,
        company: targetCompany,
        employee: targetEmployee,
      });

      setImpersonationSession(nextSession);
      setImpersonatedEmployeeRecord(targetEmployee);
      saveStoredImpersonationSession(nextSession);

      await auditImpersonationStart({
        actor: rawProfile,
        session: nextSession,
      }).catch(() => undefined);
    },
    [impersonationSession, rawProfile]
  );

  const startCompanyAdminAccess = useCallback(
    async (targetCompany: CompanyRecord) => {
      if (!rawProfile || rawProfile.role !== 'SUPERADMIN') {
        throw new Error('Apenas o Superadministrador pode alternar entre empresas.');
      }

      if (impersonationSession) {
        await auditImpersonationEnd({
          actor: rawProfile,
          session: impersonationSession,
        }).catch(() => undefined);
        setImpersonationSession(null);
        setImpersonatedEmployeeRecord(null);
        saveStoredImpersonationSession(null);
      }

      setSelectedCompanyId(targetCompany.id);
      setStoredSuperadminCompanyId(targetCompany.id);

      await recordAuditEntry({
        companyId: targetCompany.id,
        actorUid: rawProfile.uid,
        actorRole: 'SUPERADMIN',
        actorName: rawProfile.fullName,
        actorUsername: rawProfile.username,
        action: 'SUPERADMIN_ACESSO_PAINEL_EMPRESA',
        targetCollection: 'companies',
        targetId: targetCompany.id,
        summary:
          `Acesso administrativo ao painel da empresa "${targetCompany.name}" iniciado por "${rawProfile.fullName}".`.slice(
            0,
            295
          ),
        adminUids: (targetCompany.adminUids ?? []).slice(0, 25),
      }).catch(() => undefined);
    },
    [impersonationSession, rawProfile]
  );

  const reloadCompanies = useCallback(async () => {
    if (!isSuperadmin) return;
    await fetchAllCompaniesForSuperadmin(selectedCompanyId);
  }, [fetchAllCompaniesForSuperadmin, isSuperadmin, selectedCompanyId]);

  const isModuleEnabled = useCallback(
    (moduleKey: AppModuleKey) =>
      isModuleEnabledForRole(
        modulePermissions,
        rawProfile?.role,
        moduleKey,
        rawProfile?.adminModules,
        company?.enabledModules ?? null,
        rawProfile?.employeeModules ?? null
      ),
    [
      company?.enabledModules,
      modulePermissions,
      rawProfile?.adminModules,
      rawProfile?.employeeModules,
      rawProfile?.role,
    ]
  );

  const updateModulePermissions = useCallback(
    async (nextPermissions: ModulePermissionsState) => {
      if (!rawProfile || rawProfile.role !== 'SUPERADMIN') {
        throw new Error('Apenas o Superadministrador pode alterar permissões de módulos.');
      }

      const validation = validateStrictModulePermissionsPayload(nextPermissions);
      if (!validation.valid) {
        throw new Error(validation.error);
      }

      await assertActiveDeviceSession(rawProfile.uid);

      await setDoc(doc(db, 'modulePermissions', 'default'), {
        ...validation.normalized,
        updatedByUid: rawProfile.uid,
        updatedAt: serverTimestamp(),
      });

      setModulePermissions(validation.normalized);

      await Promise.all([
        apiRequest('/api/modules/permissions/invalidate', {
          method: 'POST',
          body: JSON.stringify(validation.normalized),
        }).catch(() => undefined),
        recordAuditEntry({
          companyId: null,
          actorUid: rawProfile.uid,
          actorRole: 'SUPERADMIN',
          actorName: rawProfile.fullName,
          action: 'MODULOS_PERMISSOES_ATUALIZADAS',
          targetCollection: 'modulePermissions',
          targetId: 'default',
          summary: `Permissões hierárquicas de módulos atualizadas por "${rawProfile.fullName}".`,
        }).catch(() => undefined),
      ]);
    },
    [rawProfile]
  );

  const loginWithGoogle = useCallback(async () => {
    pendingAuthErrorRef.current = null;
    setAuthError(null);
    pendingNewLoginRef.current = true;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      pendingNewLoginRef.current = false;
      throw err;
    }
  }, []);

  const loginWithIdentifier = useCallback(async (identifier: string, password: string) => {
    pendingAuthErrorRef.current = null;
    setAuthError(null);
    const cleaned = identifier.trim();
    const guestLang = resolveGuestLanguage();

    if (!cleaned || !password) {
      throw new Error(translate(guestLang, 'auth.login.identifierRequired'));
    }

    // 1. Verificar bloqueio temporário (máximo 3 tentativas falhadas seguidas)
    try {
      await apiRequest('/api/auth/login-precheck', {
        method: 'POST',
        body: JSON.stringify({ identifier: cleaned }),
      });
    } catch (precheckErr) {
      if (!isApiBackendUnavailableError(precheckErr)) {
        throw precheckErr;
      }
    }

    const recordFailedAttempt = async () => {
      try {
        await apiRequest('/api/auth/login-failed', {
          method: 'POST',
          body: JSON.stringify({ identifier: cleaned }),
        });
      } catch (failErr) {
        if (
          failErr instanceof ApiError &&
          (failErr.status === 429 || failErr.code === 'LOGIN_TEMPORARILY_BLOCKED')
        ) {
          throw failErr;
        }
      }
    };

    let targetAuthEmail = '';
    if (cleaned.includes('@')) {
      targetAuthEmail = cleaned.toLowerCase();
    } else {
      const normalizedUsername = cleaned.toLowerCase();
      if (!/^[a-z0-9._-]{3,40}$/.test(normalizedUsername)) {
        await recordFailedAttempt();
        throw Object.assign(new Error(translate(guestLang, 'auth.login.invalidCredentials')), {
          code: 'auth/invalid-credential',
        });
      }

      const [appUsernameSnap, adminUsernameSnap] = await Promise.all([
        getDoc(doc(db, 'appUsernames', normalizedUsername)),
        getDoc(doc(db, 'adminUsernames', normalizedUsername)),
      ]);

      const resolvedRecord = appUsernameSnap.exists()
        ? (appUsernameSnap.data() as AppUsernameRecord)
        : adminUsernameSnap.exists()
          ? {
              ...(adminUsernameSnap.data() as AdminUsernameRecord),
              role: 'ADMINISTRADOR' as const,
            }
          : null;

      if (!resolvedRecord?.authEmail) {
        await recordFailedAttempt();
        throw Object.assign(new Error(translate(guestLang, 'auth.login.invalidCredentials')), {
          code: 'auth/invalid-credential',
        });
      }

      targetAuthEmail = resolvedRecord.authEmail;
    }

    try {
      lastLoginIdentifierRef.current = cleaned;
      pendingNewLoginRef.current = true;
      await signInWithEmailAndPassword(auth, targetAuthEmail, password);
    } catch (err) {
      lastLoginIdentifierRef.current = null;
      pendingNewLoginRef.current = false;
      const code = extractFirebaseAuthErrorCode(err);
      if (code !== 'auth/too-many-requests') {
        await recordFailedAttempt();
      }
      throw err;
    }
  }, []);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      await loginWithIdentifier(email, password);
    },
    [loginWithIdentifier]
  );

  const recoverPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const logout = useCallback(async () => {
    if (rawProfile?.role === 'SUPERADMIN' && impersonationSession) {
      await auditImpersonationEnd({
        actor: rawProfile,
        session: impersonationSession,
      }).catch(() => undefined);
    }

    const uid = auth.currentUser?.uid;
    if (uid) {
      claimingSessionRef.current = true;
      try {
        await runTransaction(db, async (tx) => {
          const sessionRef = doc(db, 'userSessions', uid);
          const snap = await tx.get(sessionRef);
          const currentVersion =
            snap.exists() && typeof snap.data()?.version === 'number'
              ? (snap.data().version as number)
              : 0;
          const localSessionId = getStoredDeviceSessionId(uid);
          // Só invalida se este dispositivo ainda for o titular da sessão ativa
          if (!snap.exists() || snap.data()?.activeSessionId === localSessionId) {
            tx.set(sessionRef, {
              uid,
              activeSessionId: SESSION_LOGGED_OUT_MARKER,
              version: currentVersion + 1,
              deviceLabel: getCurrentDeviceSessionLabel(),
              issuedAtIso: new Date().toISOString(),
              updatedAt: serverTimestamp(),
            });
          }
        }).catch(() => undefined);
      } finally {
        claimingSessionRef.current = false;
        clearStoredDeviceSessionId(uid);
      }

      try {
        window.sessionStorage.removeItem(`lt7_admin_access_${uid}`);
        window.sessionStorage.removeItem(`lt7_emp_access_${uid}`);
      } catch {
        // Ignorar
      }
    }

    pendingAuthErrorRef.current = null;
    setImpersonationSession(null);
    setImpersonatedEmployeeRecord(null);
    saveStoredImpersonationSession(null);

    await signOut(auth);
    setRawProfile(null);
    setMemberCompany(null);
    setAvailableCompanies([]);
    setMyEmployeeDocs([]);
    setAuthError(null);
  }, [impersonationSession, rawProfile]);

  const refreshSession = useCallback(async () => {
    await loadUserContext(auth.currentUser);
  }, [loadUserContext]);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      profile,
      company,
      employeeRecord,
      effectiveEmployeeRecord,
      effectiveEmployeeUid,
      effectiveEmployeeName,
      impersonationSession: activeImpersonation,
      isImpersonating,
      isSuperadmin,
      availableCompanies,
      selectedCompanyId: company?.id ?? null,
      selectCompany,
      startEmployeePreview,
      startCompanyAdminAccess,
      exitEnvironmentAccess,
      reloadCompanies,
      modulePermissions,
      isModuleEnabled,
      updateModulePermissions,
      loading,
      authError,
      loginWithGoogle,
      loginWithEmail,
      loginWithIdentifier,
      recoverPassword,
      logout,
      refreshSession,
    }),
    [
      firebaseUser,
      profile,
      company,
      employeeRecord,
      effectiveEmployeeRecord,
      effectiveEmployeeUid,
      effectiveEmployeeName,
      activeImpersonation,
      isImpersonating,
      isSuperadmin,
      availableCompanies,
      selectCompany,
      startEmployeePreview,
      startCompanyAdminAccess,
      exitEnvironmentAccess,
      reloadCompanies,
      modulePermissions,
      isModuleEnabled,
      updateModulePermissions,
      loading,
      authError,
      loginWithGoogle,
      loginWithEmail,
      loginWithIdentifier,
      recoverPassword,
      logout,
      refreshSession,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
