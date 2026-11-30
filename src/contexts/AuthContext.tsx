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
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError } from '../config/firebase';
import { normalizeLanguage, translate } from '../i18n/translations';
import { ApiError, apiRequest, isApiBackendUnavailableError } from '../services/api';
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
  AdminUsernameRecord,
  AppUsernameRecord,
  CompanyRecord,
  EmployeeRecord,
  OperationType,
  UserProfileRecord,
} from '../types/domain';
import { extractFirebaseAuthErrorCode } from '../utils/firebaseAuthErrors';

const SUPERADMIN_EMAIL = 'lucas.torres9158@gmail.com';
const SUPERADMIN_COMPANY_STORAGE_KEY = 'pd_superadmin_company_id';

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
  const plansSnap = await getDocs(collection(db, 'plans'));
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
      await setDoc(doc(db, 'plans', plan.id), {
        name: plan.name,
        monthlyPriceEur: plan.monthlyPriceEur,
        maxEmployees: plan.maxEmployees,
        features: plan.features,
        active: plan.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  const settingsRef = doc(db, 'globalSettings', 'default');
  const settingsSnap = await getDoc(settingsRef);
  if (!settingsSnap.exists()) {
    await setDoc(settingsRef, {
      defaultTimezone: 'Europe/Lisbon',
      defaultCurrency: 'EUR',
      auditRetentionDays: 1825,
      requireGpsByDefault: true,
      updatedByUid: superadminUid,
      updatedAt: serverTimestamp(),
    });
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [rawProfile, setRawProfile] = useState<UserProfileRecord | null>(null);
  const [memberCompany, setMemberCompany] = useState<CompanyRecord | null>(null);
  const [availableCompanies, setAvailableCompanies] = useState<CompanyRecord[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(() =>
    getStoredSuperadminCompanyId()
  );
  const [myEmployeeDocs, setMyEmployeeDocs] = useState<EmployeeRecord[]>([]);
  const [impersonationSession, setImpersonationSession] = useState<ImpersonationSession | null>(
    null
  );
  const [impersonatedEmployeeRecord, setImpersonatedEmployeeRecord] =
    useState<EmployeeRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const lastLoginIdentifierRef = useRef<string | null>(null);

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
        setAuthError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setAuthError(null);

      try {
        const loginIdentifier = lastLoginIdentifierRef.current;
        lastLoginIdentifierRef.current = null;

        // Validação de token e estado ativo no backend Node.js (em hospedagem estática sem backend, continua via Firebase Auth + Firestore)
        try {
          await apiRequest('/api/auth/verify-session', {
            method: 'POST',
            body: JSON.stringify(loginIdentifier ? { identifier: loginIdentifier } : {}),
          });
        } catch (verifyErr) {
          if (!isApiBackendUnavailableError(verifyErr)) {
            throw verifyErr;
          }
          console.warn(
            '[LT7 Ponto] Servidor Node.js indisponível para /api/auth/verify-session; a validar sessão diretamente com Firebase.'
          );
        }

        const emailLower = (user.email ?? '').trim().toLowerCase();
        const userRef = doc(db, 'users', user.uid);
        let userSnap = await getDoc(userRef);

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
            await seedDefaultPlatformData(user.uid);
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
                for (const empDoc of empSnap.docs) {
                  await updateDoc(empDoc.ref, {
                    uid: user.uid,
                    updatedAt: serverTimestamp(),
                  });
                }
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
          setRawProfile(null);
          setMemberCompany(null);
          setAvailableCompanies([]);
          setMyEmployeeDocs([]);
          setAuthError(translate(guestLang, 'auth.login.noProfile'));
          await signOut(auth).catch(() => undefined);
          return;
        }

        const loadedProfile = userSnap.data() as UserProfileRecord;
        const userLang = loadedProfile.preferredLanguage
          ? normalizeLanguage(loadedProfile.preferredLanguage)
          : guestLang;

        if (!loadedProfile.active || loadedProfile.accessDeleted) {
          setRawProfile(null);
          setMemberCompany(null);
          setAvailableCompanies([]);
          setMyEmployeeDocs([]);
          setAuthError(translate(userLang, 'auth.login.accountDeactivated'));
          await signOut(auth).catch(() => undefined);
          return;
        }

        if (loadedProfile.authMode !== 'USERNAME_PASSWORD' && !user.emailVerified) {
          setRawProfile(null);
          setMemberCompany(null);
          setAvailableCompanies([]);
          setMyEmployeeDocs([]);
          setAuthError(
            userLang === 'en'
              ? 'Please verify your email address before accessing the platform.'
              : 'Confirme o seu e-mail antes de aceder à plataforma.'
          );
          await signOut(auth).catch(() => undefined);
          return;
        }

        if (loadedProfile.role === 'SUPERADMIN') {
          setRawProfile(loadedProfile);
          await seedDefaultPlatformData(user.uid);
          const storedPreview = loadStoredImpersonationSession();
          await fetchAllCompaniesForSuperadmin(storedPreview?.companyId);
          setMemberCompany(null);

          if (storedPreview && storedPreview.startedByUid === user.uid) {
            setImpersonationSession(storedPreview);
            try {
              const empSnap = await getDoc(doc(db, 'employees', storedPreview.employeeId));
              setImpersonatedEmployeeRecord(
                empSnap.exists() ? ({ id: empSnap.id, ...empSnap.data() } as EmployeeRecord) : null
              );
            } catch {
              setImpersonatedEmployeeRecord(null);
            }
          } else {
            setImpersonationSession(null);
            setImpersonatedEmployeeRecord(null);
            saveStoredImpersonationSession(null);
          }

          try {
            const empSnap = await getDocs(
              query(collection(db, 'employees'), where('uid', '==', user.uid))
            );
            setMyEmployeeDocs(
              empSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
            );
          } catch {
            setMyEmployeeDocs([]);
          }
        } else {
          setAvailableCompanies([]);
          setImpersonationSession(null);
          setImpersonatedEmployeeRecord(null);
          saveStoredImpersonationSession(null);

          if (loadedProfile.companyId) {
            const companyPath = `companies/${loadedProfile.companyId}`;
            let loadedCompany: CompanyRecord | null = null;
            try {
              const companySnap = await getDoc(doc(db, 'companies', loadedProfile.companyId));
              loadedCompany = companySnap.exists()
                ? ({ id: companySnap.id, ...companySnap.data() } as CompanyRecord)
                : null;
            } catch (err) {
              handleFirestoreError(err, OperationType.GET, companyPath);
            }

            if (!loadedCompany) {
              setRawProfile(null);
              setMemberCompany(null);
              setAvailableCompanies([]);
              setMyEmployeeDocs([]);
              setAuthError(translate(userLang, 'auth.login.companySuspended'));
              await signOut(auth).catch(() => undefined);
              return;
            }

            if (loadedCompany.status === 'SUSPENSA') {
              setRawProfile(null);
              setMemberCompany(null);
              setAvailableCompanies([]);
              setMyEmployeeDocs([]);
              setAuthError(translate(userLang, 'auth.login.companySuspended'));
              await signOut(auth).catch(() => undefined);
              return;
            }

            let loadedEmpDocs: EmployeeRecord[] = [];
            if (loadedProfile.role === 'FUNCIONARIO') {
              try {
                const empSnap = await getDocs(
                  query(collection(db, 'employees'), where('uid', '==', user.uid))
                );
                loadedEmpDocs = empSnap.docs.map(
                  (d) => ({ id: d.id, ...d.data() }) as EmployeeRecord
                );
              } catch (err) {
                handleFirestoreError(err, OperationType.LIST, 'employees');
              }

              const targetEmpDoc =
                loadedEmpDocs.find((e) => e.companyId === loadedCompany.id) ??
                loadedEmpDocs[0] ??
                null;

              if (
                targetEmpDoc &&
                (targetEmpDoc.status !== 'ATIVO' || targetEmpDoc.accessActive === false)
              ) {
                setRawProfile(null);
                setMemberCompany(null);
                setAvailableCompanies([]);
                setMyEmployeeDocs([]);
                setAuthError(translate(userLang, 'auth.login.accountDeactivated'));
                await signOut(auth).catch(() => undefined);
                return;
              }
            }

            // Apenas define o perfil ativo depois de validar utilizador, empresa e vínculo do colaborador
            setRawProfile(loadedProfile);
            setMemberCompany(loadedCompany);
            setMyEmployeeDocs(loadedEmpDocs);

            if (loadedProfile.role === 'ADMINISTRADOR' && loadedCompany) {
              const accessKey = `lt7_admin_access_${user.uid}`;
              let alreadyLogged = false;
              try {
                alreadyLogged = window.sessionStorage.getItem(accessKey) === '1';
              } catch {
                alreadyLogged = false;
              }
              if (!alreadyLogged) {
                try {
                  const nowIso = new Date().toISOString();
                  await updateDoc(doc(db, 'users', user.uid), {
                    lastLoginAtIso: nowIso,
                    updatedAt: serverTimestamp(),
                  });
                  await recordAuditEntry({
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
                  });
                  try {
                    window.sessionStorage.setItem(accessKey, '1');
                  } catch {
                    // Ignorar erro de sessionStorage privado
                  }
                } catch {
                  // Não bloquear sessão caso o registo de último acesso falhe
                }
              }
            }

            if (loadedProfile.role === 'FUNCIONARIO' && loadedCompany) {
              const empAccessKey = `lt7_emp_access_${user.uid}`;
              let alreadyLoggedEmp = false;
              try {
                alreadyLoggedEmp = window.sessionStorage.getItem(empAccessKey) === '1';
              } catch {
                alreadyLoggedEmp = false;
              }
              if (!alreadyLoggedEmp) {
                try {
                  const nowIso = new Date().toISOString();
                  await updateDoc(doc(db, 'users', user.uid), {
                    lastLoginAtIso: nowIso,
                    updatedAt: serverTimestamp(),
                  });
                  const targetEmpDoc =
                    loadedEmpDocs.find((e) => e.companyId === loadedCompany.id) ?? loadedEmpDocs[0];
                  if (targetEmpDoc) {
                    await updateDoc(doc(db, 'employees', targetEmpDoc.id), {
                      lastLoginAtIso: nowIso,
                      updatedAt: serverTimestamp(),
                    }).catch(() => undefined);
                  }
                  await recordAuditEntry({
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
                  });
                  try {
                    window.sessionStorage.setItem(empAccessKey, '1');
                  } catch {
                    // Ignorar erro de sessionStorage privado
                  }
                } catch {
                  // Não bloquear sessão se a atualização de último acesso falhar
                }
              }
            }
          } else {
            setRawProfile(loadedProfile);
            setMemberCompany(null);
            setMyEmployeeDocs([]);
          }
        }
      } catch (err) {
        setRawProfile(null);
        setMemberCompany(null);
        setAvailableCompanies([]);
        setMyEmployeeDocs([]);
        const fallbackLang = resolveGuestLanguage();
        setAuthError(
          err instanceof Error && err.message
            ? err.message
            : translate(fallbackLang, 'auth.login.sessionExpired')
        );
        await signOut(auth).catch(() => undefined);
      } finally {
        setLoading(false);
      }
    },
    [fetchAllCompaniesForSuperadmin]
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

  useEffect(() => {
    if (!activeUserUid || !activeUserRole) return;

    const unsubscribe = onSnapshot(
      doc(db, 'users', activeUserUid),
      (snap) => {
        if (!snap.exists()) {
          setRawProfile(null);
          setMemberCompany(null);
          setAvailableCompanies([]);
          setMyEmployeeDocs([]);
          setAuthError(translate(resolveGuestLanguage(), 'auth.login.accountDeactivated'));
          void signOut(auth);
          return;
        }
        const data = snap.data() as UserProfileRecord;
        const lang = data.preferredLanguage
          ? normalizeLanguage(data.preferredLanguage)
          : resolveGuestLanguage();

        if (!data.active || data.accessDeleted) {
          setRawProfile(null);
          setMemberCompany(null);
          setAvailableCompanies([]);
          setMyEmployeeDocs([]);
          setAuthError(translate(lang, 'auth.login.accountDeactivated'));
          void signOut(auth);
          return;
        }

        setRawProfile((prev) => {
          if (!prev) return data;
          if (
            prev.preferredLanguage === data.preferredLanguage &&
            prev.forcePasswordChange === data.forcePasswordChange &&
            prev.fullName === data.fullName &&
            prev.photoUrl === data.photoUrl &&
            prev.revokedAtIso === data.revokedAtIso
          ) {
            return prev;
          }
          return { ...prev, ...data };
        });
      },
      () => undefined
    );

    return () => unsubscribe();
  }, [activeUserRole, activeUserUid]);

  useEffect(() => {
    if (!activeUserUid || !activeMemberCompanyId) return;

    const unsubscribe = onSnapshot(
      doc(db, 'companies', activeMemberCompanyId),
      (snap) => {
        if (!snap.exists()) {
          setRawProfile(null);
          setMemberCompany(null);
          setMyEmployeeDocs([]);
          setAuthError(translate(resolveGuestLanguage(), 'auth.login.companySuspended'));
          void signOut(auth);
          return;
        }
        const comp = { id: snap.id, ...snap.data() } as CompanyRecord;
        if (comp.status === 'SUSPENSA') {
          setRawProfile(null);
          setMemberCompany(null);
          setMyEmployeeDocs([]);
          setAuthError(translate(resolveGuestLanguage(), 'auth.login.companySuspended'));
          void signOut(auth);
          return;
        }
        setMemberCompany(comp);
      },
      () => undefined
    );

    return () => unsubscribe();
  }, [activeMemberCompanyId, activeUserUid]);

  useEffect(() => {
    if (!activeUserUid || activeUserRole !== 'FUNCIONARIO' || !activeEmployeeDocId) return;

    const unsubscribe = onSnapshot(
      doc(db, 'employees', activeEmployeeDocId),
      (snap) => {
        if (!snap.exists()) {
          setRawProfile(null);
          setMemberCompany(null);
          setMyEmployeeDocs([]);
          setAuthError(translate(resolveGuestLanguage(), 'auth.login.accountDeactivated'));
          void signOut(auth);
          return;
        }
        const emp = { id: snap.id, ...snap.data() } as EmployeeRecord;
        if (emp.status !== 'ATIVO' || emp.accessActive === false) {
          setRawProfile(null);
          setMemberCompany(null);
          setMyEmployeeDocs([]);
          setAuthError(translate(resolveGuestLanguage(), 'auth.login.accountDeactivated'));
          void signOut(auth);
          return;
        }
        setMyEmployeeDocs((prev) => prev.map((item) => (item.id === emp.id ? emp : item)));
      },
      () => undefined
    );

    return () => unsubscribe();
  }, [activeEmployeeDocId, activeUserRole, activeUserUid]);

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

  const loginWithGoogle = async () => {
    setAuthError(null);
    await signInWithPopup(auth, googleProvider);
  };

  const loginWithIdentifier = async (identifier: string, password: string) => {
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
      if (!/^[a-z0-9._\-]{3,40}$/.test(normalizedUsername)) {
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
        // Resposta idêntica a palavra-passe errada (anti-enumeração)
        await recordFailedAttempt();
        throw Object.assign(new Error(translate(guestLang, 'auth.login.invalidCredentials')), {
          code: 'auth/invalid-credential',
        });
      }

      targetAuthEmail = resolvedRecord.authEmail;
    }

    try {
      lastLoginIdentifierRef.current = cleaned;
      await signInWithEmailAndPassword(auth, targetAuthEmail, password);
    } catch (err) {
      lastLoginIdentifierRef.current = null;
      const code = extractFirebaseAuthErrorCode(err);
      if (code !== 'auth/too-many-requests') {
        await recordFailedAttempt();
      }
      throw err;
    }
  };

  const loginWithEmail = async (email: string, password: string) => {
    await loginWithIdentifier(email, password);
  };

  const recoverPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const logout = async () => {
    if (rawProfile?.role === 'SUPERADMIN' && impersonationSession) {
      await auditImpersonationEnd({
        actor: rawProfile,
        session: impersonationSession,
      }).catch(() => undefined);
    }

    const uid = auth.currentUser?.uid;
    if (uid) {
      try {
        window.sessionStorage.removeItem(`lt7_admin_access_${uid}`);
        window.sessionStorage.removeItem(`lt7_emp_access_${uid}`);
      } catch {
        // Ignorar
      }
    }
    setImpersonationSession(null);
    setImpersonatedEmployeeRecord(null);
    saveStoredImpersonationSession(null);

    await signOut(auth);
    setRawProfile(null);
    setMemberCompany(null);
    setAvailableCompanies([]);
    setMyEmployeeDocs([]);
    setAuthError(null);
  };

  const refreshSession = async () => {
    await loadUserContext(auth.currentUser);
  };

  return (
    <AuthContext.Provider
      value={{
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
        loading,
        authError,
        loginWithGoogle,
        loginWithEmail,
        loginWithIdentifier,
        recoverPassword,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
