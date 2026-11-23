import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Search, Users, X } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import {
  EmployeeRecord,
  OperationType,
  ScheduleRecord,
  WorkplaceRecord,
} from '../../types/domain';

interface EmployeeFormState {
  fullName: string;
  email: string;
  phone: string;
  nif: string;
  jobTitle: string;
  department: string;
  workplaceId: string;
  scheduleId: string;
}

const EMPTY_EMP_FORM: EmployeeFormState = {
  fullName: '',
  email: '',
  phone: '',
  nif: '',
  jobTitle: '',
  department: '',
  workplaceId: '',
  scheduleId: '',
};

export function EmployeesPage() {
  const { profile, company } = useAuth();
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [updatingWorkplaceId, setUpdatingWorkplaceId] = useState<string | null>(null);
  const [updatingScheduleId, setUpdatingScheduleId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<EmployeeFormState>(EMPTY_EMP_FORM);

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

      const [empSnap, wpSnap, schedSnap] = await Promise.all([
        getDocs(query(collection(db, 'employees'), scopeConstraint)),
        getDocs(query(collection(db, 'workplaces'), scopeConstraint)),
        getDocs(query(collection(db, 'schedules'), scopeConstraint)),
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
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'employees');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  const openCreateModal = () => {
    setEditingEmployee(null);
    setForm(EMPTY_EMP_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (emp: EmployeeRecord) => {
    setEditingEmployee(emp);
    setForm({
      fullName: emp.fullName,
      email: emp.email ?? '',
      phone: emp.phone ?? '',
      nif: emp.nif ?? '',
      jobTitle: emp.jobTitle ?? '',
      department: emp.department ?? '',
      workplaceId: emp.workplaceId ?? '',
      scheduleId: emp.scheduleId ?? '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setFormError(null);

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

    setSubmitting(true);
    try {
      const adminUids =
        profile.role === 'ADMINISTRADOR' && !company.adminUids.includes(profile.uid)
          ? [...company.adminUids, profile.uid].slice(0, 10)
          : company.adminUids;

      const phoneTrim = form.phone.trim();
      const jobTitleTrim = form.jobTitle.trim();
      const departmentTrim = form.department.trim();

      if (editingEmployee) {
        const nextWorkplaceId = form.workplaceId ? form.workplaceId : null;
        const nextScheduleId = form.scheduleId ? form.scheduleId : null;
        const canEditEmail =
          !editingEmployee.email || editingEmployee.uid.startsWith('pendente-');
        const effectiveEmail = canEditEmail ? emailLower : (editingEmployee.email ?? '');

        await updateDoc(doc(db, 'employees', editingEmployee.id), {
          fullName,
          email: effectiveEmail,
          phone: phoneTrim,
          nif: nifTrim,
          jobTitle: jobTitleTrim,
          department: departmentTrim,
          workplaceId: nextWorkplaceId,
          scheduleId: nextScheduleId,
          updatedAt: serverTimestamp(),
        });

        if (
          canEditEmail &&
          effectiveEmail.length > 0 &&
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

        const wpLabel =
          workplaces.find((w) => w.id === nextWorkplaceId)?.name ?? 'Sem obra fixa';
        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          action: 'FUNCIONARIO_ATUALIZADO',
          targetCollection: 'employees',
          targetId: editingEmployee.id,
          summary: `Ficha de ${fullName} atualizada (obra: ${wpLabel}).`.slice(0, 290),
          adminUids,
        });
      } else {
        const empRef = doc(collection(db, 'employees'));
        const linkedUid =
          emailLower.length > 0 && emailLower === profile.email.trim().toLowerCase()
            ? profile.uid
            : `pendente-${empRef.id}`;

        await setDoc(empRef, {
          companyId: profile.companyId,
          uid: linkedUid,
          fullName,
          email: emailLower,
          phone: phoneTrim,
          nif: nifTrim,
          jobTitle: jobTitleTrim,
          department: departmentTrim,
          scheduleId: form.scheduleId ? form.scheduleId : null,
          workplaceId: form.workplaceId ? form.workplaceId : null,
          status: 'ATIVO',
          adminUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Convite verificado apenas quando existir e-mail associado
        if (emailLower.length > 0 && linkedUid !== profile.uid) {
          await setDoc(doc(db, 'invitations', emailLower), {
            email: emailLower,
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

        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          action: 'FUNCIONARIO_REGISTADO',
          targetCollection: 'employees',
          targetId: empRef.id,
          summary: `Funcionário ${fullName}${emailLower ? ` (${emailLower})` : ''} registado na empresa.`.slice(
            0,
            290
          ),
          adminUids,
        });
      }

      setModalOpen(false);
      setEditingEmployee(null);
      setForm(EMPTY_EMP_FORM);
      await loadEmployees();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao guardar funcionário.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (emp: EmployeeRecord) => {
    if (!profile?.companyId) return;
    const nextStatus = emp.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    try {
      await updateDoc(doc(db, 'employees', emp.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await loadEmployees();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `employees/${emp.id}`);
    }
  };

  const handleWorkplaceChange = async (emp: EmployeeRecord, nextWorkplaceId: string) => {
    if (!profile?.companyId || !company) return;
    const normalized = nextWorkplaceId ? nextWorkplaceId : null;
    if ((emp.workplaceId ?? null) === normalized) return;

    setUpdatingWorkplaceId(emp.id);
    try {
      await updateDoc(doc(db, 'employees', emp.id), {
        workplaceId: normalized,
        updatedAt: serverTimestamp(),
      });

      const wpName =
        workplaces.find((w) => w.id === normalized)?.name ?? 'Sem obra fixa (qualquer obra ativa)';
      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'FUNCIONARIO_LOCAL_ATUALIZADO',
        targetCollection: 'employees',
        targetId: emp.id,
        summary: `Obra de ${emp.fullName} definida para "${wpName}".`.slice(0, 290),
        adminUids: company.adminUids,
      });

      setEmployees((prev) =>
        prev.map((item) => (item.id === emp.id ? { ...item, workplaceId: normalized } : item))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `employees/${emp.id}`);
    } finally {
      setUpdatingWorkplaceId(null);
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
        action: 'FUNCIONARIO_HORARIO_ATUALIZADO',
        targetCollection: 'employees',
        targetId: emp.id,
        summary: `Horário de ${emp.fullName} definido para "${schedName}".`.slice(0, 290),
        adminUids: company.adminUids,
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
      (emp.email ?? '').toLowerCase().includes(term) ||
      (emp.department ?? '').toLowerCase().includes(term) ||
      (emp.jobTitle ?? '').toLowerCase().includes(term)
    );
  });

  const emailLocked = Boolean(
    editingEmployee && editingEmployee.email && !editingEmployee.uid.startsWith('pendente-')
  );

  return (
    <div>
      <PageHeader
        title="Funcionários"
        subtitle="Gestão de colaboradores, atribuição a obras específicas ou regime sem obra fixa e convites à PWA."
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

      <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 sm:max-w-sm">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Pesquisar por nome, e-mail ou departamento..."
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
              Adicione o primeiro colaborador indicando apenas o nome (os restantes dados são opcionais).
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Nome</th>
                  <th className="px-5 py-3">Cargo · Departamento</th>
                  <th className="px-5 py-3">Horário / Jornada</th>
                  <th className="px-5 py-3">Obra / Local atribuído (GPS)</th>
                  <th className="px-5 py-3">NIF</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{emp.fullName}</p>
                      <p className="text-xs text-slate-500">{emp.email || 'Sem e-mail'}</p>
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">
                      {emp.jobTitle || '—'} ·{' '}
                      <span className="text-slate-500">{emp.department || '—'}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <select
                        aria-label={`Horário de ${emp.fullName}`}
                        disabled={updatingScheduleId === emp.id}
                        value={emp.scheduleId ?? ''}
                        onChange={(e) => void handleScheduleChange(emp, e.target.value)}
                        className="min-h-[38px] max-w-[210px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 disabled:opacity-60"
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
                      <select
                        aria-label={`Obra ou local atribuído para ${emp.fullName}`}
                        disabled={updatingWorkplaceId === emp.id}
                        value={emp.workplaceId ?? ''}
                        onChange={(e) => void handleWorkplaceChange(emp, e.target.value)}
                        className="min-h-[38px] max-w-[240px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 disabled:opacity-60"
                      >
                        <option value="">Sem obra fixa (qualquer obra ativa)</option>
                        {workplaces.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                            {w.city ? ` (${w.city})` : ''}
                            {!w.active ? ' · Inativa' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600 tabular-nums">
                      {emp.nif || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold">
                      <span
                        className={emp.status === 'ATIVO' ? 'text-emerald-700' : 'text-slate-400'}
                      >
                        {emp.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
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
                          onClick={() => void toggleStatus(emp)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {emp.status === 'ATIVO' ? 'Inativar' : 'Reativar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingEmployee ? 'Editar funcionário' : 'Registar funcionário'}
                </h2>
                <p className="text-xs text-slate-500">
                  Apenas o nome é obrigatório; os restantes campos são opcionais.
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
                  E-mail de acesso <span className="font-normal text-slate-400">(opcional)</span>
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
                  Obra / Local de trabalho atribuído (GPS){' '}
                  <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <select
                  value={form.workplaceId}
                  onChange={(e) => setForm({ ...form, workplaceId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  <option value="">Sem obra fixa (autorizado em qualquer obra ativa)</option>
                  {workplaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                      {w.city ? ` (${w.city})` : ''}
                      {!w.active ? ' · Inativa' : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  Se deixar &ldquo;Sem obra fixa&rdquo;, o funcionário poderá registar o ponto em qualquer obra ativa da empresa.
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
