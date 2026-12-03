import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  HardHat,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { EmployeeModulePermissions, countEnabledEmployeeModules } from '../../../shared/modules';
import { getCurrentLisbonDateKey } from '../../../shared/workdayEngine';
import { EmployeeAccessBlocksSelector } from '../../components/admin/EmployeeAccessBlocksSelector';
import { EmployeeAccessModal } from '../../components/admin/EmployeeAccessModal';
import { PageHeader } from '../../components/common/PageHeader';
import { db } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { apiRequest, isApiBackendUnavailableError } from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import { applyCompensationRateUpdate } from '../../services/compensation';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import {
  createEmployeeWithOptionalAccess,
  generateSecureTemporaryPassword,
  getEmployeeAccessStatus,
  isFirestorePermissionDeniedError,
  isSyntheticAuthEmail,
  isValidEmployeeUsernameFormat,
  normalizeEmployeeUsername,
  syncEmployeeEmailInvitationSafe,
  validateEmployeeAccessInput,
} from '../../services/employeeAccess';
import {
  CompensationRateRecord,
  EmployeeRecord,
  ScheduleRecord,
  WorkplaceRecord,
  getEmployeeAssignedWorkplaceIds,
} from '../../types/domain';
import { mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { formatCurrencyEUR, formatDateTimePT } from '../../utils/formatters';

interface EmployeeFormState {
  fullName: string;
  email: string;
  phone: string;
  nif: string;
  jobTitle: string;
  department: string;
  employeeGroup: string;
  workplaceIds: string[];
  scheduleId: string;
  normalHourlyRateEur: string;
  overtimeHourlyRateEur: string;
  rateEffectiveFrom: string;
  createAccess: boolean;
  username: string;
  password: string;
  confirmPassword: string;
  accessActive: boolean;
  forcePasswordChange: boolean;
  employeeModules: EmployeeModulePermissions | null;
}

function buildEmptyEmployeeForm(): EmployeeFormState {
  return {
    fullName: '',
    email: '',
    phone: '',
    nif: '',
    jobTitle: '',
    department: '',
    employeeGroup: '',
    workplaceIds: [],
    scheduleId: '',
    normalHourlyRateEur: '',
    overtimeHourlyRateEur: '',
    rateEffectiveFrom: getCurrentLisbonDateKey(),
    createAccess: false,
    username: '',
    password: '',
    confirmPassword: '',
    accessActive: true,
    forcePasswordChange: true,
    employeeModules: null,
  };
}

export function EmployeesPage() {
  const { profile, company, modulePermissions, isModuleEnabled } = useAuth();
  const { language, tx } = useLanguage();
  const canManageCompensation = isModuleEnabled('admin_compensation');
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [compensationRates, setCompensationRates] = useState<CompensationRateRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [updatingScheduleId, setUpdatingScheduleId] = useState<string | null>(null);
  const [workplacesPickerEmployee, setWorkplacesPickerEmployee] = useState<EmployeeRecord | null>(
    null
  );
  const [pickerWorkplaceIds, setPickerWorkplaceIds] = useState<string[]>([]);
  const [savingWorkplacesPicker, setSavingWorkplacesPicker] = useState(false);

  // Modal independente de gestão de acesso ao aplicativo (botão ACESSO)
  const [accessModalEmployee, setAccessModalEmployee] = useState<EmployeeRecord | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [lastCreatedCredentials, setLastCreatedCredentials] = useState<{
    fullName: string;
    username: string;
    password: string;
  } | null>(null);
  const [showBannerPassword, setShowBannerPassword] = useState(false);
  const [showEditStoredPassword, setShowEditStoredPassword] = useState(false);
  const [copiedCredentialKey, setCopiedCredentialKey] = useState<string | null>(null);
  const [form, setForm] = useState<EmployeeFormState>(buildEmptyEmployeeForm);

  const loadEmployees = useCallback(async () => {
    if (!profile?.companyId || !profile.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setPageError(null);
    try {
      const scopeConstraint = where('companyId', '==', profile.companyId);

      const canReadWorkplaces = isModuleEnabled('admin_workplaces');
      const canReadSchedules = isModuleEnabled('admin_schedules');
      const canReadCompensation = isModuleEnabled('admin_compensation');

      const [empSnap, wpSnap, schedSnap, ratesSnap] = await Promise.all([
        getDocs(query(collection(db, 'employees'), scopeConstraint)),
        canReadWorkplaces
          ? getDocs(query(collection(db, 'workplaces'), scopeConstraint)).catch((subErr) => {
              console.warn('[LT7 Ponto] Falha ao carregar obras auxiliares:', subErr);
              return null;
            })
          : Promise.resolve(null),
        canReadSchedules
          ? getDocs(query(collection(db, 'schedules'), scopeConstraint)).catch((subErr) => {
              console.warn('[LT7 Ponto] Falha ao carregar horários auxiliares:', subErr);
              return null;
            })
          : Promise.resolve(null),
        canReadCompensation
          ? getDocs(query(collection(db, 'compensationRates'), scopeConstraint)).catch((subErr) => {
              console.warn('[LT7 Ponto] Falha ao carregar taxas auxiliares:', subErr);
              return null;
            })
          : Promise.resolve(null),
      ]);
      const empList = empSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
        .filter((item) => item.companyId === profile.companyId);
      empList.sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'));
      setEmployees(empList);

      const wpList = wpSnap
        ? wpSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceRecord)
            .filter((item) => item.companyId === profile.companyId)
        : [];
      wpList.sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
      setWorkplaces(wpList);

      const schedList = schedSnap
        ? schedSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as ScheduleRecord)
            .filter((item) => item.companyId === profile.companyId)
        : [];
      schedList.sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
      setSchedules(schedList);

      const ratesList = ratesSnap
        ? ratesSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as CompensationRateRecord)
            .filter((item) => item.companyId === profile.companyId)
        : [];
      setCompensationRates(ratesList);
    } catch (err) {
      console.error('[LT7 Ponto] Erro ao carregar funcionários:', err);
      setPageError(
        isFirestorePermissionDeniedError(err)
          ? tx(
              'Não foi possível carregar os funcionários desta empresa por falta de permissão ou módulo desativado.',
              'Could not load company employees due to missing permissions or a disabled module.'
            )
          : mapFirebaseAuthError(err, 'PROVISION', language)
      );
    } finally {
      setLoading(false);
    }
  }, [isModuleEnabled, language, profile?.companyId, profile?.uid, tx]);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  const getAdminUids = useCallback(() => {
    if (!profile || !company) return [];
    const baseAdmins = (company.adminUids ?? []).filter(
      (uid): uid is string =>
        typeof uid === 'string' &&
        uid.length >= 1 &&
        uid.length <= 128 &&
        /^[a-zA-Z0-9_-]+$/.test(uid)
    );
    return profile.role === 'ADMINISTRADOR' && !baseAdmins.includes(profile.uid)
      ? [...baseAdmins, profile.uid].slice(0, 25)
      : baseAdmins.slice(0, 25);
  }, [company, profile]);

  const openCreateModal = () => {
    setEditingEmployee(null);
    setForm(buildEmptyEmployeeForm());
    setFormError(null);
    setShowPassword(false);
    setShowEditStoredPassword(false);
    setModalOpen(true);
  };

  const openEditModal = (emp: EmployeeRecord) => {
    setEditingEmployee(emp);
    const hasPersonalEmail = Boolean(emp.email && !isSyntheticAuthEmail(emp.email));
    setForm({
      fullName: emp.fullName,
      email: hasPersonalEmail ? (emp.email ?? '') : '',
      phone: emp.phone ?? '',
      nif: emp.nif ?? '',
      jobTitle: emp.jobTitle ?? '',
      department: emp.department ?? '',
      employeeGroup: emp.employeeGroup ?? '',
      workplaceIds: getEmployeeAssignedWorkplaceIds(emp),
      scheduleId: emp.scheduleId ?? '',
      normalHourlyRateEur:
        typeof emp.normalHourlyRateEur === 'number' ? emp.normalHourlyRateEur.toFixed(2) : '',
      overtimeHourlyRateEur:
        typeof emp.overtimeHourlyRateEur === 'number' ? emp.overtimeHourlyRateEur.toFixed(2) : '',
      rateEffectiveFrom: emp.rateEffectiveFrom ?? getCurrentLisbonDateKey(),
      createAccess: false,
      username: emp.username ?? '',
      password: '',
      confirmPassword: '',
      accessActive: emp.accessActive ?? true,
      forcePasswordChange: emp.forcePasswordChange ?? true,
      employeeModules: emp.employeeModules ?? null,
    });
    setFormError(null);
    setShowPassword(false);
    setShowEditStoredPassword(false);
    setModalOpen(true);
  };

  const copyCredentialValue = async (value: string, key: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopiedCredentialKey(key);
        setTimeout(() => setCopiedCredentialKey(null), 2000);
      }
    } catch {
      // Silencioso caso clipboard não esteja autorizado no contexto
    }
  };

  const openAccessModal = (emp: EmployeeRecord) => {
    setAccessModalEmployee(emp);
  };

  const toggleFormWorkplace = (wpId: string) => {
    setForm((prev) => {
      const exists = prev.workplaceIds.includes(wpId);
      return {
        ...prev,
        workplaceIds: exists
          ? prev.workplaceIds.filter((id) => id !== wpId)
          : [...prev.workplaceIds, wpId],
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setFormError(null);
    setPageError(null);
    setFeedbackMessage(null);

    const fullName = form.fullName.trim().slice(0, 140);
    if (fullName.length < 2) {
      setFormError(
        tx(
          'Indique o nome completo do funcionário (mínimo 2 caracteres).',
          'Enter the employee full name (minimum 2 characters).'
        )
      );
      return;
    }

    const nifTrim = form.nif.trim();
    if (nifTrim.length > 0 && !/^\d{9}$/.test(nifTrim)) {
      setFormError(
        tx(
          'Se preenchido, o NIF do funcionário deve conter exatamente 9 dígitos.',
          'If provided, the employee tax ID (NIF) must contain exactly 9 digits.'
        )
      );
      return;
    }

    const emailLower = form.email.trim().toLowerCase();
    if (
      emailLower.length > 0 &&
      (emailLower.length < 5 ||
        emailLower.length > 160 ||
        !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(emailLower))
    ) {
      setFormError(
        tx('Se preenchido, indique um e-mail válido.', 'If provided, enter a valid email address.')
      );
      return;
    }

    const shouldProvisionAccessOnCreate = !editingEmployee && form.createAccess;

    if (shouldProvisionAccessOnCreate) {
      const accessCheck = validateEmployeeAccessInput({
        createAccess: true,
        username: form.username,
        password: form.password,
        confirmPassword: form.confirmPassword,
        language,
      });
      if (!accessCheck.ok) {
        setFormError(
          accessCheck.error ?? tx('Dados de acesso inválidos.', 'Invalid access details.')
        );
        return;
      }
    }

    const hasNormalInput = canManageCompensation && form.normalHourlyRateEur.trim().length > 0;
    const hasOvertimeInput = canManageCompensation && form.overtimeHourlyRateEur.trim().length > 0;
    let parsedNormal: number | null = null;
    let parsedOvertime: number | null = null;

    if (canManageCompensation && (hasNormalInput || hasOvertimeInput)) {
      const n = hasNormalInput
        ? Number(form.normalHourlyRateEur.replace(',', '.'))
        : (company.normalHourlyRateEur ?? 8.5);
      const o = hasOvertimeInput
        ? Number(form.overtimeHourlyRateEur.replace(',', '.'))
        : (company.overtimeHourlyRateEur ?? 12.75);
      if (!Number.isFinite(n) || n < 0 || n > 5000 || !Number.isFinite(o) || o < 0 || o > 5000) {
        setFormError(
          tx(
            'Os valores por hora devem situar-se entre 0,00 € e 5 000,00 €.',
            'Hourly rates must be between €0.00 and €5,000.00.'
          )
        );
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.rateEffectiveFrom)) {
        setFormError(
          tx(
            'Indique a data de início de validade do valor por hora (AAAA-MM-DD).',
            'Enter the effective start date for the hourly rate (YYYY-MM-DD).'
          )
        );
        return;
      }
      parsedNormal = Math.round(n * 100) / 100;
      parsedOvertime = Math.round(o * 100) / 100;
    }

    setSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      const adminUids = getAdminUids();
      const phoneTrim = form.phone.trim().slice(0, 30);
      const jobTitleTrim = form.jobTitle.trim().slice(0, 100);
      const departmentTrim = form.department.trim().slice(0, 100);
      const groupTrim = form.employeeGroup.trim().slice(0, 100);
      const normalizedWpIds = Array.from(new Set(form.workplaceIds)).slice(0, 50);
      const primaryWorkplaceId = normalizedWpIds[0] ?? null;

      if (editingEmployee) {
        const nextScheduleId = form.scheduleId ? form.scheduleId : null;
        const canEditEmail = !editingEmployee.email || editingEmployee.uid.startsWith('pendente-');
        const effectiveEmail = canEditEmail ? emailLower : (editingEmployee.email ?? '');

        const ratesChanged =
          parsedNormal !== null &&
          parsedOvertime !== null &&
          (editingEmployee.normalHourlyRateEur !== parsedNormal ||
            editingEmployee.overtimeHourlyRateEur !== parsedOvertime ||
            (editingEmployee.rateEffectiveFrom ?? null) !== form.rateEffectiveFrom);

        await updateDoc(doc(db, 'employees', editingEmployee.id), {
          fullName,
          email: effectiveEmail,
          phone: phoneTrim,
          nif: nifTrim,
          jobTitle: jobTitleTrim,
          department: departmentTrim,
          employeeGroup: groupTrim,
          workplaceId: primaryWorkplaceId,
          workplaceIds: normalizedWpIds,
          scheduleId: nextScheduleId,
          updatedAt: serverTimestamp(),
        });

        if (ratesChanged && parsedNormal !== null && parsedOvertime !== null) {
          await applyCompensationRateUpdate({
            companyId: profile.companyId,
            companyNormalRateEur: company.normalHourlyRateEur,
            companyOvertimeRateEur: company.overtimeHourlyRateEur,
            employees: [editingEmployee],
            existingRates: compensationRates,
            normalHourlyRateEur: parsedNormal,
            overtimeHourlyRateEur: parsedOvertime,
            effectiveFromDate: form.rateEffectiveFrom,
            scope: 'INDIVIDUAL',
            reason: 'Atualização direta na ficha do funcionário',
            adminUids,
            actor: {
              uid: profile.uid,
              role: profile.role,
              fullName: profile.fullName,
              username: profile.username,
            },
          });
        }

        if (
          canEditEmail &&
          effectiveEmail.length > 0 &&
          !isSyntheticAuthEmail(effectiveEmail) &&
          effectiveEmail !== profile.email.trim().toLowerCase()
        ) {
          await syncEmployeeEmailInvitationSafe({
            email: effectiveEmail,
            fullName,
            companyId: profile.companyId,
            jobTitle: jobTitleTrim,
            adminUids,
          });
        }
        setFeedbackMessage(
          tx(
            'Ficha de {{name}} atualizada com sucesso.',
            'Profile for {{name}} updated successfully.',
            {
              name: fullName,
            }
          )
        );

        const wpNames = normalizedWpIds
          .map((id) => workplaces.find((w) => w.id === id)?.name)
          .filter(Boolean);
        const wpLabel = wpNames.length > 0 ? wpNames.join(', ') : 'Sem obra fixa';

        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          actorName: profile.fullName,
          actorUsername: profile.username,
          action: 'FUNCIONARIO_ATUALIZADO',
          targetCollection: 'employees',
          targetId: editingEmployee.id,
          summary: `Ficha de ${fullName} atualizada (obras: ${wpLabel}).`.slice(0, 290),
          adminUids,
        }).catch((auditErr) => {
          console.warn(
            '[LT7 Ponto] Falha ao registar auditoria da edição de funcionário:',
            auditErr
          );
        });
      } else {
        const todayKey = getCurrentLisbonDateKey();
        const isImmediateRate =
          parsedNormal !== null && parsedOvertime !== null && form.rateEffectiveFrom <= todayKey;

        const created = await createEmployeeWithOptionalAccess({
          companyId: profile.companyId,
          companyName: company.name,
          adminUids,
          companyNormalRateEur: company.normalHourlyRateEur,
          companyOvertimeRateEur: company.overtimeHourlyRateEur,
          existingRates: compensationRates,
          employeeData: {
            fullName,
            email: emailLower,
            phone: phoneTrim,
            nif: nifTrim,
            jobTitle: jobTitleTrim,
            department: departmentTrim,
            employeeGroup: groupTrim,
            scheduleId: form.scheduleId ? form.scheduleId : null,
            workplaceId: primaryWorkplaceId,
            workplaceIds: normalizedWpIds,
            normalHourlyRateEur: isImmediateRate ? parsedNormal : null,
            overtimeHourlyRateEur: isImmediateRate ? parsedOvertime : null,
            rateEffectiveFrom: isImmediateRate ? form.rateEffectiveFrom : null,
            applyImmediateRate: isImmediateRate,
            parsedNormalRate: parsedNormal,
            parsedOvertimeRate: parsedOvertime,
            rawRateEffectiveFrom: form.rateEffectiveFrom,
          },
          accessConfig: form.createAccess
            ? {
                enabled: true,
                username: form.username,
                password: form.password,
                confirmPassword: form.confirmPassword,
                accessActive: form.accessActive,
                forcePasswordChange: form.forcePasswordChange,
                employeeModules: form.employeeModules,
              }
            : undefined,
          actor: {
            uid: profile.uid,
            role: profile.role,
            fullName: profile.fullName,
            username: profile.username,
          },
          language,
        });

        if (created.username && created.temporaryPassword) {
          setLastCreatedCredentials({
            fullName,
            username: created.username,
            password: created.temporaryPassword,
          });
          setShowBannerPassword(false);
        } else {
          setLastCreatedCredentials(null);
        }

        setFeedbackMessage(
          created.username
            ? tx(
                'Funcionário {{name}} registado com acesso "@{{username}}" ({{status}}).',
                'Employee {{name}} registered with access "@{{username}}" ({{status}}).',
                {
                  name: fullName,
                  username: created.username,
                  status: form.accessActive ? tx('ativo', 'active') : tx('desativado', 'disabled'),
                }
              )
            : tx(
                'Funcionário {{name}} registado com sucesso (sem acesso ao aplicativo).',
                'Employee {{name}} registered successfully (without app access).',
                { name: fullName }
              )
        );
      }

      setModalOpen(false);
      setEditingEmployee(null);
      setForm(buildEmptyEmployeeForm());
      await loadEmployees();
    } catch (err) {
      setFormError(mapFirebaseAuthError(err, 'PROVISION', language));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmployeeAccessUpdated = (updated: EmployeeRecord, feedback: string) => {
    setEmployees((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setAccessModalEmployee((prev) => (prev && prev.id === updated.id ? updated : prev));
    setFeedbackMessage(feedback);
  };

  const toggleStatus = async (emp: EmployeeRecord) => {
    if (!profile?.companyId) return;
    setPageError(null);
    const nextStatus = emp.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    const nextActive = nextStatus === 'ATIVO';
    const nowIso = new Date().toISOString();
    const hasLinkedUid = Boolean(emp.uid && !emp.uid.startsWith('pendente-'));

    try {
      await assertActiveDeviceSession(profile.uid);
      const batch = writeBatch(db);
      batch.update(doc(db, 'employees', emp.id), {
        status: nextStatus,
        ...(hasLinkedUid
          ? {
              accessActive: nextActive,
              accessSuspendedAtIso: nextActive ? null : nowIso,
            }
          : {}),
        updatedAt: serverTimestamp(),
      });

      if (hasLinkedUid) {
        const userRef = doc(db, 'users', emp.uid);
        const userSnap = await getDoc(userRef).catch((readErr) => {
          if (isFirestorePermissionDeniedError(readErr)) return null;
          throw readErr;
        });
        if (userSnap?.exists()) {
          batch.update(userRef, {
            active: nextActive,
            revokedAtIso: nextActive ? null : nowIso,
            updatedAt: serverTimestamp(),
          });
        }

        if (emp.username) {
          const normalizedUsername = normalizeEmployeeUsername(emp.username);
          if (isValidEmployeeUsernameFormat(normalizedUsername)) {
            const usernameRef = doc(db, 'appUsernames', normalizedUsername);
            const usernameSnap = await getDoc(usernameRef).catch((readErr) => {
              if (isFirestorePermissionDeniedError(readErr)) return null;
              throw readErr;
            });
            if (usernameSnap?.exists()) {
              batch.update(usernameRef, {
                active: nextActive,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      }

      await batch.commit();

      if (hasLinkedUid) {
        try {
          await apiRequest('/api/auth/revoke-user', {
            method: 'POST',
            body: JSON.stringify({
              targetUid: emp.uid,
              companyId: profile.companyId,
              disabled: !nextActive,
            }),
          });
        } catch (revokeErr) {
          if (!isApiBackendUnavailableError(revokeErr)) {
            console.warn('[LT7 Ponto] Falha ao revogar sessão do colaborador:', revokeErr);
          }
        }
      }

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: nextActive ? 'FUNCIONARIO_ACESSO_ATIVADO' : 'FUNCIONARIO_ACESSO_DESATIVADO',
        targetCollection: 'employees',
        targetId: emp.id,
        summary: `Colaborador ${emp.fullName}${emp.username ? ` (@${emp.username})` : ''} marcado como ${nextStatus}.`,
        adminUids: getAdminUids(),
      }).catch(() => undefined);

      await loadEmployees();
    } catch (err) {
      console.error('[LT7 Ponto] Erro ao alterar estado do funcionário:', err);
      setPageError(mapFirebaseAuthError(err, 'PROVISION', language));
    }
  };

  const openWorkplacesPicker = (emp: EmployeeRecord) => {
    setWorkplacesPickerEmployee(emp);
    setPickerWorkplaceIds(getEmployeeAssignedWorkplaceIds(emp));
  };

  const handleSaveWorkplacesPicker = async () => {
    if (!profile?.companyId || !company || !workplacesPickerEmployee) return;
    setSavingWorkplacesPicker(true);
    setPageError(null);
    try {
      await assertActiveDeviceSession(profile.uid);
      const normalizedIds = Array.from(new Set(pickerWorkplaceIds)).slice(0, 50);
      const primaryId = normalizedIds[0] ?? null;

      await updateDoc(doc(db, 'employees', workplacesPickerEmployee.id), {
        workplaceId: primaryId,
        workplaceIds: normalizedIds,
        updatedAt: serverTimestamp(),
      });

      const names = normalizedIds
        .map((id) => workplaces.find((w) => w.id === id)?.name)
        .filter(Boolean);
      const wpLabel = names.length > 0 ? names.join(', ') : 'Sem obra fixa (qualquer obra ativa)';

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'FUNCIONARIO_LOCAL_ATUALIZADO',
        targetCollection: 'employees',
        targetId: workplacesPickerEmployee.id,
        summary: `Obras atribuídas a ${workplacesPickerEmployee.fullName}: ${wpLabel}.`.slice(
          0,
          290
        ),
        adminUids: getAdminUids(),
      }).catch((auditErr) => {
        console.warn('[LT7 Ponto] Falha ao registar auditoria das obras do funcionário:', auditErr);
      });

      setEmployees((prev) =>
        prev.map((item) =>
          item.id === workplacesPickerEmployee.id
            ? { ...item, workplaceId: primaryId, workplaceIds: normalizedIds }
            : item
        )
      );
      setWorkplacesPickerEmployee(null);
    } catch (err) {
      console.error('[LT7 Ponto] Erro ao guardar obras do funcionário:', err);
      setPageError(mapFirebaseAuthError(err, 'PROVISION', language));
    } finally {
      setSavingWorkplacesPicker(false);
    }
  };

  const handleScheduleChange = async (emp: EmployeeRecord, nextScheduleId: string) => {
    if (!profile?.companyId || !company) return;
    const normalized = nextScheduleId ? nextScheduleId : null;
    if ((emp.scheduleId ?? null) === normalized) return;

    setUpdatingScheduleId(emp.id);
    setPageError(null);
    try {
      await assertActiveDeviceSession(profile.uid);
      await updateDoc(doc(db, 'employees', emp.id), {
        scheduleId: normalized,
        updatedAt: serverTimestamp(),
      });

      const schedName = schedules.find((s) => s.id === normalized)?.name ?? 'Sem horário atribuído';
      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'FUNCIONARIO_HORARIO_ATUALIZADO',
        targetCollection: 'employees',
        targetId: emp.id,
        summary: `Horário de ${emp.fullName} definido para "${schedName}".`.slice(0, 290),
        adminUids: getAdminUids(),
      }).catch((auditErr) => {
        console.warn(
          '[LT7 Ponto] Falha ao registar auditoria do horário do funcionário:',
          auditErr
        );
      });

      setEmployees((prev) =>
        prev.map((item) => (item.id === emp.id ? { ...item, scheduleId: normalized } : item))
      );
    } catch (err) {
      console.error('[LT7 Ponto] Erro ao atualizar horário do funcionário:', err);
      setPageError(mapFirebaseAuthError(err, 'PROVISION', language));
    } finally {
      setUpdatingScheduleId(null);
    }
  };

  const filtered = employees.filter((emp) => {
    const term = search.toLowerCase();
    return (
      emp.fullName.toLowerCase().includes(term) ||
      (emp.username ?? '').toLowerCase().includes(term) ||
      (!isSyntheticAuthEmail(emp.email) && (emp.email ?? '').toLowerCase().includes(term)) ||
      (emp.department ?? '').toLowerCase().includes(term) ||
      (emp.employeeGroup ?? '').toLowerCase().includes(term) ||
      (emp.jobTitle ?? '').toLowerCase().includes(term)
    );
  });

  const emailLocked = Boolean(
    editingEmployee && editingEmployee.email && !editingEmployee.uid.startsWith('pendente-')
  );
  const editingAccessStatus = editingEmployee ? getEmployeeAccessStatus(editingEmployee) : null;
  const normalizedUsernamePreview = normalizeEmployeeUsername(form.username);
  const usernameFormatOk =
    normalizedUsernamePreview.length === 0 ||
    isValidEmployeeUsernameFormat(normalizedUsernamePreview);

  const defaultCompanyNormal =
    typeof company?.normalHourlyRateEur === 'number' ? company.normalHourlyRateEur : 8.5;
  const defaultCompanyOvertime =
    typeof company?.overtimeHourlyRateEur === 'number' ? company.overtimeHourlyRateEur : 12.75;

  return (
    <div>
      <PageHeader
        title={tx('Funcionários', 'Employees')}
        subtitle={tx(
          'Gestão de colaboradores, acesso ao aplicativo por nome de utilizador, associação a múltiplas obras e remuneração individual.',
          'Employee management, username-based app access, multi-site assignment, and individual compensation.'
        )}
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Novo funcionário', 'New employee')}</span>
          </button>
        }
      />

      {pageError && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          <span>{pageError}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadEmployees()}
              className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
            >
              {tx('Tentar novamente', 'Try again')}
            </button>
            <button
              type="button"
              onClick={() => setPageError(null)}
              className="rounded p-1 text-rose-700 hover:bg-rose-100"
              aria-label={tx('Fechar erro', 'Dismiss error')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {feedbackMessage && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{feedbackMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
            aria-label={tx('Fechar aviso', 'Dismiss notice')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {lastCreatedCredentials && (
        <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-indigo-600" />
              <span className="font-bold text-indigo-950">
                {tx('Credenciais criadas para {{name}}', 'Credentials created for {{name}}', {
                  name: lastCreatedCredentials.fullName,
                })}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowBannerPassword((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                {showBannerPassword ? (
                  <>
                    <EyeOff className="h-3 w-3" />
                    <span>{tx('Ocultar senha', 'Hide password')}</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" />
                    <span>{tx('Ver senha', 'Show password')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyCredentialValue(
                    `${tx('Utilizador', 'Username')}: @${lastCreatedCredentials.username}\n${tx('Palavra-passe', 'Password')}: ${lastCreatedCredentials.password}`,
                    'banner-bundle'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                {copiedCredentialKey === 'banner-bundle' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span>{tx('Copiado', 'Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>{tx('Copiar tudo', 'Copy all')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setLastCreatedCredentials(null)}
                className="rounded p-1 text-indigo-700 hover:bg-indigo-100"
                aria-label={tx('Fechar credenciais', 'Close credentials')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
            <span className="rounded-lg bg-white px-2.5 py-1 text-slate-700">
              {tx('Utilizador:', 'Username:')}{' '}
              <strong className="font-mono text-slate-900">
                @{lastCreatedCredentials.username}
              </strong>
            </span>
            <span className="rounded-lg bg-white px-2.5 py-1 text-slate-700">
              {tx('Palavra-passe:', 'Password:')}{' '}
              <strong className="font-mono text-slate-900">
                {showBannerPassword ? lastCreatedCredentials.password : '••••••••••••'}
              </strong>
            </span>
          </div>
        </div>
      )}

      <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 sm:max-w-sm">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tx(
            'Pesquisar por nome, @utilizador, grupo...',
            'Search by name, @username, team...'
          )}
          className="w-full text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar funcionários...', 'Loading employees...')}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Users className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem funcionários registados', 'No employees registered')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'Adicione o primeiro colaborador indicando apenas o nome (os restantes dados e acesso ao aplicativo são opcionais).',
                'Add your first employee with just their name (other details and app access are optional).'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Nome / Grupo', 'Name / Team')}</th>
                  <th className="px-5 py-3">{tx('Acesso App', 'App Access')}</th>
                  <th className="px-5 py-3">{tx('Horário / Jornada', 'Schedule / Shift')}</th>
                  <th className="px-5 py-3">
                    {tx('Obras atribuídas (GPS)', 'Assigned sites (GPS)')}
                  </th>
                  <th className="px-5 py-3">{tx('Valor hora', 'Hourly rate')}</th>
                  <th className="px-5 py-3">{tx('Estado', 'Status')}</th>
                  <th className="px-5 py-3 text-right">{tx('Ações', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((emp) => {
                  const assignedIds = getEmployeeAssignedWorkplaceIds(emp);
                  const assignedNames = assignedIds
                    .map((id) => workplaces.find((w) => w.id === id)?.name)
                    .filter((name): name is string => Boolean(name));
                  const hasIndividualRate =
                    typeof emp.normalHourlyRateEur === 'number' ||
                    typeof emp.overtimeHourlyRateEur === 'number';
                  const normalRate =
                    typeof emp.normalHourlyRateEur === 'number'
                      ? emp.normalHourlyRateEur
                      : defaultCompanyNormal;
                  const overtimeRate =
                    typeof emp.overtimeHourlyRateEur === 'number'
                      ? emp.overtimeHourlyRateEur
                      : defaultCompanyOvertime;

                  const accessStatus = getEmployeeAccessStatus(emp);
                  const visiblePersonalEmail =
                    emp.email && !isSyntheticAuthEmail(emp.email) ? emp.email : null;

                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{emp.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {emp.jobTitle || tx('Sem cargo', 'No role')}
                          {emp.department ? ` · ${emp.department}` : ''}
                          {emp.employeeGroup
                            ? ` · ${tx('Grupo', 'Team')}: ${emp.employeeGroup}`
                            : ''}
                        </p>
                        {visiblePersonalEmail && (
                          <p className="text-[11px] text-slate-400">{visiblePersonalEmail}</p>
                        )}
                      </td>

                      <td className="px-5 py-3.5 text-xs">
                        {accessStatus !== 'SEM_ACESSO' ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-semibold text-slate-900">
                                {emp.username
                                  ? `@${emp.username}`
                                  : tx('Conta vinculada', 'Linked account')}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  accessStatus === 'ATIVO'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {accessStatus === 'ATIVO'
                                  ? tx('ATIVO', 'ACTIVE')
                                  : tx('SUSPENSO', 'SUSPENDED')}
                              </span>
                              {emp.forcePasswordChange && (
                                <span className="inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  {tx('Troca passe', 'Pwd change')}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600">
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700">
                                {(() => {
                                  const { enabled, total } = countEnabledEmployeeModules(
                                    modulePermissions,
                                    emp.employeeModules,
                                    company?.enabledModules ?? null
                                  );
                                  return emp.employeeModules
                                    ? tx(
                                        `Personalizado (${enabled}/${total})`,
                                        `Custom (${enabled}/${total})`
                                      )
                                    : tx(
                                        `Mobile (${enabled}/${total})`,
                                        `Mobile (${enabled}/${total})`
                                      );
                                })()}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                                {tx('Só telemóvel', 'Mobile only')}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {emp.lastLoginAtIso
                                ? `${tx('Último login:', 'Last login:')} ${formatDateTimePT(emp.lastLoginAtIso, language)}`
                                : tx('Nunca iniciou sessão', 'Never signed in')}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                              {tx('SEM ACESSO', 'NO ACCESS')}
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-3.5">
                        <select
                          aria-label={tx('Horário de {{name}}', 'Schedule for {{name}}', {
                            name: emp.fullName,
                          })}
                          disabled={updatingScheduleId === emp.id}
                          value={emp.scheduleId ?? ''}
                          onChange={(e) => void handleScheduleChange(emp, e.target.value)}
                          className="min-h-[38px] max-w-[200px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 disabled:opacity-60"
                        >
                          <option value="">
                            {tx('Sem horário associado', 'No schedule assigned')}
                          </option>
                          {schedules.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.startTime}–{s.endTime})
                              {!s.active ? ` · ${tx('Inativo', 'Inactive')}` : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {assignedNames.length === 0 ? (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              {tx('Sem obra fixa', 'No fixed site')}
                            </span>
                          ) : (
                            assignedNames.map((wpName, idx) => (
                              <span
                                key={`${emp.id}-wp-${idx}`}
                                className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700"
                              >
                                {wpName}
                              </span>
                            ))
                          )}
                          <button
                            type="button"
                            onClick={() => openWorkplacesPicker(emp)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <HardHat className="h-3 w-3 text-indigo-600" />
                            <span>{tx('Gerir', 'Manage')}</span>
                          </button>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs tabular-nums">
                        <p className="font-semibold text-slate-900">
                          {formatCurrencyEUR(normalRate, language)}/h
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {tx('Extra:', 'Overtime:')} {formatCurrencyEUR(overtimeRate, language)}/h{' '}
                          {!hasIndividualRate && tx('(padrão)', '(default)')}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        <span
                          className={emp.status === 'ATIVO' ? 'text-emerald-700' : 'text-slate-400'}
                        >
                          {emp.status === 'ATIVO'
                            ? tx('Ativo', 'Active')
                            : tx('Inativo', 'Inactive')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(emp)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>{tx('Editar', 'Edit')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openAccessModal(emp)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                              accessStatus === 'SEM_ACESSO'
                                ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100'
                                : accessStatus === 'SUSPENSO'
                                  ? 'border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100'
                                  : 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>{tx('Acesso', 'Access')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleStatus(emp)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {emp.status === 'ATIVO'
                              ? tx('Inativar', 'Deactivate')
                              : tx('Reativar', 'Reactivate')}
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

      {/* Modal rápido de seleção múltipla de obras */}
      {workplacesPickerEmployee && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {tx('Obras de {{name}}', 'Sites for {{name}}', {
                    name: workplacesPickerEmployee.fullName,
                  })}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Associe uma ou várias obras em simultâneo. Sem seleção = qualquer obra ativa.',
                    'Assign one or more sites simultaneously. None selected = any active site.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWorkplacesPickerEmployee(null)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
              {workplaces.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {tx(
                    'Ainda não existem obras registadas nesta empresa.',
                    'No sites registered in this company yet.'
                  )}
                </p>
              ) : (
                workplaces.map((wp) => {
                  const checked = pickerWorkplaceIds.includes(wp.id);
                  return (
                    <label
                      key={wp.id}
                      className={`flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs transition ${
                        checked
                          ? 'border-indigo-300 bg-indigo-50/70 text-indigo-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setPickerWorkplaceIds((prev) =>
                              prev.includes(wp.id)
                                ? prev.filter((id) => id !== wp.id)
                                : [...prev, wp.id]
                            )
                          }
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        <span>
                          {wp.name}
                          {wp.city ? ` (${wp.city})` : ''}
                        </span>
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {wp.active
                          ? tx('Raio {{radius}} m', 'Radius {{radius}} m', {
                              radius: wp.radiusMeters,
                            })
                          : tx('Inativa', 'Inactive')}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setPickerWorkplaceIds([])}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                {tx('Deixar sem obra fixa', 'Leave without fixed site')}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setWorkplacesPickerEmployee(null)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={savingWorkplacesPicker}
                  onClick={() => void handleSaveWorkplacesPicker()}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingWorkplacesPicker
                    ? tx('A guardar...', 'Saving...')
                    : tx('Guardar obras', 'Save sites')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal independente de Gestão de Acesso ao Aplicativo */}
      {profile && (
        <EmployeeAccessModal
          employee={accessModalEmployee}
          companyId={profile.companyId ?? ''}
          adminUids={getAdminUids()}
          actor={{
            uid: profile.uid,
            role: profile.role,
            fullName: profile.fullName,
            username: profile.username,
          }}
          onClose={() => setAccessModalEmployee(null)}
          onEmployeeUpdated={handleEmployeeAccessUpdated}
        />
      )}

      {/* Modal criar / editar funcionário */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingEmployee
                    ? tx('Editar funcionário', 'Edit employee')
                    : tx('Registar funcionário', 'Register employee')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Apenas o nome é obrigatório; o acesso ao aplicativo e restantes campos são opcionais.',
                    'Only the name is required; app access and remaining fields are optional.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Nome completo', 'Full name')} <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  minLength={2}
                  maxLength={140}
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder={tx('João Ferreira', 'John Smith')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('E-mail de contacto', 'Contact email')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  disabled={emailLocked}
                  type="email"
                  maxLength={160}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="joao.ferreira@empresa.pt"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Telemóvel', 'Mobile')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  maxLength={30}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="910000000"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('NIF (9 dígitos)', 'Tax ID / NIF (9 digits)')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  maxLength={9}
                  value={form.nif}
                  onChange={(e) => setForm({ ...form, nif: e.target.value })}
                  placeholder="200123456"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Função / Cargo', 'Role / Job title')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  maxLength={100}
                  value={form.jobTitle}
                  onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                  placeholder={tx('Técnico de Obra', 'Site Technician')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Departamento', 'Department')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  maxLength={100}
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder={tx('Obras / Operações', 'Sites / Operations')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Grupo / Equipa', 'Group / Team')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  maxLength={100}
                  value={form.employeeGroup}
                  onChange={(e) => setForm({ ...form, employeeGroup: e.target.value })}
                  placeholder={tx(
                    'Ex.: Equipa Estruturas, Eletricistas...',
                    'E.g. Structural Team, Electricians...'
                  )}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              {/* Secção ACESSO AO APLICATIVO */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-indigo-600" />
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      {tx('ACESSO AO APLICATIVO', 'APP ACCESS')}
                    </p>
                  </div>
                  {editingEmployee && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalOpen(false);
                        openAccessModal(editingEmployee);
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline"
                    >
                      {tx('Gerir no botão Acesso', 'Manage via Access button')}
                    </button>
                  )}
                </div>

                {editingEmployee && editingAccessStatus ? (
                  <div className="mt-2.5 space-y-2 text-xs text-slate-700">
                    <p>
                      {tx('Estado atual:', 'Current status:')}{' '}
                      <strong
                        className={
                          editingAccessStatus === 'ATIVO'
                            ? 'text-emerald-700'
                            : editingAccessStatus === 'SUSPENSO'
                              ? 'text-rose-700'
                              : 'text-slate-600'
                        }
                      >
                        {editingAccessStatus === 'SEM_ACESSO'
                          ? tx('SEM ACESSO', 'NO ACCESS')
                          : editingAccessStatus === 'ATIVO'
                            ? tx('ATIVO', 'ACTIVE')
                            : tx('SUSPENSO', 'SUSPENDED')}
                      </strong>
                      {editingEmployee.username ? (
                        <>
                          {' '}
                          · {tx('Utilizador:', 'Username:')}{' '}
                          <strong className="font-mono text-slate-900">
                            @{editingEmployee.username}
                          </strong>
                        </>
                      ) : null}
                    </p>

                    {editingAccessStatus !== 'SEM_ACESSO' && (
                      <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                        {editingEmployee.temporaryPassword ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-semibold uppercase text-slate-500">
                                {tx(
                                  'Palavra-passe criada / temporária',
                                  'Created / temporary password'
                                )}
                              </span>
                              <p className="font-mono text-xs font-bold text-slate-900">
                                {showEditStoredPassword
                                  ? editingEmployee.temporaryPassword
                                  : '••••••••••••'}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setShowEditStoredPassword((prev) => !prev)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                {showEditStoredPassword ? (
                                  <>
                                    <EyeOff className="h-3 w-3" />
                                    <span>{tx('Ocultar', 'Hide')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3 w-3" />
                                    <span>{tx('Ver', 'View')}</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void copyCredentialValue(
                                    editingEmployee.temporaryPassword ?? '',
                                    'edit-pwd'
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                {copiedCredentialKey === 'edit-pwd' ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-600" />
                                    <span>{tx('Copiada', 'Copied')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>{tx('Copiar', 'Copy')}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500">
                              {tx(
                                'Palavra-passe privada definida pelo colaborador (ou anterior à atualização).',
                                'Private password set by the employee (or prior to update).'
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setModalOpen(false);
                                openAccessModal(editingEmployee);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <KeyRound className="h-3 w-3" />
                              <span>
                                {tx(
                                  'Criar nova senha / utilizador',
                                  'Create new password / username'
                                )}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500">
                      {editingAccessStatus === 'SEM_ACESSO'
                        ? tx(
                            'Para criar credenciais de acesso para este funcionário, utilize o botão Acesso na listagem.',
                            'To create access credentials for this employee, use the Access button in the list.'
                          )
                        : editingEmployee.lastLoginAtIso
                          ? `${tx('Último login:', 'Last login:')} ${formatDateTimePT(editingEmployee.lastLoginAtIso, language)}`
                          : tx(
                              'O funcionário ainda não iniciou sessão no aplicativo.',
                              'The employee has not signed in to the app yet.'
                            )}
                    </p>
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-3">
                    <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={form.createAccess}
                        onChange={(e) => setForm({ ...form, createAccess: e.target.checked })}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                      />
                      <span>
                        {tx(
                          'Criar acesso ao aplicativo agora (opcional)',
                          'Create app access now (optional)'
                        )}
                      </span>
                    </label>

                    {!form.createAccess && (
                      <p className="text-[11px] text-slate-500">
                        {tx(
                          'Se não marcar esta opção, o funcionário fica registado na empresa e poderá receber credenciais posteriormente através do botão Acesso na listagem.',
                          'If unchecked, the employee is saved in the company and can receive credentials later via the Access button in the list.'
                        )}
                      </p>
                    )}

                    {form.createAccess && (
                      <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-slate-700">
                              {tx('Nome de utilizador', 'Username')}{' '}
                              <span className="text-rose-600">*</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                const generated = generateSecureTemporaryPassword(12);
                                setForm((prev) => ({
                                  ...prev,
                                  password: generated,
                                  confirmPassword: generated,
                                }));
                                setShowPassword(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50"
                            >
                              <Wand2 className="h-3 w-3" />
                              <span>
                                {tx('Gerar palavra-passe segura', 'Generate secure password')}
                              </span>
                            </button>
                          </div>
                          <input
                            required
                            value={form.username}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                username: e.target.value.toLowerCase(),
                              })
                            }
                            placeholder={tx('ex.: joao.silva', 'e.g. john.smith')}
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-indigo-500 ${
                              usernameFormatOk ? 'border-slate-200' : 'border-rose-300'
                            }`}
                          />
                          <p
                            className={`mt-1 text-[10px] ${
                              usernameFormatOk ? 'text-slate-500' : 'text-rose-600'
                            }`}
                          >
                            {tx(
                              '3 a 40 carateres: letras minúsculas, números, ".", "_" ou "-" (único na plataforma).',
                              '3 to 40 characters: lowercase letters, numbers, ".", "_" or "-" (unique on the platform).'
                            )}
                          </p>
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            {tx('Palavra-passe inicial', 'Initial password')}{' '}
                            <span className="text-rose-600">*</span>
                          </label>
                          <div className="relative mt-1">
                            <input
                              required
                              minLength={6}
                              type={showPassword ? 'text' : 'password'}
                              value={form.password}
                              onChange={(e) => setForm({ ...form, password: e.target.value })}
                              placeholder={tx('Mínimo 6 carateres', 'Minimum 6 characters')}
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 pr-8 text-xs outline-none focus:border-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={
                                showPassword
                                  ? tx('Ocultar palavra-passe', 'Hide password')
                                  : tx('Mostrar palavra-passe', 'Show password')
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                              {showPassword ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            {tx('Confirmar palavra-passe', 'Confirm password')}{' '}
                            <span className="text-rose-600">*</span>
                          </label>
                          <input
                            required
                            minLength={6}
                            type={showPassword ? 'text' : 'password'}
                            value={form.confirmPassword}
                            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                            placeholder={tx('Repita a palavra-passe', 'Repeat password')}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            {tx('Estado do acesso', 'Access status')}
                          </label>
                          <select
                            value={form.accessActive ? 'ATIVO' : 'SUSPENSO'}
                            onChange={(e) =>
                              setForm({ ...form, accessActive: e.target.value === 'ATIVO' })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500"
                          >
                            <option value="ATIVO">{tx('Ativo', 'Active')}</option>
                            <option value="SUSPENSO">{tx('Suspenso', 'Suspended')}</option>
                          </select>
                        </div>

                        <div className="flex items-end pb-1">
                          <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={form.forcePasswordChange}
                              onChange={(e) =>
                                setForm({ ...form, forcePasswordChange: e.target.checked })
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                            />
                            <span>
                              {tx(
                                'Exigir alteração de palavra-passe no primeiro acesso',
                                'Require password change on first login'
                              )}
                            </span>
                          </label>
                        </div>

                        <div className="sm:col-span-2">
                          <EmployeeAccessBlocksSelector
                            value={form.employeeModules}
                            onChange={(nextModules) =>
                              setForm((prev) => ({ ...prev, employeeModules: nextModules }))
                            }
                            globalPermissions={modulePermissions}
                            companyPermissions={company?.enabledModules ?? null}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    {tx(
                      'Obras atribuídas (múltipla escolha)',
                      'Assigned sites (multiple selection)'
                    )}{' '}
                    <span className="font-normal text-slate-400">
                      {tx('(opcional)', '(optional)')}
                    </span>
                  </label>
                  {form.workplaceIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, workplaceIds: [] })}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline"
                    >
                      {tx('Limpar seleção', 'Clear selection')}
                    </button>
                  )}
                </div>
                <div className="mt-1.5 max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-2.5">
                  {workplaces.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {tx(
                        'Sem obras registadas (regime sem obra fixa).',
                        'No sites registered (unassigned mode).'
                      )}
                    </p>
                  ) : (
                    workplaces.map((w) => {
                      const checked = form.workplaceIds.includes(w.id);
                      return (
                        <label
                          key={w.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs text-slate-700 shadow-2xs"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleFormWorkplace(w.id)}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          <span className="font-medium">
                            {w.name}
                            {w.city ? ` (${w.city})` : ''}
                            {!w.active ? ` · ${tx('Inativa', 'Inactive')}` : ''}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {tx(
                    'Sem obras selecionadas = regime "Sem obra fixa" (autorizado em qualquer obra ativa).',
                    'No sites selected = "No fixed site" mode (authorized at any active site).'
                  )}
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Horário / Jornada de trabalho', 'Work schedule / Shift')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <select
                  value={form.scheduleId}
                  onChange={(e) => setForm({ ...form, scheduleId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  <option value="">{tx('Sem horário associado', 'No schedule assigned')}</option>
                  {schedules.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.startTime} — {s.endTime})
                      {!s.active ? ` · ${tx('Inativo', 'Inactive')}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {canManageCompensation && (
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 sm:col-span-2">
                  <p className="text-xs font-bold text-slate-800">
                    {tx(
                      'Remuneração horária individual (€ / hora)',
                      'Individual hourly rate (€ / hour)'
                    )}{' '}
                    <span className="font-normal text-slate-500">
                      {tx('(opcional)', '(optional)')}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {tx(
                      'Se vazio, aplica-se o valor padrão da empresa ({{rate}}/h normal). Alterações preservam sempre os períodos anteriores.',
                      'If empty, the company default rate ({{rate}}/h normal) applies. Updates always preserve prior periods.',
                      { rate: formatCurrencyEUR(defaultCompanyNormal, language) }
                    )}
                  </p>
                  <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">
                        {tx('Hora normal (€/h)', 'Normal hour (€/h)')}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={5000}
                        value={form.normalHourlyRateEur}
                        onChange={(e) => setForm({ ...form, normalHourlyRateEur: e.target.value })}
                        placeholder={defaultCompanyNormal.toFixed(2)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">
                        {tx('Hora extra (€/h)', 'Overtime hour (€/h)')}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={5000}
                        value={form.overtimeHourlyRateEur}
                        onChange={(e) =>
                          setForm({ ...form, overtimeHourlyRateEur: e.target.value })
                        }
                        placeholder={defaultCompanyOvertime.toFixed(2)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">
                        {tx('Válido desde', 'Effective from')}
                      </label>
                      <input
                        type="date"
                        value={form.rateEffectiveFrom}
                        onChange={(e) => setForm({ ...form, rateEffectiveFrom: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting
                    ? tx('A guardar...', 'Saving...')
                    : editingEmployee
                      ? tx('Atualizar funcionário', 'Update employee')
                      : tx('Guardar funcionário', 'Save employee')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
