import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Euro,
  History,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { getCurrentLisbonDateKey } from '../../../shared/workdayEngine';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { applyCompensationRateUpdate } from '../../services/compensation';
import {
  CompensationChangeScope,
  CompensationRateRecord,
  EmployeeRecord,
  OperationType,
  WorkplaceRecord,
  getEmployeeAssignedWorkplaceIds,
} from '../../types/domain';
import { formatCurrencyEUR, formatDateTimePT } from '../../utils/formatters';

export function CompensationPage() {
  const { profile, company, isModuleEnabled } = useAuth();
  const { language, tx } = useLanguage();
  const canReadEmployees =
    isModuleEnabled('admin_employees') || isModuleEnabled('admin_compensation');
  const canReadWorkplaces = isModuleEnabled('admin_workplaces');
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [ratesHistory, setRatesHistory] = useState<CompensationRateRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [scope, setScope] = useState<CompensationChangeScope>('INDIVIDUAL');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [selectedWorkplaceId, setSelectedWorkplaceId] = useState('');
  const [normalRateInput, setNormalRateInput] = useState('');
  const [overtimeRateInput, setOvertimeRateInput] = useState('');
  const [effectiveFromDate, setEffectiveFromDate] = useState(getCurrentLisbonDateKey);
  const [reason, setReason] = useState('');

  const [historyFilterEmp, setHistoryFilterEmp] = useState('ALL');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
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

      const [empSnap, wpSnap, ratesSnap] = await Promise.all([
        canReadEmployees
          ? getDocs(query(collection(db, 'employees'), scopeConstraint))
          : Promise.resolve(null),
        canReadWorkplaces
          ? getDocs(query(collection(db, 'workplaces'), scopeConstraint))
          : Promise.resolve(null),
        getDocs(query(collection(db, 'compensationRates'), scopeConstraint)),
      ]);

      const empList = empSnap
        ? empSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
            .filter((e) => e.companyId === profile.companyId)
            .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'))
        : [];

      const wpList = wpSnap
        ? wpSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceRecord)
            .filter((w) => w.companyId === profile.companyId)
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'))
        : [];

      const ratesList = ratesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as CompensationRateRecord)
        .filter((r) => r.companyId === profile.companyId)
        .sort((a, b) => b.effectiveFromDate.localeCompare(a.effectiveFromDate));

      setEmployees(empList);
      setWorkplaces(wpList);
      setRatesHistory(ratesList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'compensationRates');
    } finally {
      setLoading(false);
    }
  }, [canReadEmployees, canReadWorkplaces, profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (company && !normalRateInput && !overtimeRateInput) {
      setNormalRateInput((company.normalHourlyRateEur ?? 8.5).toFixed(2));
      setOvertimeRateInput((company.overtimeHourlyRateEur ?? 12.75).toFixed(2));
    }
  }, [company, normalRateInput, overtimeRateInput]);

  const activeEmployees = useMemo(() => employees.filter((e) => e.status === 'ATIVO'), [employees]);

  const availableGroups = useMemo(() => {
    const groups = new Set<string>();
    for (const emp of activeEmployees) {
      const g = emp.employeeGroup?.trim() || emp.department?.trim();
      if (g) groups.add(g);
    }
    return Array.from(groups).sort((a, b) => a.localeCompare(b, 'pt-PT'));
  }, [activeEmployees]);

  const targetEmployees = useMemo(() => {
    if (scope === 'INDIVIDUAL' || scope === 'LOTE') {
      return activeEmployees.filter((e) => selectedEmployeeIds.includes(e.id));
    }
    if (scope === 'GRUPO') {
      if (!selectedGroup) return [];
      return activeEmployees.filter(
        (e) =>
          (e.employeeGroup?.trim() || '') === selectedGroup ||
          (e.department?.trim() || '') === selectedGroup
      );
    }
    if (scope === 'OBRA') {
      if (!selectedWorkplaceId) return [];
      if (selectedWorkplaceId === '__NO_FIXED__') {
        return activeEmployees.filter((e) => getEmployeeAssignedWorkplaceIds(e).length === 0);
      }
      return activeEmployees.filter((e) =>
        getEmployeeAssignedWorkplaceIds(e).includes(selectedWorkplaceId)
      );
    }
    return [];
  }, [activeEmployees, scope, selectedEmployeeIds, selectedGroup, selectedWorkplaceId]);

  const toggleEmployeeSelection = (empId: string) => {
    if (scope === 'INDIVIDUAL') {
      setSelectedEmployeeIds([empId]);
      return;
    }
    setSelectedEmployeeIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsedNormal = Number(normalRateInput.replace(',', '.'));
    const parsedOvertime = Number(overtimeRateInput.replace(',', '.'));
    if (!Number.isFinite(parsedNormal) || parsedNormal < 0 || parsedNormal > 5000) {
      setErrorMsg(
        tx(
          'Indique um valor de hora normal válido entre 0,00 € e 5 000,00 €.',
          'Enter a valid regular hourly rate between €0.00 and €5,000.00.'
        )
      );
      return;
    }
    if (!Number.isFinite(parsedOvertime) || parsedOvertime < 0 || parsedOvertime > 5000) {
      setErrorMsg(
        tx(
          'Indique um valor de hora extra válido entre 0,00 € e 5 000,00 €.',
          'Enter a valid overtime hourly rate between €0.00 and €5,000.00.'
        )
      );
      return;
    }
    if (targetEmployees.length === 0) {
      setErrorMsg(
        tx(
          'Selecione pelo menos um colaborador abrangido pela alteração.',
          'Select at least one employee affected by this change.'
        )
      );
      return;
    }

    const scopeLabel =
      scope === 'GRUPO'
        ? selectedGroup
        : scope === 'OBRA'
          ? selectedWorkplaceId === '__NO_FIXED__'
            ? 'Sem obra fixa'
            : workplaces.find((w) => w.id === selectedWorkplaceId)?.name
          : scope === 'LOTE'
            ? `${targetEmployees.length} colaboradores selecionados`
            : targetEmployees[0]?.fullName;

    setSubmitting(true);
    try {
      const adminUids = company.adminUids.includes(profile.uid)
        ? company.adminUids.slice(0, 25)
        : [...company.adminUids, profile.uid].slice(0, 25);

      const { updatedCount } = await applyCompensationRateUpdate({
        companyId: profile.companyId,
        companyNormalRateEur: company.normalHourlyRateEur,
        companyOvertimeRateEur: company.overtimeHourlyRateEur,
        employees: targetEmployees,
        existingRates: ratesHistory,
        normalHourlyRateEur: parsedNormal,
        overtimeHourlyRateEur: parsedOvertime,
        effectiveFromDate,
        scope,
        scopeLabel,
        reason,
        adminUids,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });

      setSuccessMsg(
        tx(
          'Remuneração atualizada para {count} colaborador(es) com validade a partir de {date}. Os períodos anteriores permanecem inalterados.',
          'Compensation updated for {count} employee(s) effective from {date}. Previous periods remain unchanged.',
          { count: updatedCount, date: effectiveFromDate }
        )
      );
      setReason('');
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tx('Não foi possível guardar a alteração salarial.', 'Could not save salary change.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const filteredHistory = useMemo(() => {
    return ratesHistory.filter(
      (item) => historyFilterEmp === 'ALL' || item.employeeId === historyFilterEmp
    );
  }, [historyFilterEmp, ratesHistory]);

  const companyNormalDefault = company?.normalHourlyRateEur ?? 8.5;
  const companyOvertimeDefault = company?.overtimeHourlyRateEur ?? 12.75;

  const formatScopeLabel = (s: CompensationChangeScope) => {
    switch (s) {
      case 'INDIVIDUAL':
        return tx('Individual', 'Individual');
      case 'LOTE':
        return tx('Lote', 'Batch');
      case 'GRUPO':
        return tx('Grupo', 'Group');
      case 'OBRA':
        return tx('Obra', 'Site');
      default:
        return s;
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={tx('Remunerações por hora', 'Hourly compensation')}
        subtitle={tx(
          'Gestão de valor da hora normal e hora extra por funcionário, em lote, por grupo ou por obra, com histórico imutável.',
          'Manage regular and overtime hourly rates per employee, in batch, by group, or by site, with an immutable history.'
        )}
      />

      <div className="flex items-start gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
        <div>
          <p className="font-bold">
            {tx('Preservação rigorosa do histórico salarial', 'Strict salary history preservation')}
          </p>
          <p className="mt-0.5 text-indigo-900">
            {tx(
              'Todas as alterações exigem uma data de início de validade. Os dias trabalhados antes dessa data mantêm sempre o valor por hora aplicável à época.',
              'All changes require an effective start date. Days worked before that date always keep the hourly rate applicable at that time.'
            )}
          </p>
        </div>
      </div>

      {/* Formulário de alteração de remuneração */}
      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Euro className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">
            {tx('Aplicar novo valor hora (Remuneração)', 'Apply new hourly rate (Compensation)')}
          </h2>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        <div>
          <p className="mb-2 text-xs font-semibold text-slate-700">
            {tx('Modo de aplicação', 'Application scope')}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                { id: 'INDIVIDUAL', label: tx('Individual', 'Individual') },
                { id: 'LOTE', label: tx('Em lote (seleção)', 'Batch (selection)') },
                { id: 'GRUPO', label: tx('Por grupo / equipa', 'By group / team') },
                { id: 'OBRA', label: tx('Por obra atribuída', 'By assigned site') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setScope(opt.id);
                  if (opt.id === 'INDIVIDUAL' && selectedEmployeeIds.length > 1) {
                    setSelectedEmployeeIds(selectedEmployeeIds.slice(0, 1));
                  }
                }}
                className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  scope === opt.id
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Seleção de destinatários conforme o modo */}
        {(scope === 'INDIVIDUAL' || scope === 'LOTE') && (
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                {scope === 'INDIVIDUAL'
                  ? tx('Selecione o funcionário', 'Select employee')
                  : tx(
                      'Selecione os funcionários ({count} selecionado(s))',
                      'Select employees ({count} selected)',
                      { count: selectedEmployeeIds.length }
                    )}
              </label>
              {scope === 'LOTE' && activeEmployees.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedEmployeeIds(
                      selectedEmployeeIds.length === activeEmployees.length
                        ? []
                        : activeEmployees.map((e) => e.id)
                    )
                  }
                  className="text-xs font-semibold text-indigo-600 hover:underline"
                >
                  {selectedEmployeeIds.length === activeEmployees.length
                    ? tx('Desmarcar todos', 'Deselect all')
                    : tx('Selecionar todos', 'Select all')}
                </button>
              )}
            </div>
            <div className="mt-2 grid max-h-48 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 sm:grid-cols-2">
              {activeEmployees.map((emp) => {
                const selected = selectedEmployeeIds.includes(emp.id);
                return (
                  <label
                    key={emp.id}
                    className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                      selected
                        ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-950'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <input
                        type={scope === 'INDIVIDUAL' ? 'radio' : 'checkbox'}
                        name="comp-emp-select"
                        checked={selected}
                        onChange={() => toggleEmployeeSelection(emp.id)}
                        className="h-4 w-4 text-indigo-600"
                      />
                      <span className="truncate">{emp.fullName}</span>
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500">
                      {formatCurrencyEUR(emp.normalHourlyRateEur ?? companyNormalDefault, language)}
                      /h
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {scope === 'GRUPO' && (
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Grupo / Equipa ou Departamento', 'Group / Team or Department')}
            </label>
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 sm:max-w-md"
            >
              <option value="">
                {tx('Selecione um grupo ou departamento...', 'Select a group or department...')}
              </option>
              {availableGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            {availableGroups.length === 0 && (
              <p className="mt-1 text-[11px] text-slate-500">
                {tx(
                  'Defina o campo “Grupo / Equipa” ou “Departamento” na ficha dos funcionários para filtrar por grupo.',
                  'Set the “Group / Team” or “Department” field in employee profiles to filter by group.'
                )}
              </p>
            )}
          </div>
        )}

        {scope === 'OBRA' && (
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Obra atribuída', 'Assigned site')}
            </label>
            <select
              value={selectedWorkplaceId}
              onChange={(e) => setSelectedWorkplaceId(e.target.value)}
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 sm:max-w-md"
            >
              <option value="">{tx('Selecione uma obra...', 'Select a site...')}</option>
              <option value="__NO_FIXED__">{tx('Sem obra fixa', 'No fixed site')}</option>
              {workplaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.city ? ` (${w.city})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Novo valor hora normal (€/h)', 'New regular hourly rate (€/h)')}{' '}
              <span className="text-rose-600">*</span>
            </label>
            <input
              required
              type="number"
              step="0.01"
              min={0}
              max={5000}
              value={normalRateInput}
              onChange={(e) => setNormalRateInput(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Novo valor hora extra (€/h)', 'New overtime hourly rate (€/h)')}{' '}
              <span className="text-rose-600">*</span>
            </label>
            <input
              required
              type="number"
              step="0.01"
              min={0}
              max={5000}
              value={overtimeRateInput}
              onChange={(e) => setOvertimeRateInput(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Início de validade', 'Effective from')} <span className="text-rose-600">*</span>
            </label>
            <input
              required
              type="date"
              value={effectiveFromDate}
              onChange={(e) => setEffectiveFromDate(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700">
            {tx('Motivo / Observação', 'Reason / Note')}{' '}
            <span className="font-normal text-slate-400">{tx('(opcional)', '(optional)')}</span>
          </label>
          <input
            maxLength={250}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={tx(
              'Ex.: Atualização salarial anual, promoção para encarregado...',
              'E.g. Annual salary review, supervisor promotion...'
            )}
            className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-600">
            {tx('Abrangência atual:', 'Current scope:')}{' '}
            <strong className="text-slate-900">
              {tx('{count} funcionário(s)', '{count} employee(s)', {
                count: targetEmployees.length,
              })}
            </strong>
          </p>
          <button
            type="submit"
            disabled={submitting || targetEmployees.length === 0}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CalendarCheck className="h-4 w-4" />
            )}
            <span>
              {submitting
                ? tx('A registar alteração...', 'Saving change...')
                : tx('Aplicar alteração salarial', 'Apply compensation change')}
            </span>
          </button>
        </div>
      </form>

      {/* Tabela atual por colaborador */}
      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            {tx(
              'Remuneração atual dos funcionários ({count})',
              'Current employee rates ({count})',
              {
                count: activeEmployees.length,
              }
            )}
          </h2>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar tabela remuneratória...', 'Loading compensation table...')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Funcionário', 'Employee')}</th>
                  <th className="px-5 py-3">{tx('Grupo / Equipa', 'Group / Team')}</th>
                  <th className="px-5 py-3">{tx('Obras atribuídas', 'Assigned sites')}</th>
                  <th className="px-5 py-3">{tx('Hora normal', 'Regular hour')}</th>
                  <th className="px-5 py-3">{tx('Hora extra', 'Overtime hour')}</th>
                  <th className="px-5 py-3">{tx('Em vigor desde', 'Effective since')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeEmployees.map((emp) => {
                  const wpNames = getEmployeeAssignedWorkplaceIds(emp)
                    .map((id) => workplaces.find((w) => w.id === id)?.name)
                    .filter(Boolean);
                  const normalRate = emp.normalHourlyRateEur ?? companyNormalDefault;
                  const overtimeRate = emp.overtimeHourlyRateEur ?? companyOvertimeDefault;
                  return (
                    <tr key={emp.id}>
                      <td className="px-5 py-3 font-semibold text-slate-900">{emp.fullName}</td>
                      <td className="px-5 py-3 text-slate-600">
                        {emp.employeeGroup || emp.department || '—'}
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {wpNames.length > 0
                          ? wpNames.join(', ')
                          : tx('Sem obra fixa', 'No fixed site')}
                      </td>
                      <td className="px-5 py-3 font-mono font-bold text-slate-900 tabular-nums">
                        {formatCurrencyEUR(normalRate, language)}/h
                      </td>
                      <td className="px-5 py-3 font-mono font-bold text-amber-700 tabular-nums">
                        {formatCurrencyEUR(overtimeRate, language)}/h
                      </td>
                      <td className="px-5 py-3 text-slate-500 tabular-nums">
                        {emp.rateEffectiveFrom ??
                          tx('Valor padrão empresa', 'Company default rate')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Histórico completo append-only */}
      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-bold text-slate-900">
              {tx(
                'Histórico completo de alterações ({count})',
                'Full rate change history ({count})',
                {
                  count: filteredHistory.length,
                }
              )}
            </h2>
          </div>

          <select
            aria-label={tx('Filtrar histórico por funcionário', 'Filter history by employee')}
            value={historyFilterEmp}
            onChange={(e) => setHistoryFilterEmp(e.target.value)}
            className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="ALL">{tx('Todos os funcionários', 'All employees')}</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
              </option>
            ))}
          </select>
        </div>

        {filteredHistory.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            {tx(
              'Ainda não foram registadas alterações salariais históricas nesta empresa.',
              'No historical rate changes recorded in this company yet.'
            )}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tx('Início validade', 'Effective from')}</th>
                  <th className="px-4 py-3">{tx('Funcionário', 'Employee')}</th>
                  <th className="px-4 py-3">
                    {tx('Anterior → Novo (Normal)', 'Previous → New (Regular)')}
                  </th>
                  <th className="px-4 py-3">
                    {tx('Anterior → Novo (Extra)', 'Previous → New (Overtime)')}
                  </th>
                  <th className="px-4 py-3">{tx('Âmbito / Motivo', 'Scope / Reason')}</th>
                  <th className="px-4 py-3">{tx('Responsável', 'Updated by')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredHistory.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900 tabular-nums">
                      {item.effectiveFromDate}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{item.employeeName}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {typeof item.previousNormalRateEur === 'number'
                        ? `${formatCurrencyEUR(item.previousNormalRateEur, language)} → `
                        : ''}
                      <strong className="text-slate-900">
                        {formatCurrencyEUR(item.normalHourlyRateEur, language)}
                      </strong>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {typeof item.previousOvertimeRateEur === 'number'
                        ? `${formatCurrencyEUR(item.previousOvertimeRateEur, language)} → `
                        : ''}
                      <strong className="text-amber-700">
                        {formatCurrencyEUR(item.overtimeHourlyRateEur, language)}
                      </strong>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <span className="font-semibold text-slate-700">
                        {formatScopeLabel(item.scope)}
                      </span>
                      {item.scopeLabel ? ` · ${item.scopeLabel}` : ''}
                      {item.reason ? (
                        <p className="text-[11px] text-slate-500">{item.reason}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p className="font-medium text-slate-800">
                        {item.actorName || item.actorUid}
                        {item.actorUsername ? ` (@${item.actorUsername})` : ''}
                      </p>
                      {item.createdAt ? (
                        <p className="text-[11px] text-slate-400">
                          {formatDateTimePT(
                            typeof (item.createdAt as { toDate?: () => Date }).toDate === 'function'
                              ? (item.createdAt as { toDate: () => Date }).toDate()
                              : new Date(),
                            language
                          )}
                        </p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
