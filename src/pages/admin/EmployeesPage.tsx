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
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getCurrentLisbonDateKey } from '../../../shared/workdayEngine';
import { EmployeeAccessModal } from '../../components/admin/EmployeeAccessModal';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest, isApiBackendUnavailableError } from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import { applyCompensationRateUpdate } from '../../services/compensation';
import {
  createEmployeeWithOptionalAccess,
  generateSecureTemporaryPassword,
  getEmployeeAccessStatus,
  isSyntheticAuthEmail,
  isValidEmployeeUsernameFormat,
  normalizeEmployeeUsername,
  validateEmployeeAccessInput,
} from '../../services/employeeAccess';
import {
  CompensationRateRecord,
  EmployeeRecord,
  OperationType,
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
  };
}

export function EmployeesPage() {
  const { profile, company } = useAuth();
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
    try {
      const scopeConstraint =
        profile.role === 'SUPERADMIN'
          ? where('companyId', '==', profile.companyId)
          : where('adminUids', 'array-contains', profile.uid);

      const [empSnap, wpSnap, schedSnap, ratesSnap] = await Promise.all([
        getDocs(query(collection(db, 'employees'), scopeConstraint)),
        getDocs(query(collection(db, 'workplaces'), scopeConstraint)),
        getDocs(query(collection(db, 'schedules'), scopeConstraint)),
        getDocs(query(collection(db, 'compensationRates'), scopeConstraint)),
      ]);
      const empList = empSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
        .filter((item) => item.companyId === profile.companyId);
      empList.sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'));
      setEmployees(empList);

      const wpList = wpSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceRecord)
        .filter((item) => item.companyId === profile.companyId);
      wpList.sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
      setWorkplaces(wpList);

      const schedList = schedSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as ScheduleRecord)
        .filter((item) => item.companyId === profile.companyId);
      schedList.sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
      setSchedules(schedList);

      const ratesList = ratesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as CompensationRateRecord)
        .filter((item) => item.companyId === profile.companyId);
      setCompensationRates(ratesList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'employees');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  const getAdminUids = useCallback(() => {
    if (!profile || !company) return [];
    return profile.role === 'ADMINISTRADOR' && !company.adminUids.includes(profile.uid)
      ? [...company.adminUids, profile.uid].slice(0, 25)
      : company.adminUids.slice(0, 25);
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
    setFeedbackMessage(null);

    const fullName = form.fullName.trim();
    if (fullName.length < 2) {
      setFormError('Indique o nome completo do funcionário (mínimo 2 caracteres).');
      return;
    }

    const nifTrim = form.nif.trim();
    if (nifTrim.length > 0 && !/^\d{9}$/.test(nifTrim)) {
      setFormError('Se preenchido, o NIF do funcionário deve conter exatamente 9 dígitos.');
      return;
    }

    const emailLower = form.email.trim().toLowerCase();
    if (
      emailLower.length > 0 &&
      (emailLower.length < 5 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower))
    ) {
      setFormError('Se preenchido, indique um e-mail válido.');
      return;
    }

    const shouldProvisionAccessOnCreate = !editingEmployee && form.createAccess;

    if (shouldProvisionAccessOnCreate) {
      const accessCheck = validateEmployeeAccessInput({
        createAccess: true,
        username: form.username,
        password: form.password,
        confirmPassword: form.confirmPassword,
      });
      if (!accessCheck.ok) {
        setFormError(accessCheck.error ?? 'Dados de acesso inválidos.');
        return;
      }
    }

    const hasNormalInput = form.normalHourlyRateEur.trim().length > 0;
    const hasOvertimeInput = form.overtimeHourlyRateEur.trim().length > 0;
    let parsedNormal: number | null = null;
    let parsedOvertime: number | null = null;

    if (hasNormalInput || hasOvertimeInput) {
      const n = hasNormalInput
        ? Number(form.normalHourlyRateEur.replace(',', '.'))
        : (company.normalHourlyRateEur ?? 8.5);
      const o = hasOvertimeInput
        ? Number(form.overtimeHourlyRateEur.replace(',', '.'))
        : (company.overtimeHourlyRateEur ?? 12.75);
      if (!Number.isFinite(n) || n < 0 || n > 5000 || !Number.isFinite(o) || o < 0 || o > 5000) {
        setFormError('Os valores por hora devem situar-se entre 0,00 € e 5 000,00 €.');
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.rateEffectiveFrom)) {
        setFormError('Indique a data de início de validade do valor por hora (AAAA-MM-DD).');
        return;
      }
      parsedNormal = Math.round(n * 100) / 100;
      parsedOvertime = Math.round(o * 100) / 100;
    }

    setSubmitting(true);
    try {
      const adminUids = getAdminUids();
      const phoneTrim = form.phone.trim();
      const jobTitleTrim = form.jobTitle.trim();
      const departmentTrim = form.department.trim();
      const groupTrim = form.employeeGroup.trim();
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
          await setDoc(doc(db, 'invitations', effectiveEmail), {
            email: effectiveEmail,
            fullName,
            role: 'FUNCIONARIO',
            companyId: profile.companyId,
            jobTitle: jobTitleTrim,
            status: 'PENDENTE',
            adminUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setFeedbackMessage(`Ficha de ${fullName} atualizada com sucesso.`);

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
              }
            : undefined,
          actor: {
            uid: profile.uid,
            role: profile.role,
            fullName: profile.fullName,
            username: profile.username,
          },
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
            ? `Funcionário ${fullName} registado com acesso "@${created.username}" (${form.accessActive ? 'ativo' : 'desativado'}).`
            : `Funcionário ${fullName} registado com sucesso (sem acesso ao aplicativo).`
        );
      }

      setModalOpen(false);
      setEditingEmployee(null);
      setForm(buildEmptyEmployeeForm());
      await loadEmployees();
    } catch (err) {
      setFormError(mapFirebaseAuthError(err, 'PROVISION'));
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
    const nextStatus = emp.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    const nextActive = nextStatus === 'ATIVO';
    const nowIso = new Date().toISOString();
    const hasLinkedUid = Boolean(emp.uid && !emp.uid.startsWith('pendente-'));

    try {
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
        const userSnap = await getDoc(userRef);
        if (userSnap.exists()) {
          batch.update(userRef, {
            active: nextActive,
            revokedAtIso: nextActive ? null : nowIso,
            updatedAt: serverTimestamp(),
          });
        }

        if (emp.username) {
          const usernameRef = doc(db, 'appUsernames', normalizeEmployeeUsername(emp.username));
          const usernameSnap = await getDoc(usernameRef);
          if (usernameSnap.exists()) {
            batch.update(usernameRef, {
              active: nextActive,
              updatedAt: serverTimestamp(),
            });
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
      handleFirestoreError(err, OperationType.UPDATE, `employees/${emp.id}`);
    }
  };

  const openWorkplacesPicker = (emp: EmployeeRecord) => {
    setWorkplacesPickerEmployee(emp);
    setPickerWorkplaceIds(getEmployeeAssignedWorkplaceIds(emp));
  };

  const handleSaveWorkplacesPicker = async () => {
    if (!profile?.companyId || !company || !workplacesPickerEmployee) return;
    setSavingWorkplacesPicker(true);
    try {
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
        adminUids: company.adminUids.slice(0, 25),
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
      handleFirestoreError(err, OperationType.UPDATE, `employees/${workplacesPickerEmployee.id}`);
    } finally {
      setSavingWorkplacesPicker(false);
    }
  };

  const handleScheduleChange = async (emp: EmployeeRecord, nextScheduleId: string) => {
    if (!profile?.companyId || !company) return;
    const normalized = nextScheduleId ? nextScheduleId : null;
    if ((emp.scheduleId ?? null) === normalized) return;

    setUpdatingScheduleId(emp.id);
    try {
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
        adminUids: company.adminUids.slice(0, 25),
      });

      setEmployees((prev) =>
        prev.map((item) => (item.id === emp.id ? { ...item, scheduleId: normalized } : item))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `employees/${emp.id}`);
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
        title="Funcionários"
        subtitle="Gestão de colaboradores, acesso ao aplicativo por nome de utilizador, associação a múltiplas obras e remuneração individual."
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>Novo funcionário</span>
          </button>
        }
      />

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
            aria-label="Fechar aviso"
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
                Credenciais criadas para {lastCreatedCredentials.fullName}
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
                    <span>Ocultar senha</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" />
                    <span>Ver senha</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyCredentialValue(
                    `Utilizador: @${lastCreatedCredentials.username}\nPalavra-passe: ${lastCreatedCredentials.password}`,
                    'banner-bundle'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                {copiedCredentialKey === 'banner-bundle' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copiar tudo</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setLastCreatedCredentials(null)}
                className="rounded p-1 text-indigo-700 hover:bg-indigo-100"
                aria-label="Fechar credenciais"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
            <span className="rounded-lg bg-white px-2.5 py-1 text-slate-700">
              Utilizador:{' '}
              <strong className="font-mono text-slate-900">
                @{lastCreatedCredentials.username}
              </strong>
            </span>
            <span className="rounded-lg bg-white px-2.5 py-1 text-slate-700">
              Palavra-passe:{' '}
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
          placeholder="Pesquisar por nome, @utilizador, grupo..."
          className="w-full text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar funcionários...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Users className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">Sem funcionários registados</p>
            <p className="mt-1 text-xs text-slate-500">
              Adicione o primeiro colaborador indicando apenas o nome (os restantes dados e acesso
              ao aplicativo são opcionais).
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Nome / Grupo</th>
                  <th className="px-5 py-3">Acesso App</th>
                  <th className="px-5 py-3">Horário / Jornada</th>
                  <th className="px-5 py-3">Obras atribuídas (GPS)</th>
                  <th className="px-5 py-3">Valor hora</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3 text-right">Ações</th>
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
                          {emp.jobTitle || 'Sem cargo'}
                          {emp.department ? ` · ${emp.department}` : ''}
                          {emp.employeeGroup ? ` · Grupo: ${emp.employeeGroup}` : ''}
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
                                {emp.username ? `@${emp.username}` : 'Conta vinculada'}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  accessStatus === 'ATIVO'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {accessStatus === 'ATIVO' ? 'ATIVO' : 'SUSPENSO'}
                              </span>
                              {emp.forcePasswordChange && (
                                <span className="inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Troca passe
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {emp.lastLoginAtIso
                                ? `Último login: ${formatDateTimePT(emp.lastLoginAtIso)}`
                                : 'Nunca iniciou sessão'}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                              SEM ACESSO
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-3.5">
                        <select
                          aria-label={`Horário de ${emp.fullName}`}
                          disabled={updatingScheduleId === emp.id}
                          value={emp.scheduleId ?? ''}
                          onChange={(e) => void handleScheduleChange(emp, e.target.value)}
                          className="min-h-[38px] max-w-[200px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 disabled:opacity-60"
                        >
                          <option value="">Sem horário associado</option>
                          {schedules.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.startTime}–{s.endTime}){!s.active ? ' · Inativo' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {assignedNames.length === 0 ? (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              Sem obra fixa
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
                            <span>Gerir</span>
                          </button>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs tabular-nums">
                        <p className="font-semibold text-slate-900">
                          {formatCurrencyEUR(normalRate)}/h
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Extra: {formatCurrencyEUR(overtimeRate)}/h{' '}
                          {!hasIndividualRate && '(padrão)'}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        <span
                          className={emp.status === 'ATIVO' ? 'text-emerald-700' : 'text-slate-400'}
                        >
                          {emp.status}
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
                            <span>Editar</span>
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
                            <span>Acesso</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleStatus(emp)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {emp.status === 'ATIVO' ? 'Inativar' : 'Reativar'}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Obras de {workplacesPickerEmployee.fullName}
                </h2>
                <p className="text-xs text-slate-500">
                  Associe uma ou várias obras em simultâneo. Sem seleção = qualquer obra ativa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWorkplacesPickerEmployee(null)}
                aria-label="Fechar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
              {workplaces.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Ainda não existem obras registadas nesta empresa.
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
                        {wp.active ? `Raio ${wp.radiusMeters} m` : 'Inativa'}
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
                Deixar sem obra fixa
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setWorkplacesPickerEmployee(null)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingWorkplacesPicker}
                  onClick={() => void handleSaveWorkplacesPicker()}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingWorkplacesPicker ? 'A guardar...' : 'Guardar obras'}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingEmployee ? 'Editar funcionário' : 'Registar funcionário'}
                </h2>
                <p className="text-xs text-slate-500">
                  Apenas o nome é obrigatório; o acesso ao aplicativo e restantes campos são
                  opcionais.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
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
                  Nome completo <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  minLength={2}
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="João Ferreira"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  E-mail de contacto <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  disabled={emailLocked}
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="joao.ferreira@empresa.pt"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Telemóvel <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="910000000"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  NIF (9 dígitos) <span className="font-normal text-slate-400">(opcional)</span>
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
                  Função / Cargo <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  value={form.jobTitle}
                  onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                  placeholder="Técnico de Obra"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Departamento <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="Obras / Operações"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  Grupo / Equipa <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  value={form.employeeGroup}
                  onChange={(e) => setForm({ ...form, employeeGroup: e.target.value })}
                  placeholder="Ex.: Equipa Estruturas, Eletricistas..."
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              {/* Secção ACESSO AO APLICATIVO */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-indigo-600" />
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      ACESSO AO APLICATIVO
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
                      Gerir no botão Acesso
                    </button>
                  )}
                </div>

                {editingEmployee && editingAccessStatus ? (
                  <div className="mt-2.5 space-y-2 text-xs text-slate-700">
                    <p>
                      Estado atual:{' '}
                      <strong
                        className={
                          editingAccessStatus === 'ATIVO'
                            ? 'text-emerald-700'
                            : editingAccessStatus === 'SUSPENSO'
                              ? 'text-rose-700'
                              : 'text-slate-600'
                        }
                      >
                        {editingAccessStatus === 'SEM_ACESSO' ? 'SEM ACESSO' : editingAccessStatus}
                      </strong>
                      {editingEmployee.username ? (
                        <>
                          {' '}
                          · Utilizador:{' '}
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
                                Palavra-passe criada / temporária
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
                                    <span>Ocultar</span>
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3 w-3" />
                                    <span>Ver</span>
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
                                    <span>Copiada</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copiar</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500">
                              Palavra-passe privada definida pelo colaborador (ou anterior à
                              atualização).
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
                              <span>Criar nova senha / utilizador</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500">
                      {editingAccessStatus === 'SEM_ACESSO'
                        ? 'Para criar credenciais de acesso para este funcionário, utilize o botão Acesso na listagem.'
                        : editingEmployee.lastLoginAtIso
                          ? `Último login: ${formatDateTimePT(editingEmployee.lastLoginAtIso)}`
                          : 'O funcionário ainda não iniciou sessão no aplicativo.'}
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
                      <span>Criar acesso ao aplicativo agora (opcional)</span>
                    </label>

                    {!form.createAccess && (
                      <p className="text-[11px] text-slate-500">
                        Se não marcar esta opção, o funcionário fica registado na empresa e poderá
                        receber credenciais posteriormente através do botão <strong>Acesso</strong>{' '}
                        na listagem.
                      </p>
                    )}

                    {form.createAccess && (
                      <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-slate-700">
                              Nome de utilizador <span className="text-rose-600">*</span>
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
                              <span>Gerar palavra-passe segura</span>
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
                            placeholder="ex.: joao.silva"
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-indigo-500 ${
                              usernameFormatOk ? 'border-slate-200' : 'border-rose-300'
                            }`}
                          />
                          <p
                            className={`mt-1 text-[10px] ${
                              usernameFormatOk ? 'text-slate-500' : 'text-rose-600'
                            }`}
                          >
                            3 a 40 carateres: letras minúsculas, números, &ldquo;.&rdquo;,
                            &ldquo;_&rdquo; ou &ldquo;-&rdquo; (único na plataforma).
                          </p>
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            Palavra-passe inicial <span className="text-rose-600">*</span>
                          </label>
                          <div className="relative mt-1">
                            <input
                              required
                              minLength={6}
                              type={showPassword ? 'text' : 'password'}
                              value={form.password}
                              onChange={(e) => setForm({ ...form, password: e.target.value })}
                              placeholder="Mínimo 6 carateres"
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 pr-8 text-xs outline-none focus:border-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={
                                showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'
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
                            Confirmar palavra-passe <span className="text-rose-600">*</span>
                          </label>
                          <input
                            required
                            minLength={6}
                            type={showPassword ? 'text' : 'password'}
                            value={form.confirmPassword}
                            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                            placeholder="Repita a palavra-passe"
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            Estado do acesso
                          </label>
                          <select
                            value={form.accessActive ? 'ATIVO' : 'SUSPENSO'}
                            onChange={(e) =>
                              setForm({ ...form, accessActive: e.target.value === 'ATIVO' })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500"
                          >
                            <option value="ATIVO">Ativo</option>
                            <option value="SUSPENSO">Suspenso</option>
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
                            <span>Exigir alteração de palavra-passe no primeiro acesso</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Obras atribuídas (múltipla escolha){' '}
                    <span className="font-normal text-slate-400">(opcional)</span>
                  </label>
                  {form.workplaceIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, workplaceIds: [] })}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline"
                    >
                      Limpar seleção
                    </button>
                  )}
                </div>
                <div className="mt-1.5 max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-2.5">
                  {workplaces.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Sem obras registadas (regime sem obra fixa).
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
                            {!w.active ? ' · Inativa' : ''}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Sem obras selecionadas = regime &ldquo;Sem obra fixa&rdquo; (autorizado em
                  qualquer obra ativa).
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  Horário / Jornada de trabalho{' '}
                  <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <select
                  value={form.scheduleId}
                  onChange={(e) => setForm({ ...form, scheduleId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  <option value="">Sem horário associado</option>
                  {schedules.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.startTime} — {s.endTime}){!s.active ? ' · Inativo' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 sm:col-span-2">
                <p className="text-xs font-bold text-slate-800">
                  Remuneração horária individual (€ / hora){' '}
                  <span className="font-normal text-slate-500">(opcional)</span>
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Se vazio, aplica-se o valor padrão da empresa (
                  {formatCurrencyEUR(defaultCompanyNormal)}/h normal). Alterações preservam sempre
                  os períodos anteriores.
                </p>
                <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700">
                      Hora normal (€/h)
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
                      Hora extra (€/h)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={5000}
                      value={form.overtimeHourlyRateEur}
                      onChange={(e) => setForm({ ...form, overtimeHourlyRateEur: e.target.value })}
                      placeholder={defaultCompanyOvertime.toFixed(2)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700">Válido desde</label>
                    <input
                      type="date"
                      value={form.rateEffectiveFrom}
                      onChange={(e) => setForm({ ...form, rateEffectiveFrom: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting
                    ? 'A guardar...'
                    : editingEmployee
                      ? 'Atualizar funcionário'
                      : 'Guardar funcionário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
