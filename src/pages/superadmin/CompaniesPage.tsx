import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  ImagePlus,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { collection, doc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  AdminModulePermissions,
  CompanyModulePermissions,
  countEnabledAdminModules,
  normalizeCompanyModulePermissions,
} from '../../../shared/modules';
import { AdminAccessBlocksSelector } from '../../components/admin/AdminAccessBlocksSelector';
import { PageHeader } from '../../components/common/PageHeader';
import { SidebarAvatar } from '../../components/common/SidebarAvatar';
import { CompanyModulesSelector } from '../../components/superadmin/CompanyModulesSelector';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import {
  checkAdminUsernameAvailable,
  createCompanyAdminAccount,
  isValidAdminUsernameFormat,
  listCompanyAdmins,
  normalizeAdminUsername,
  toggleCompanyAdminStatus,
  updateCompanyAdminPermissions,
} from '../../services/companyAdmins';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import {
  CompanyRecord,
  CompanyStatus,
  OperationType,
  PlanRecord,
  UserProfileRecord,
} from '../../types/domain';
import { formatCurrencyEUR, formatDateTimePT } from '../../utils/formatters';
import {
  isValidCompanyLogoInput,
  resizeImageFileToLogoDataUrl,
  sanitizeCompanyLogoUrl,
} from '../../utils/imageUpload';

function generateStrongAdminPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#';
  const values = new Uint32Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(values);
  } else {
    for (let i = 0; i < length; i += 1) {
      values[i] = Math.floor(Math.random() * chars.length);
    }
  }
  return Array.from(values, (v) => chars[v % chars.length]).join('');
}

interface CreatedAdminCredentialBanner {
  companyName: string;
  fullName: string;
  username: string;
  password: string;
  accessSummary: string;
}

export function CompaniesPage() {
  const { profile, modulePermissions, selectCompany, startCompanyAdminAccess, reloadCompanies } =
    useAuth();
  const { language, tx } = useLanguage();
  const navigate = useNavigate();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const createLogoInputRef = useRef<HTMLInputElement | null>(null);

  const [createdBanner, setCreatedBanner] = useState<CreatedAdminCredentialBanner | null>(null);
  const [copiedBanner, setCopiedBanner] = useState(false);

  const [editingCompany, setEditingCompany] = useState<CompanyRecord | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const editLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    postalCode: '',
    city: '',
    planId: 'profissional',
    status: 'ATIVA' as CompanyStatus,
    normalHourlyRateEur: '8.50',
    overtimeHourlyRateEur: '12.75',
    logoUrl: '',
  });

  const [editCompanyModules, setEditCompanyModules] = useState<CompanyModulePermissions | null>(
    null
  );

  const [showCreateAdminPassword, setShowCreateAdminPassword] = useState(false);
  const [createCompanyModules, setCreateCompanyModules] = useState<CompanyModulePermissions | null>(
    null
  );
  const [createAdminModules, setCreateAdminModules] = useState<AdminModulePermissions | null>(null);
  const [form, setForm] = useState({
    name: '',
    nif: '',
    email: '',
    phone: '',
    address: '',
    postalCode: '',
    city: '',
    planId: 'profissional',
    normalHourlyRateEur: '8.50',
    overtimeHourlyRateEur: '12.75',
    logoUrl: '',
    adminName: '',
    adminUsername: '',
    adminPassword: '',
    adminJobTitle: '',
    adminPhone: '',
  });

  // Modal de gestão direta de administradores e acessos de uma empresa
  const [managingCompany, setManagingCompany] = useState<CompanyRecord | null>(null);
  const [managedAdmins, setManagedAdmins] = useState<UserProfileRecord[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [adminsModalError, setAdminsModalError] = useState<string | null>(null);
  const [adminsModalSuccess, setAdminsModalSuccess] = useState<string | null>(null);

  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminUsername, setNewAdminUsername] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [showNewAdminPassword, setShowNewAdminPassword] = useState(false);
  const [newAdminJobTitle, setNewAdminJobTitle] = useState('');
  const [newAdminPhone, setNewAdminPhone] = useState('');
  const [newAdminModules, setNewAdminModules] = useState<AdminModulePermissions | null>(null);
  const [creatingCompanyAdmin, setCreatingCompanyAdmin] = useState(false);

  const [togglingAdminUid, setTogglingAdminUid] = useState<string | null>(null);
  const [editingPermissionsAdmin, setEditingPermissionsAdmin] = useState<UserProfileRecord | null>(
    null
  );
  const [editingPermissionsMap, setEditingPermissionsMap] = useState<AdminModulePermissions | null>(
    null
  );
  const [savingAdminPermissions, setSavingAdminPermissions] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [companiesSnap, plansSnap] = await Promise.all([
        getDocs(collection(db, 'companies')),
        getDocs(collection(db, 'plans')),
      ]);
      const loadedCompanies = companiesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as CompanyRecord)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
      setCompanies(loadedCompanies);

      setManagingCompany((prev) =>
        prev ? (loadedCompanies.find((c) => c.id === prev.id) ?? prev) : null
      );

      const loadedPlans = plansSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as PlanRecord);
      setPlans(loadedPlans);
      if (loadedPlans.length > 0) {
        setForm((prev) => ({
          ...prev,
          planId: loadedPlans.some((p) => p.id === prev.planId) ? prev.planId : loadedPlans[0].id,
        }));
      }
      return loadedCompanies;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'companies');
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadManagedAdmins = useCallback(
    async (targetCompany: CompanyRecord) => {
      if (!profile) return;
      setLoadingAdmins(true);
      try {
        const list = await listCompanyAdmins({
          companyId: targetCompany.id,
          companyAdminUids: targetCompany.adminUids ?? [],
          callerUid: profile.uid,
        });
        setManagedAdmins(list);
      } catch (err) {
        setAdminsModalError(
          err instanceof Error
            ? err.message
            : tx('Erro ao carregar administradores.', 'Error loading administrators.')
        );
      } finally {
        setLoadingAdmins(false);
      }
    },
    [profile, tx]
  );

  const openManageAdminsModal = (
    targetCompany: CompanyRecord,
    initialError: string | null = null
  ) => {
    setManagingCompany(targetCompany);
    setAdminsModalError(initialError);
    setAdminsModalSuccess(null);
    setEditingPermissionsAdmin(null);
    setNewAdminName('');
    setNewAdminUsername('');
    setNewAdminPassword('');
    setNewAdminJobTitle('');
    setNewAdminPhone('');
    setNewAdminModules(null);
    void loadManagedAdmins(targetCompany);
  };

  const handleUploadLogoFile = async (
    file: File | undefined,
    mode: 'create' | 'edit'
  ): Promise<void> => {
    if (!file) return;
    if (mode === 'create') {
      setFormError(null);
    } else {
      setEditError(null);
    }
    try {
      const dataUrl = await resizeImageFileToLogoDataUrl(file);
      if (mode === 'create') {
        setForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      } else {
        setEditForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : tx('Erro ao processar logótipo.', 'Error processing logo.');
      if (mode === 'create') {
        setFormError(message);
      } else {
        setEditError(message);
      }
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setFormError(null);

    if (!/^\d{9}$/.test(form.nif.trim())) {
      setFormError(
        tx(
          'O NIF português deve conter exatamente 9 dígitos.',
          'Portuguese tax ID (NIF) must contain exactly 9 digits.'
        )
      );
      return;
    }
    if (!/^\d{4}-\d{3}$/.test(form.postalCode.trim())) {
      setFormError(
        tx(
          'O código postal deve seguir o formato XXXX-XXX.',
          'Postal code must follow the XXXX-XXX format.'
        )
      );
      return;
    }
    if (!isValidCompanyLogoInput(form.logoUrl)) {
      setFormError(
        tx(
          'O logótipo deve ser uma imagem carregada ou um link HTTPS válido.',
          'Logo must be an uploaded image or a valid HTTPS link.'
        )
      );
      return;
    }

    const parsedNormalRate = Number(form.normalHourlyRateEur.replace(',', '.'));
    const parsedOvertimeRate = Number(form.overtimeHourlyRateEur.replace(',', '.'));
    if (!Number.isFinite(parsedNormalRate) || parsedNormalRate < 0 || parsedNormalRate > 5000) {
      setFormError(
        tx(
          'O valor da hora normal deve estar entre 0 e 5000 EUR.',
          'Normal hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }
    if (
      !Number.isFinite(parsedOvertimeRate) ||
      parsedOvertimeRate < 0 ||
      parsedOvertimeRate > 5000
    ) {
      setFormError(
        tx(
          'O valor da hora extra deve estar entre 0 e 5000 EUR.',
          'Overtime hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }

    const normalizedAdminUsername = normalizeAdminUsername(form.adminUsername);
    if (form.adminName.trim().length < 2) {
      setFormError(
        tx(
          'Indique o nome completo do administrador inicial da empresa.',
          'Provide the full name of the initial company administrator.'
        )
      );
      return;
    }
    if (!isValidAdminUsernameFormat(normalizedAdminUsername)) {
      setFormError(
        tx(
          'O nome de utilizador do administrador deve ter entre 3 e 40 carateres (minúsculas, números, ".", "_" ou "-").',
          'Administrator username must be 3 to 40 characters (lowercase letters, numbers, ".", "_", or "-").'
        )
      );
      return;
    }
    if (form.adminPassword.length < 6) {
      setFormError(
        tx(
          'A palavra-passe inicial do administrador deve ter pelo menos 6 carateres.',
          'Initial administrator password must be at least 6 characters.'
        )
      );
      return;
    }

    const sanitizedLogo = sanitizeCompanyLogoUrl(form.logoUrl) ?? '';

    setSubmitting(true);
    let createdCompanyRecord: CompanyRecord | null = null;
    try {
      await assertActiveDeviceSession(profile.uid);

      const usernameAvailable = await checkAdminUsernameAvailable(normalizedAdminUsername);
      if (!usernameAvailable) {
        setFormError(
          tx(
            'Este nome de utilizador já está registado noutra conta. Escolha outro identificador.',
            'This username is already registered. Choose another identifier.'
          )
        );
        setSubmitting(false);
        return;
      }

      const companyRef = doc(collection(db, 'companies'));
      const companyPayload = {
        name: form.name.trim(),
        nif: form.nif.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        postalCode: form.postalCode.trim(),
        city: form.city.trim(),
        logoUrl: sanitizedLogo,
        timezone: 'Europe/Lisbon' as const,
        currency: 'EUR' as const,
        planId: form.planId,
        status: 'ATIVA' as const,
        requireGpsOnClock: true,
        maxGpsAccuracyMeters: 30,
        pushRemindersEnabled: true,
        reminderGraceMinutes: 15,
        toleranceMinutes: 10,
        normalHourlyRateEur: Math.round(parsedNormalRate * 100) / 100,
        overtimeHourlyRateEur: Math.round(parsedOvertimeRate * 100) / 100,
        workplaceIds: [] as string[],
        adminUids: [] as string[],
        enabledModules: createCompanyModules,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(companyRef, companyPayload);

      createdCompanyRecord = {
        id: companyRef.id,
        name: companyPayload.name,
        nif: companyPayload.nif,
        email: companyPayload.email,
        phone: companyPayload.phone,
        address: companyPayload.address,
        postalCode: companyPayload.postalCode,
        city: companyPayload.city,
        logoUrl: companyPayload.logoUrl,
        timezone: companyPayload.timezone,
        currency: companyPayload.currency,
        planId: companyPayload.planId,
        status: companyPayload.status,
        requireGpsOnClock: companyPayload.requireGpsOnClock,
        maxGpsAccuracyMeters: companyPayload.maxGpsAccuracyMeters,
        pushRemindersEnabled: companyPayload.pushRemindersEnabled,
        reminderGraceMinutes: companyPayload.reminderGraceMinutes,
        toleranceMinutes: companyPayload.toleranceMinutes,
        normalHourlyRateEur: companyPayload.normalHourlyRateEur,
        overtimeHourlyRateEur: companyPayload.overtimeHourlyRateEur,
        workplaceIds: [],
        adminUids: [],
        enabledModules: createCompanyModules,
      };

      await recordAuditEntry({
        companyId: companyRef.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'EMPRESA_CRIADA',
        targetCollection: 'companies',
        targetId: companyRef.id,
        summary: `Empresa ${companyPayload.name} (NIF ${companyPayload.nif}) registada com administrador inicial @${normalizedAdminUsername}.`,
      });

      const createdAdmin = await createCompanyAdminAccount({
        companyId: companyRef.id,
        companyName: companyPayload.name,
        currentAdminUids: [],
        fullName: form.adminName.trim(),
        username: normalizedAdminUsername,
        password: form.adminPassword,
        phone: form.adminPhone,
        jobTitle: form.adminJobTitle,
        adminModules: createAdminModules,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });

      const { enabled, total } = countEnabledAdminModules(
        modulePermissions,
        createAdminModules,
        createCompanyModules
      );
      setCreatedBanner({
        companyName: companyPayload.name,
        fullName: form.adminName.trim(),
        username: createdAdmin.username,
        password: form.adminPassword,
        accessSummary:
          createAdminModules === null
            ? tx(`Acesso completo (${enabled}/${total})`, `Full access (${enabled}/${total})`)
            : tx(`Personalizado (${enabled}/${total})`, `Custom (${enabled}/${total})`),
      });
      setCopiedBanner(false);

      selectCompany(companyRef.id);
      await reloadCompanies();
      await loadData();

      setModalOpen(false);
      setCreateCompanyModules(null);
      setCreateAdminModules(null);
      setShowCreateAdminPassword(false);
      setForm({
        name: '',
        nif: '',
        email: '',
        phone: '',
        address: '',
        postalCode: '',
        city: '',
        planId: plans[0]?.id ?? 'profissional',
        normalHourlyRateEur: '8.50',
        overtimeHourlyRateEur: '12.75',
        logoUrl: '',
        adminName: '',
        adminUsername: '',
        adminPassword: '',
        adminJobTitle: '',
        adminPhone: '',
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : tx('Erro ao registar empresa.', 'Error registering company.');
      if (createdCompanyRecord) {
        // Evita empresas duplicadas: seleciona a empresa criada e abre logo o gestor de administradores
        selectCompany(createdCompanyRecord.id);
        await reloadCompanies().catch(() => undefined);
        await loadData().catch(() => undefined);
        setModalOpen(false);
        openManageAdminsModal(
          createdCompanyRecord,
          tx(
            `Empresa registada, mas ocorreu um erro ao criar o administrador inicial: ${message}`,
            `Company created, but initial administrator creation failed: ${message}`
          )
        );
      } else {
        setFormError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCredentialsBanner = async () => {
    if (!createdBanner) return;
    const text = `Empresa: ${createdBanner.companyName}\nAdministrador: ${createdBanner.fullName}\nUtilizador: ${createdBanner.username}\nPalavra-passe: ${createdBanner.password}\nAcessos: ${createdBanner.accessSummary}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBanner(true);
      window.setTimeout(() => setCopiedBanner(false), 2500);
    } catch {
      // Silencioso caso clipboard esteja bloqueado no iframe
    }
  };

  const handleCreateAdminForCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !managingCompany) return;
    setAdminsModalError(null);
    setAdminsModalSuccess(null);
    setCreatingCompanyAdmin(true);

    try {
      const res = await createCompanyAdminAccount({
        companyId: managingCompany.id,
        companyName: managingCompany.name,
        currentAdminUids: managingCompany.adminUids ?? [],
        fullName: newAdminName,
        username: newAdminUsername,
        password: newAdminPassword,
        phone: newAdminPhone,
        jobTitle: newAdminJobTitle,
        adminModules: newAdminModules,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });

      const { enabled, total } = countEnabledAdminModules(
        modulePermissions,
        newAdminModules,
        managingCompany.enabledModules ?? null
      );
      setCreatedBanner({
        companyName: managingCompany.name,
        fullName: newAdminName.trim(),
        username: res.username,
        password: newAdminPassword,
        accessSummary:
          newAdminModules === null
            ? tx(`Acesso completo (${enabled}/${total})`, `Full access (${enabled}/${total})`)
            : tx(`Personalizado (${enabled}/${total})`, `Custom (${enabled}/${total})`),
      });

      setAdminsModalSuccess(
        tx(
          `Administrador "${newAdminName.trim()}" (@${res.username}) criado e vinculado imediatamente à empresa.`,
          `Administrator "${newAdminName.trim()}" (@${res.username}) created and linked immediately to the company.`
        )
      );
      setNewAdminName('');
      setNewAdminUsername('');
      setNewAdminPassword('');
      setNewAdminJobTitle('');
      setNewAdminPhone('');
      setNewAdminModules(null);

      await reloadCompanies();
      const updatedCompanies = await loadData();
      const refreshedTarget = updatedCompanies.find((c) => c.id === managingCompany.id) ?? {
        ...managingCompany,
        adminUids: res.nextAdminUids,
      };
      setManagingCompany(refreshedTarget);
      await loadManagedAdmins(refreshedTarget);
    } catch (err) {
      setAdminsModalError(
        err instanceof Error
          ? err.message
          : tx('Erro ao criar administrador.', 'Failed to create administrator.')
      );
    } finally {
      setCreatingCompanyAdmin(false);
    }
  };

  const handleToggleCompanyAdminStatus = async (targetAdmin: UserProfileRecord) => {
    if (!profile || !managingCompany) return;
    setAdminsModalError(null);
    setAdminsModalSuccess(null);
    setTogglingAdminUid(targetAdmin.uid);
    try {
      const nextActive = !targetAdmin.active;
      const nextAdminUids = await toggleCompanyAdminStatus({
        companyId: managingCompany.id,
        currentAdminUids: managingCompany.adminUids ?? [],
        targetProfile: targetAdmin,
        nextActive,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });

      setAdminsModalSuccess(
        nextActive
          ? tx(
              `Administrador "${targetAdmin.fullName}" ativado com sucesso.`,
              `Administrator "${targetAdmin.fullName}" activated.`
            )
          : tx(
              `Administrador "${targetAdmin.fullName}" desativado com sucesso.`,
              `Administrator "${targetAdmin.fullName}" deactivated.`
            )
      );
      await reloadCompanies();
      const updatedCompanies = await loadData();
      const refreshedTarget = updatedCompanies.find((c) => c.id === managingCompany.id) ?? {
        ...managingCompany,
        adminUids: nextAdminUids,
      };
      setManagingCompany(refreshedTarget);
      await loadManagedAdmins(refreshedTarget);
    } catch (err) {
      setAdminsModalError(
        err instanceof Error
          ? err.message
          : tx('Erro ao alterar estado do administrador.', 'Error updating administrator status.')
      );
    } finally {
      setTogglingAdminUid(null);
    }
  };

  const handleSaveAdminPermissions = async () => {
    if (!profile || !managingCompany || !editingPermissionsAdmin) return;
    setAdminsModalError(null);
    setAdminsModalSuccess(null);
    setSavingAdminPermissions(true);
    try {
      await updateCompanyAdminPermissions({
        companyId: managingCompany.id,
        companyName: managingCompany.name,
        companyAdminUids: managingCompany.adminUids ?? [],
        targetProfile: editingPermissionsAdmin,
        adminModules: editingPermissionsMap,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });
      setAdminsModalSuccess(
        tx(
          `Blocos de acesso de "${editingPermissionsAdmin.fullName}" atualizados.`,
          `Access blocks updated for "${editingPermissionsAdmin.fullName}".`
        )
      );
      setEditingPermissionsAdmin(null);
      await loadManagedAdmins(managingCompany);
    } catch (err) {
      setAdminsModalError(
        err instanceof Error
          ? err.message
          : tx('Erro ao guardar blocos de acesso.', 'Error saving access blocks.')
      );
    } finally {
      setSavingAdminPermissions(false);
    }
  };

  const openEditModal = (targetCompany: CompanyRecord) => {
    setEditError(null);
    setEditingCompany(targetCompany);
    setEditForm({
      name: targetCompany.name,
      email: targetCompany.email,
      phone: targetCompany.phone,
      address: targetCompany.address,
      postalCode: targetCompany.postalCode,
      city: targetCompany.city,
      planId: targetCompany.planId,
      status: targetCompany.status,
      normalHourlyRateEur: (typeof targetCompany.normalHourlyRateEur === 'number'
        ? targetCompany.normalHourlyRateEur
        : 8.5
      ).toFixed(2),
      overtimeHourlyRateEur: (typeof targetCompany.overtimeHourlyRateEur === 'number'
        ? targetCompany.overtimeHourlyRateEur
        : 12.75
      ).toFixed(2),
      logoUrl: targetCompany.logoUrl ?? '',
    });
    setEditCompanyModules(normalizeCompanyModulePermissions(targetCompany.enabledModules));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !editingCompany) return;
    setEditError(null);

    if (!/^\d{4}-\d{3}$/.test(editForm.postalCode.trim())) {
      setEditError(
        tx(
          'O código postal deve seguir o formato XXXX-XXX.',
          'Postal code must follow the XXXX-XXX format.'
        )
      );
      return;
    }
    if (!isValidCompanyLogoInput(editForm.logoUrl)) {
      setEditError(
        tx(
          'O logótipo deve ser uma imagem carregada ou um link HTTPS válido.',
          'Logo must be an uploaded image or a valid HTTPS link.'
        )
      );
      return;
    }

    const parsedNormalRate = Number(editForm.normalHourlyRateEur.replace(',', '.'));
    const parsedOvertimeRate = Number(editForm.overtimeHourlyRateEur.replace(',', '.'));
    if (!Number.isFinite(parsedNormalRate) || parsedNormalRate < 0 || parsedNormalRate > 5000) {
      setEditError(
        tx(
          'O valor da hora normal deve estar entre 0 e 5000 EUR.',
          'Normal hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }
    if (
      !Number.isFinite(parsedOvertimeRate) ||
      parsedOvertimeRate < 0 ||
      parsedOvertimeRate > 5000
    ) {
      setEditError(
        tx(
          'O valor da hora extra deve estar entre 0 e 5000 EUR.',
          'Overtime hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }

    const sanitizedLogo = sanitizeCompanyLogoUrl(editForm.logoUrl) ?? '';

    setEditSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      await updateDoc(doc(db, 'companies', editingCompany.id), {
        name: editForm.name.trim(),
        email: editForm.email.trim().toLowerCase(),
        phone: editForm.phone.trim(),
        address: editForm.address.trim(),
        postalCode: editForm.postalCode.trim(),
        city: editForm.city.trim(),
        planId: editForm.planId,
        status: editForm.status,
        normalHourlyRateEur: Math.round(parsedNormalRate * 100) / 100,
        overtimeHourlyRateEur: Math.round(parsedOvertimeRate * 100) / 100,
        logoUrl: sanitizedLogo,
        enabledModules: editCompanyModules,
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: editingCompany.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'EMPRESA_CONFIGURADA_SUPERADMIN',
        targetCollection: 'companies',
        targetId: editingCompany.id,
        summary: `Superadmin atualizou a configuração e logótipo da empresa ${editForm.name.trim()}.`,
      });

      await reloadCompanies();
      await loadData();
      setEditingCompany(null);
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : tx('Erro ao atualizar empresa.', 'Error updating company.')
      );
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleToggleStatus = async (targetCompany: CompanyRecord) => {
    if (!profile) return;
    const nextStatus: CompanyStatus = targetCompany.status === 'ATIVA' ? 'SUSPENSA' : 'ATIVA';
    try {
      await assertActiveDeviceSession(profile.uid);
      await updateDoc(doc(db, 'companies', targetCompany.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordAuditEntry({
        companyId: targetCompany.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'EMPRESA_ESTADO_ALTERADO',
        targetCollection: 'companies',
        targetId: targetCompany.id,
        summary: `Estado da empresa ${targetCompany.name} alterado para ${nextStatus}.`,
      });
      await reloadCompanies();
      await loadData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `companies/${targetCompany.id}`);
    }
  };

  const handleOpenCompanyPanel = async (targetCompany: CompanyRecord) => {
    await startCompanyAdminAccess(targetCompany).catch(() => {
      selectCompany(targetCompany.id);
    });
    navigate('/admin');
  };

  const handleOpenEnvironmentPicker = (companyId: string) => {
    selectCompany(companyId);
    navigate(`/superadmin?empresa=${encodeURIComponent(companyId)}#acessar-ambiente`);
  };

  const filtered = companies.filter(
    (c) =>
      c.name.toLowerCase().includes(search.trim().toLowerCase()) || c.nif.includes(search.trim())
  );

  const planMap = new Map(plans.map((p) => [p.id, p]));

  const formatCompanyStatus = (status: CompanyStatus) => {
    if (status === 'ATIVA') return tx('Ativa', 'Active');
    if (status === 'TRIAL') return tx('Experimental', 'Trial');
    if (status === 'SUSPENSA') return tx('Suspensa', 'Suspended');
    return status;
  };

  return (
    <div>
      <PageHeader
        title={tx('Empresas', 'Companies')}
        subtitle={tx(
          'Cadastro de clientes SaaS com criação direta do administrador inicial, blocos de acesso e ambiente isolado por companyId.',
          'SaaS client directory with direct initial administrator provisioning, access blocks, and isolated companyId environment.'
        )}
        actions={
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setModalOpen(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Nova empresa', 'New company')}</span>
          </button>
        }
      />

      {createdBanner && (
        <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs text-emerald-950">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold">
                  {tx(
                    `Credenciais de administrador criadas para "${createdBanner.companyName}"`,
                    `Administrator credentials created for "${createdBanner.companyName}"`
                  )}
                </p>
                <p className="mt-1 text-emerald-900">
                  {tx('Administrador:', 'Administrator:')}{' '}
                  <span className="font-semibold">{createdBanner.fullName}</span> ·{' '}
                  {tx('Utilizador:', 'Username:')}{' '}
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono font-bold text-slate-900">
                    {createdBanner.username}
                  </span>{' '}
                  · {tx('Palavra-passe:', 'Password:')}{' '}
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono font-bold text-slate-900">
                    {createdBanner.password}
                  </span>{' '}
                  · {tx('Blocos:', 'Blocks:')}{' '}
                  <span className="font-semibold">{createdBanner.accessSummary}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyCredentialsBanner()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                {copiedBanner ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedBanner ? tx('Copiado', 'Copied') : tx('Copiar acessos', 'Copy')}</span>
              </button>
              <button
                type="button"
                onClick={() => setCreatedBanner(null)}
                aria-label={tx('Fechar aviso', 'Dismiss notice')}
                className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 sm:max-w-sm">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tx('Pesquisar por nome ou NIF...', 'Search by name or NIF...')}
          className="w-full text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar empresas...', 'Loading companies...')}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Building2 className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem empresas registadas', 'No companies registered')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'Registe uma empresa para gerir obras, funcionários e testar a marcação de ponto.',
                'Register a company to manage sites, employees, and test time tracking.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Empresa', 'Company')}</th>
                  <th className="px-5 py-3">{tx('NIF', 'Tax ID')}</th>
                  <th className="px-5 py-3">{tx('Localidade', 'City')}</th>
                  <th className="px-5 py-3">{tx('Admins', 'Admins')}</th>
                  <th className="px-5 py-3">{tx('Plano', 'Plan')}</th>
                  <th className="px-5 py-3">{tx('Estado', 'Status')}</th>
                  <th className="px-5 py-3 text-right">{tx('Ações', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => {
                  const plan = planMap.get(c.planId);
                  const adminCount = (c.adminUids ?? []).length;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <SidebarAvatar
                            src={c.logoUrl}
                            alt={c.name}
                            fallbackLabel={c.name}
                            kind="company"
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{c.name}</p>
                            <p className="truncate text-xs text-slate-500">{c.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                        {c.nif}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {c.postalCode} · {c.city}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                          <Users className="h-3 w-3 text-indigo-600" />
                          <span>{adminCount}</span>
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700">
                        {plan
                          ? `${plan.name} · ${formatCurrencyEUR(plan.monthlyPriceEur, language)}/${tx('mês', 'mo')}`
                          : c.planId}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        <span
                          className={c.status === 'ATIVA' ? 'text-emerald-700' : 'text-amber-700'}
                        >
                          {formatCompanyStatus(c.status)}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openManageAdminsModal(c)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>{tx('Admins / Acessos', 'Admins / Access')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            <Settings2 className="h-3.5 w-3.5 text-indigo-600" />
                            <span>{tx('Configurar', 'Configure')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenCompanyPanel(c)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                          >
                            <LayoutDashboard className="h-3.5 w-3.5" />
                            <span>{tx('Abrir painel', 'Open panel')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEnvironmentPicker(c.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                          >
                            <Fingerprint className="h-3.5 w-3.5" />
                            <span>{tx('Acessar ambiente', 'Access environment')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(c)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            {c.status === 'ATIVA'
                              ? tx('Suspender', 'Suspend')
                              : tx('Ativar', 'Activate')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {tx(
                    'Registar nova empresa e administrador',
                    'Register new company & administrator'
                  )}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'A empresa e a conta inicial de administrador ficam imediatamente vinculadas e prontas para login.',
                    'The company and initial administrator account are linked and ready to sign in immediately.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {formError}
              </div>
            )}

            <form onSubmit={handleCreate} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:col-span-2">
                <p className="mb-2.5 text-xs font-semibold text-slate-700">
                  {tx(
                    'Logótipo da empresa (exibido na barra lateral web)',
                    'Company logo (shown in the web sidebar)'
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-3.5">
                  <SidebarAvatar
                    src={form.logoUrl}
                    alt={form.name || tx('Logótipo da empresa', 'Company logo')}
                    fallbackLabel={form.name || 'EM'}
                    kind="company"
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={createLogoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadLogoFile(e.target.files?.[0], 'create');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => createLogoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>{tx('Carregar imagem', 'Upload image')}</span>
                      </button>
                      {form.logoUrl && (
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, logoUrl: '' })}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tx('Remover', 'Remove')}</span>
                        </button>
                      )}
                    </div>
                    <input
                      type="url"
                      value={form.logoUrl.startsWith('data:') ? '' : form.logoUrl}
                      onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                      placeholder={
                        form.logoUrl.startsWith('data:')
                          ? tx('Imagem carregada localmente', 'Image uploaded locally')
                          : tx(
                              'Ou cole o URL HTTPS da logo (https://...)',
                              'Or paste the logo HTTPS URL (https://...)'
                            )
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Denominação social', 'Company legal name')}
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={tx(
                    'Ex: Lusitana Engenharia, Lda.',
                    'E.g. Lusitana Engineering Ltd.'
                  )}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('NIF (9 dígitos)', 'Tax ID / NIF (9 digits)')}
                </label>
                <input
                  required
                  maxLength={9}
                  value={form.nif}
                  onChange={(e) => setForm({ ...form, nif: e.target.value })}
                  placeholder="500123456"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Telemóvel / Telefone', 'Mobile / Phone')}
                </label>
                <input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="210000000"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('E-mail corporativo', 'Corporate email')}
                </label>
                <input
                  required
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="geral@empresa.pt"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Morada', 'Address')}
                </label>
                <input
                  required
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Av. da Liberdade, 100"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Código postal', 'Postal code')}
                </label>
                <input
                  required
                  value={form.postalCode}
                  onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  placeholder="1250-144"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Localidade', 'City')}
                </label>
                <input
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder={tx('Lisboa', 'Lisbon')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Plano de subscrição', 'Subscription plan')}
                </label>
                <select
                  value={form.planId}
                  onChange={(e) => setForm({ ...form, planId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatCurrencyEUR(p.monthlyPriceEur, language)}/{tx('mês', 'mo')}{' '}
                      (
                      {tx('até {{max}} funcionários', 'up to {{max}} employees', {
                        max: p.maxEmployees,
                      })}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora normal (€/h)', 'Normal hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={form.normalHourlyRateEur}
                  onChange={(e) => setForm({ ...form, normalHourlyRateEur: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora extra (€/h)', 'Overtime hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={form.overtimeHourlyRateEur}
                  onChange={(e) => setForm({ ...form, overtimeHourlyRateEur: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <CompanyModulesSelector
                  value={createCompanyModules}
                  onChange={setCreateCompanyModules}
                  globalPermissions={modulePermissions}
                  companyName={form.name.trim() || undefined}
                />
              </div>

              <div className="mt-2 border-t border-slate-200 pt-4 sm:col-span-2">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-indigo-600" />
                  <p className="text-sm font-bold text-slate-900">
                    {tx(
                      'Administrador Inicial da Empresa e Nível de Acesso',
                      'Initial Company Administrator & Access Level'
                    )}
                  </p>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {tx(
                    'Crie já o utilizador que irá gerir a empresa e defina quais os blocos do painel administrativo a que terá acesso.',
                    'Provision the initial company administrator right away and define which administrative panel blocks they can access.'
                  )}
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Nome completo do administrador', 'Administrator full name')}
                </label>
                <input
                  required
                  minLength={2}
                  value={form.adminName}
                  onChange={(e) => setForm({ ...form, adminName: e.target.value })}
                  placeholder="Maria Silva"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Utilizador de acesso (login)', 'Access username (login)')}
                </label>
                <input
                  required
                  minLength={3}
                  maxLength={40}
                  value={form.adminUsername}
                  onChange={(e) =>
                    setForm({ ...form, adminUsername: e.target.value.toLowerCase() })
                  }
                  placeholder="maria.silva"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  {tx(
                    'Minúsculas, números, ".", "_" ou "-".',
                    'Lowercase letters, numbers, ".", "_", or "-".'
                  )}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Palavra-passe inicial', 'Initial password')}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ ...form, adminPassword: generateStrongAdminPassword() });
                      setShowCreateAdminPassword(true);
                    }}
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    {tx('Gerar automática', 'Generate')}
                  </button>
                </div>
                <div className="relative mt-1">
                  <input
                    required
                    minLength={6}
                    type={showCreateAdminPassword ? 'text' : 'password'}
                    value={form.adminPassword}
                    onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
                    placeholder={tx('Mínimo 6 carateres', 'Minimum 6 characters')}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 pr-10 text-sm outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreateAdminPassword((prev) => !prev)}
                    aria-label={tx('Mostrar ou ocultar palavra-passe', 'Show or hide password')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    {showCreateAdminPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Cargo / Função', 'Role / Job title')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  value={form.adminJobTitle}
                  onChange={(e) => setForm({ ...form, adminJobTitle: e.target.value })}
                  placeholder={tx('Diretora de Operações', 'Operations Manager')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Telemóvel do administrador', 'Administrator mobile')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  value={form.adminPhone}
                  onChange={(e) => setForm({ ...form, adminPhone: e.target.value })}
                  placeholder="910000000"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 sm:max-w-xs"
                />
              </div>

              <div className="sm:col-span-2">
                <AdminAccessBlocksSelector
                  value={createAdminModules}
                  onChange={setCreateAdminModules}
                  globalPermissions={modulePermissions}
                  companyPermissions={createCompanyModules}
                />
              </div>

              <div className="mt-3 flex justify-end gap-2.5 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {submitting
                      ? tx('A criar empresa e admin...', 'Creating company & admin...')
                      : tx('Criar empresa e administrador', 'Create company & admin')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {managingCompany && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {tx(
                    `Administradores e Acessos — ${managingCompany.name}`,
                    `Administrators & Access — ${managingCompany.name}`
                  )}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Crie logins administrativos, defina blocos de acesso por módulo e gerencie contas ativas desta empresa.',
                    'Create admin logins, assign per-module access blocks, and manage active accounts for this company.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManagingCompany(null);
                  setEditingPermissionsAdmin(null);
                }}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {adminsModalError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {adminsModalError}
              </div>
            )}

            {adminsModalSuccess && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                {adminsModalSuccess}
              </div>
            )}

            {editingPermissionsAdmin && (
              <div className="mt-4 space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {tx(
                        `Editar blocos de acesso: ${editingPermissionsAdmin.fullName}`,
                        `Edit access blocks: ${editingPermissionsAdmin.fullName}`
                      )}
                    </p>
                    <p className="font-mono text-xs text-slate-600">
                      {editingPermissionsAdmin.username
                        ? `@${editingPermissionsAdmin.username}`
                        : editingPermissionsAdmin.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingPermissionsAdmin(null)}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-white"
                  >
                    {tx('Cancelar', 'Cancel')}
                  </button>
                </div>

                <AdminAccessBlocksSelector
                  value={editingPermissionsMap}
                  onChange={setEditingPermissionsMap}
                  globalPermissions={modulePermissions}
                  companyPermissions={managingCompany.enabledModules ?? null}
                />

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPermissionsAdmin(null)}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {tx('Fechar', 'Close')}
                  </button>
                  <button
                    type="button"
                    disabled={savingAdminPermissions}
                    onClick={() => void handleSaveAdminPermissions()}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {savingAdminPermissions && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{tx('Guardar blocos de acesso', 'Save access blocks')}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4 rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  {tx(
                    `Administradores da empresa (${managedAdmins.length})`,
                    `Company administrators (${managedAdmins.length})`
                  )}
                </h3>
              </div>

              {loadingAdmins ? (
                <div className="flex items-center gap-2 p-5 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  <span>{tx('A carregar administradores...', 'Loading administrators...')}</span>
                </div>
              ) : managedAdmins.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">
                  {tx(
                    'Ainda não existe nenhum administrador registado para esta empresa. Utilize o formulário abaixo para criar o primeiro acesso.',
                    'No administrators registered for this company yet. Use the form below to create the first login.'
                  )}
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {managedAdmins.map((admin) => {
                    const { enabled, total } = countEnabledAdminModules(
                      modulePermissions,
                      admin.adminModules,
                      managingCompany.enabledModules ?? null
                    );
                    const isCustom = Boolean(admin.adminModules);
                    const busy = togglingAdminUid === admin.uid;
                    return (
                      <div
                        key={admin.uid}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-slate-900">{admin.fullName}</p>
                            <span className="font-mono text-[11px] text-slate-600">
                              {admin.username ? `@${admin.username}` : admin.email}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                admin.active
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {admin.active ? tx('Ativo', 'Active') : tx('Desativado', 'Disabled')}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                isCustom
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-indigo-50 text-indigo-700'
                              }`}
                            >
                              {isCustom
                                ? tx(
                                    `Personalizado (${enabled}/${total})`,
                                    `Custom (${enabled}/${total})`
                                  )
                                : tx(
                                    `Completo (${enabled}/${total})`,
                                    `Full (${enabled}/${total})`
                                  )}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {admin.jobTitle || tx('Administrador', 'Administrator')} ·{' '}
                            {admin.lastLoginAtIso
                              ? tx('Último login:', 'Last sign-in:') +
                                ' ' +
                                formatDateTimePT(admin.lastLoginAtIso, language)
                              : tx('Ainda sem login', 'No sign-in yet')}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPermissionsAdmin(admin);
                              setEditingPermissionsMap(admin.adminModules ?? null);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            <span>{tx('Editar blocos', 'Edit blocks')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleCompanyAdminStatus(admin)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : admin.active ? (
                              <UserX className="h-3.5 w-3.5 text-rose-600" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                            )}
                            <span>
                              {admin.active
                                ? tx('Desativar', 'Deactivate')
                                : tx('Ativar', 'Activate')}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <form
              onSubmit={handleCreateAdminForCompany}
              className="mt-4 space-y-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 p-4"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {tx('Novo administrador para esta empresa', 'New administrator for this company')}
                </h3>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Nome completo', 'Full name')}
                  </label>
                  <input
                    required
                    minLength={2}
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    placeholder="João Costa"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Utilizador de acesso', 'Username')}
                  </label>
                  <input
                    required
                    minLength={3}
                    maxLength={40}
                    value={newAdminUsername}
                    onChange={(e) => setNewAdminUsername(e.target.value.toLowerCase())}
                    placeholder="joao.costa"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">
                      {tx('Palavra-passe inicial', 'Initial password')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setNewAdminPassword(generateStrongAdminPassword());
                        setShowNewAdminPassword(true);
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      {tx('Gerar automática', 'Generate')}
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <input
                      required
                      minLength={6}
                      type={showNewAdminPassword ? 'text' : 'password'}
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      placeholder={tx('Mínimo 6 carateres', 'Minimum 6 characters')}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 pr-10 text-sm outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewAdminPassword((prev) => !prev)}
                      aria-label={tx('Mostrar ou ocultar palavra-passe', 'Show or hide password')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                    >
                      {showNewAdminPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Cargo / Função', 'Role / Job title')}{' '}
                    <span className="font-normal text-slate-400">
                      {tx('(opcional)', '(optional)')}
                    </span>
                  </label>
                  <input
                    value={newAdminJobTitle}
                    onChange={(e) => setNewAdminJobTitle(e.target.value)}
                    placeholder={tx('Gestor de Obras', 'Site Manager')}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <AdminAccessBlocksSelector
                value={newAdminModules}
                onChange={setNewAdminModules}
                globalPermissions={modulePermissions}
                companyPermissions={managingCompany.enabledModules ?? null}
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creatingCompanyAdmin}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {creatingCompanyAdmin ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {creatingCompanyAdmin
                      ? tx('A criar administrador...', 'Creating administrator...')
                      : tx('Criar e vincular administrador', 'Create & link administrator')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingCompany && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {tx('Configurar empresa', 'Configure company')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'NIF {{nif}} · Defina a logo exibida na barra lateral da empresa',
                    'Tax ID {{nif}} · Set the logo shown in the company sidebar',
                    { nif: editingCompany.nif }
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCompany(null)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 sm:col-span-2">
                <p className="mb-2.5 text-xs font-bold text-slate-800">
                  {tx('Logo da empresa (barra lateral web)', 'Company logo (web sidebar)')}
                </p>
                <div className="flex flex-wrap items-center gap-3.5">
                  <SidebarAvatar
                    src={editForm.logoUrl}
                    alt={editForm.name || editingCompany.name}
                    fallbackLabel={editForm.name || editingCompany.name}
                    kind="company"
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={editLogoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadLogoFile(e.target.files?.[0], 'edit');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => editLogoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>{tx('Carregar logo', 'Upload logo')}</span>
                      </button>
                      {editForm.logoUrl && (
                        <button
                          type="button"
                          onClick={() => setEditForm({ ...editForm, logoUrl: '' })}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tx('Remover logo', 'Remove logo')}</span>
                        </button>
                      )}
                    </div>
                    <input
                      type="url"
                      value={editForm.logoUrl.startsWith('data:') ? '' : editForm.logoUrl}
                      onChange={(e) => setEditForm({ ...editForm, logoUrl: e.target.value })}
                      placeholder={
                        editForm.logoUrl.startsWith('data:')
                          ? tx(
                              'Imagem carregada (guardada em base64 segura)',
                              'Image uploaded (saved as secure base64)'
                            )
                          : tx(
                              'Ou cole o URL HTTPS da logo (https://...)',
                              'Or paste the logo HTTPS URL (https://...)'
                            )
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Denominação social', 'Company legal name')}
                </label>
                <input
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('E-mail corporativo', 'Corporate email')}
                </label>
                <input
                  required
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Telemóvel / Telefone', 'Mobile / Phone')}
                </label>
                <input
                  required
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Morada', 'Address')}
                </label>
                <input
                  required
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Código postal', 'Postal code')}
                </label>
                <input
                  required
                  value={editForm.postalCode}
                  onChange={(e) => setEditForm({ ...editForm, postalCode: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Localidade', 'City')}
                </label>
                <input
                  required
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Plano de subscrição', 'Subscription plan')}
                </label>
                <select
                  value={editForm.planId}
                  onChange={(e) => setEditForm({ ...editForm, planId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatCurrencyEUR(p.monthlyPriceEur, language)}/{tx('mês', 'mo')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Estado', 'Status')}
                </label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm({ ...editForm, status: e.target.value as CompanyStatus })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  <option value="ATIVA">{tx('Ativa', 'Active')}</option>
                  <option value="TRIAL">{tx('Experimental', 'Trial')}</option>
                  <option value="SUSPENSA">{tx('Suspensa', 'Suspended')}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora normal (€/h)', 'Normal hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={editForm.normalHourlyRateEur}
                  onChange={(e) =>
                    setEditForm({ ...editForm, normalHourlyRateEur: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora extra (€/h)', 'Overtime hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={editForm.overtimeHourlyRateEur}
                  onChange={(e) =>
                    setEditForm({ ...editForm, overtimeHourlyRateEur: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <CompanyModulesSelector
                  value={editCompanyModules}
                  onChange={setEditCompanyModules}
                  globalPermissions={modulePermissions}
                  companyName={editForm.name || editingCompany.name}
                />
              </div>

              <div className="mt-3 flex justify-end gap-2.5 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setEditingCompany(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {editSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {editSubmitting
                      ? tx('A guardar...', 'Saving...')
                      : tx('Guardar configuração', 'Save configuration')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
