import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coffee,
  Euro,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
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
  where,
} from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { apiRequest } from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { EmployeeRecord, OperationType, TimesheetRecord } from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';
import {
  formatMinutesAsHoursPT,
  getCurrentLisbonMonthInputValue,
  monthInputToPeriodLabel,
  MonthlyDailyBreakdown,
  MonthlyReportData,
} from '../../utils/monthlyReport';

interface PreparedTimesheetSnapshot {
  timesheetId: string;
  companyId: string;
  employeeUid: string;
  employeeName: string;
  periodLabel: string;
  status: 'ABERTO' | 'FECHADO';
  daysWorked: number;
  normalMinutes: number;
  overtimeMinutes: number;
  pausedMinutes: number;
  totalWorkedMinutes: number;
  expectedMinutes: number;
  normalHourlyRateEur: number;
  overtimeHourlyRateEur: number;
  normalPayEur: number;
  overtimePayEur: number;
  totalPayEur: number;
  incompleteDaysCount: number;
  verifiedEntriesCount: number;
  totalEntriesCount: number;
  integrityValid: boolean;
  calculationHash: string;
  calculatedAtIso: string;
  calculatedByUid: string;
  dailyBreakdowns: MonthlyDailyBreakdown[];
}

export function TimesheetsPage() {
  const { profile, company, isModuleEnabled } = useAuth();
  const { language, tx } = useLanguage();
  const canReadEmployees =
    isModuleEnabled('admin_employees') || isModuleEnabled('admin_timesheets');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentLisbonMonthInputValue);
  const [timesheets, setTimesheets] = useState<TimesheetRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [calculation, setCalculation] = useState<MonthlyReportData | null>(null);
  const [loadingTimesheets, setLoadingTimesheets] = useState(true);
  const [calculating, setCalculating] = useState(true);
  const [busyEmployeeUid, setBusyEmployeeUid] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<{
    employeeUid: string;
    employeeName: string;
  } | null>(null);

  const periodLabel = useMemo(() => monthInputToPeriodLabel(selectedMonth), [selectedMonth]);

  const loadPersistedRecords = useCallback(async () => {
    if (!profile?.companyId || !profile.uid) {
      setLoadingTimesheets(false);
      return;
    }
    setLoadingTimesheets(true);
    try {
      const scopeConstraint =
        profile.role === 'SUPERADMIN'
          ? where('companyId', '==', profile.companyId)
          : where('adminUids', 'array-contains', profile.uid);

      const [tsSnap, empSnap] = await Promise.all([
        getDocs(query(collection(db, 'timesheets'), scopeConstraint)),
        canReadEmployees
          ? getDocs(query(collection(db, 'employees'), scopeConstraint))
          : Promise.resolve(null),
      ]);

      setTimesheets(
        tsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as TimesheetRecord)
          .filter((item) => item.companyId === profile.companyId)
      );
      setEmployees(
        empSnap
          ? empSnap.docs
              .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
              .filter((item) => item.companyId === profile.companyId)
              .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'))
          : []
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timesheets');
    } finally {
      setLoadingTimesheets(false);
    }
  }, [canReadEmployees, profile?.companyId, profile?.role, profile?.uid]);

  const calculatePeriod = useCallback(async () => {
    if (!profile?.companyId || !company) {
      setCalculating(false);
      return;
    }
    setCalculating(true);
    setActionError(null);
    try {
      const result = await apiRequest<MonthlyReportData>('/api/workday/calculate', {
        method: 'POST',
        body: JSON.stringify({
          companyId: profile.companyId,
          period: periodLabel,
        }),
      });
      setCalculation(result);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tx(
              'Erro ao executar o motor de cálculo de jornada no servidor.',
              'Error running the server workday calculation engine.'
            )
      );
      setCalculation(null);
    } finally {
      setCalculating(false);
    }
  }, [company, periodLabel, profile?.companyId, tx]);

  useEffect(() => {
    void loadPersistedRecords();
  }, [loadPersistedRecords]);

  useEffect(() => {
    void calculatePeriod();
  }, [calculatePeriod]);

  const persistedMapForPeriod = useMemo(() => {
    const map = new Map<string, TimesheetRecord>();
    for (const ts of timesheets) {
      if (ts.periodLabel === periodLabel) {
        map.set(ts.employeeUid, ts);
      }
    }
    return map;
  }, [periodLabel, timesheets]);

  const employeeRows = useMemo(() => {
    const summaryByUid = new Map(
      (calculation?.employeeSummaries ?? []).map((s) => [s.employeeUid, s])
    );

    const activeUids = new Set<string>();
    for (const emp of employees) {
      if (emp.uid && !emp.uid.startsWith('pendente-')) {
        activeUids.add(emp.uid);
      }
    }
    for (const s of summaryByUid.keys()) {
      activeUids.add(s);
    }

    return Array.from(activeUids)
      .map((uid) => {
        const emp = employees.find((e) => e.uid === uid);
        const summary = summaryByUid.get(uid) ?? null;
        const persisted = persistedMapForPeriod.get(uid) ?? null;
        return {
          employeeUid: uid,
          employeeName: summary?.employeeName || emp?.fullName || tx('Colaborador', 'Employee'),
          scheduleName:
            summary?.scheduleName || tx('Padrão 8h/dia (Seg–Sex)', 'Default 8h/day (Mon–Fri)'),
          daysWorked: summary?.daysWorked ?? 0,
          pausedMinutes: summary?.pausedMinutes ?? 0,
          normalMinutes: summary?.normalMinutes ?? 0,
          overtimeMinutes: summary?.overtimeMinutes ?? 0,
          totalMinutes: summary?.totalMinutes ?? 0,
          totalPayEur: summary?.totalPayEur ?? 0,
          incompleteDaysCount: summary?.incompleteDaysCount ?? 0,
          integrityMismatchCount: summary?.integrityMismatchCount ?? 0,
          totalEntriesCount: summary?.totalEntriesCount ?? 0,
          verifiedEntriesCount: summary?.verifiedEntriesCount ?? 0,
          persisted,
        };
      })
      .sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'pt-PT'));
  }, [calculation?.employeeSummaries, employees, persistedMapForPeriod, tx]);

  const handlePersistTimesheet = async (
    employeeUid: string,
    targetStatus: 'ABERTO' | 'FECHADO'
  ) => {
    if (!profile?.companyId || !profile.uid || !company) return;
    setActionError(null);
    setActionSuccess(null);
    setBusyEmployeeUid(employeeUid);

    try {
      await assertActiveDeviceSession(profile.uid);
      const snapshot = await apiRequest<PreparedTimesheetSnapshot>(
        '/api/timesheets/prepare-snapshot',
        {
          method: 'POST',
          body: JSON.stringify({
            companyId: profile.companyId,
            period: periodLabel,
            employeeUid,
            targetStatus,
          }),
        }
      );

      const adminUids = company.adminUids.includes(profile.uid)
        ? company.adminUids.slice(0, 25)
        : [...company.adminUids, profile.uid].slice(0, 25);

      const tsRef = doc(db, 'timesheets', snapshot.timesheetId);
      const existingSnap = await getDoc(tsRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : null;

      await assertActiveDeviceSession(profile.uid);
      await setDoc(tsRef, {
        companyId: snapshot.companyId,
        employeeUid: snapshot.employeeUid,
        employeeName: snapshot.employeeName,
        periodLabel: snapshot.periodLabel,
        status: snapshot.status,
        daysWorked: snapshot.daysWorked,
        normalMinutes: snapshot.normalMinutes,
        overtimeMinutes: snapshot.overtimeMinutes,
        pausedMinutes: snapshot.pausedMinutes,
        totalWorkedMinutes: snapshot.totalWorkedMinutes,
        expectedMinutes: snapshot.expectedMinutes,
        normalHourlyRateEur: snapshot.normalHourlyRateEur,
        overtimeHourlyRateEur: snapshot.overtimeHourlyRateEur,
        normalPayEur: snapshot.normalPayEur,
        overtimePayEur: snapshot.overtimePayEur,
        totalPayEur: snapshot.totalPayEur,
        incompleteDaysCount: snapshot.incompleteDaysCount,
        verifiedEntriesCount: snapshot.verifiedEntriesCount,
        totalEntriesCount: snapshot.totalEntriesCount,
        integrityValid: snapshot.integrityValid,
        calculationHash: snapshot.calculationHash,
        calculatedAtIso: snapshot.calculatedAtIso,
        calculatedByUid: snapshot.calculatedByUid,
        adminUids,
        createdAt: existingData?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: targetStatus === 'FECHADO' ? 'ESPELHO_PONTO_FECHADO' : 'ESPELHO_PONTO_ATUALIZADO',
        targetCollection: 'timesheets',
        targetId: snapshot.timesheetId,
        summary:
          `Espelho ${snapshot.periodLabel} de ${snapshot.employeeName} (${formatMinutesAsHoursPT(snapshot.totalWorkedMinutes)}, ${formatCurrencyEUR(snapshot.totalPayEur)}) guardado como ${snapshot.status}.`.slice(
            0,
            290
          ),
        adminUids,
      });

      setActionSuccess(
        targetStatus === 'FECHADO'
          ? tx(
              'Espelho de {name} ({period}) fechado com validação server-side.',
              'Timesheet for {name} ({period}) closed with server-side validation.',
              { name: snapshot.employeeName, period: snapshot.periodLabel }
            )
          : tx(
              'Espelho de {name} ({period}) atualizado com validação server-side.',
              'Timesheet for {name} ({period}) updated with server-side validation.',
              { name: snapshot.employeeName, period: snapshot.periodLabel }
            )
      );
      await loadPersistedRecords();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tx('Erro ao guardar espelho de ponto calculado.', 'Error saving calculated timesheet.')
      );
    } finally {
      setBusyEmployeeUid(null);
    }
  };

  const detailBreakdowns = useMemo(() => {
    if (!detailTarget || !calculation) return [];
    return calculation.dailyBreakdowns.filter((d) => d.employeeUid === detailTarget.employeeUid);
  }, [calculation, detailTarget]);

  const formatTimesheetStatus = (status: TimesheetRecord['status']) => {
    switch (status) {
      case 'ABERTO':
        return tx('ABERTO', 'OPEN');
      case 'FECHADO':
        return tx('FECHADO', 'CLOSED');
      case 'ASSINADO':
        return tx('ASSINADO', 'SIGNED');
      default:
        return status;
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={tx('Espelhos de ponto', 'Timesheets')}
        subtitle={tx(
          'Processamento server-side de entradas, pausas e saídas sobre registos imutáveis com fecho mensal.',
          'Server-side processing of clock-ins, breaks, and clock-outs on immutable entries with monthly closing.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              aria-label={tx('Mês do espelho', 'Timesheet month')}
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={calculating || !company}
              onClick={() => void calculatePeriod()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {calculating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              <span>
                {calculating
                  ? tx('A calcular...', 'Calculating...')
                  : tx('Recalcular jornadas', 'Recalculate shifts')}
              </span>
            </button>
          </div>
        }
      />

      {actionError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {calculation && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Clock className="h-4 w-4 text-indigo-600" />
                <span>
                  {tx('Horas normais ({period})', 'Regular hours ({period})', {
                    period: calculation.periodLabel,
                  })}
                </span>
              </div>
              <p className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                {formatMinutesAsHoursPT(calculation.totalNormalMinutes)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {formatCurrencyEUR(calculation.totalNormalPayEur, language)} (
                {formatCurrencyEUR(calculation.normalHourlyRateEur, language)}/h)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <FileSpreadsheet className="h-4 w-4 text-amber-600" />
                <span>
                  {tx('Horas extras ({period})', 'Overtime hours ({period})', {
                    period: calculation.periodLabel,
                  })}
                </span>
              </div>
              <p className="mt-2 text-xl font-bold text-amber-700 tabular-nums">
                {formatMinutesAsHoursPT(calculation.totalOvertimeMinutes)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {formatCurrencyEUR(calculation.totalOvertimePayEur, language)} (
                {formatCurrencyEUR(calculation.overtimeHourlyRateEur, language)}/h)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Coffee className="h-4 w-4 text-sky-600" />
                <span>{tx('Pausas e total trabalhado', 'Breaks & total worked')}</span>
              </div>
              <p className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                {formatMinutesAsHoursPT(calculation.totalWorkedMinutes)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {tx('Pausas:', 'Breaks:')} {formatMinutesAsHoursPT(calculation.totalPausedMinutes)}{' '}
                ·{' '}
                {tx('{count} registo(s) diário(s)', '{count} daily record(s)', {
                  count: calculation.totalDaysCount,
                })}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Euro className="h-4 w-4 text-emerald-600" />
                <span>{tx('Valor total apurado', 'Total calculated amount')}</span>
              </div>
              <p className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
                {formatCurrencyEUR(calculation.totalPayEur, language)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {tx(
                  '{verified}/{total} registos verificados',
                  '{verified}/{total} verified entries',
                  {
                    verified: calculation.validation.verifiedEntriesCount,
                    total: calculation.validation.totalEntriesCount,
                  }
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span className="font-semibold text-slate-800">
                {tx('Motor de cálculo validado no servidor', 'Server-validated calculation engine')}
              </span>
              <span>
                · {tx('Fuso horário', 'Timezone')} <code className="font-mono">Europe/Lisbon</code>{' '}
                ·{' '}
                {tx('Tolerância {min} min', 'Tolerance {min} min', {
                  min: calculation.toleranceMinutes,
                })}
              </span>
            </div>
            {calculation.validation.calculationHash && (
              <span className="font-mono text-[11px] text-slate-500">
                {tx('Assinatura:', 'Signature:')}{' '}
                {calculation.validation.calculationHash.slice(0, 18)}...
              </span>
            )}
          </div>

          {calculation.workplaceSummaries.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-5 py-3.5">
                <h2 className="text-sm font-bold text-slate-900">
                  {tx('Resumo de horas por obra ({period})', 'Hours summary by site ({period})', {
                    period: periodLabel,
                  })}
                </h2>
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                {calculation.workplaceSummaries.map((wp) => (
                  <div
                    key={wp.workplaceId ?? wp.workplaceName}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                  >
                    <p className="truncate font-bold text-slate-900">{wp.workplaceName}</p>
                    <p className="mt-1 font-mono font-bold text-indigo-700 tabular-nums">
                      {formatMinutesAsHoursPT(wp.totalMinutes)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {wp.employeesCount} {tx('colab.', 'emp.')} · {wp.segmentsCount}{' '}
                      {tx('seg.', 'segs.')} · {formatCurrencyEUR(wp.totalPayEur, language)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Tabela de apuramento mensal por funcionário */}
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            {tx(
              'Apuramento mensal por colaborador ({period})',
              'Monthly summary by employee ({period})',
              {
                period: periodLabel,
              }
            )}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {tx(
              'Consolide o cálculo validado ou feche o período mensal para bloquear alterações.',
              'Consolidate the validated calculation or close the monthly period to lock edits.'
            )}
          </p>
        </div>

        {calculating && !calculation ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A processar jornadas da empresa...', 'Processing company shifts...')}</span>
          </div>
        ) : employeeRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <FileSpreadsheet className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx(
                'Sem colaboradores com conta associada para apurar',
                'No employees with linked accounts to calculate'
              )}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {tx(
                'Assim que os colaboradores tiverem conta vinculada ou marcações no período {period}, os totais aparecerão aqui.',
                'Once employees have linked accounts or entries in {period}, totals will appear here.',
                { period: periodLabel }
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">
                    {tx('Colaborador / Horário', 'Employee / Schedule')}
                  </th>
                  <th className="px-4 py-3">{tx('Dias', 'Days')}</th>
                  <th className="px-4 py-3">{tx('Pausas', 'Breaks')}</th>
                  <th className="px-4 py-3">{tx('H. Normais', 'Regular')}</th>
                  <th className="px-4 py-3">{tx('H. Extras', 'Overtime')}</th>
                  <th className="px-4 py-3">{tx('Total Trab.', 'Total Worked')}</th>
                  <th className="px-4 py-3">{tx('Total EUR', 'Total EUR')}</th>
                  <th className="px-4 py-3">{tx('Estado', 'Status')}</th>
                  <th className="px-4 py-3 text-right">{tx('Ações', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employeeRows.map((row) => {
                  const isBusy = busyEmployeeUid === row.employeeUid;
                  const isSigned = row.persisted?.status === 'ASSINADO';
                  const isClosed = row.persisted?.status === 'FECHADO';

                  return (
                    <tr key={row.employeeUid}>
                      <td className="px-4 py-3.5">
                        <p className="text-sm font-semibold text-slate-900">{row.employeeName}</p>
                        <p className="text-[11px] text-slate-500">{row.scheduleName}</p>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-700 tabular-nums">
                        {row.daysWorked}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 tabular-nums">
                        {formatMinutesAsHoursPT(row.pausedMinutes)}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-900 tabular-nums">
                        {formatMinutesAsHoursPT(row.normalMinutes)}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-amber-700 tabular-nums">
                        {formatMinutesAsHoursPT(row.overtimeMinutes)}
                      </td>
                      <td className="px-4 py-3.5 font-bold text-slate-900 tabular-nums">
                        {formatMinutesAsHoursPT(row.totalMinutes)}
                      </td>
                      <td className="px-4 py-3.5 font-bold text-emerald-700 tabular-nums">
                        {formatCurrencyEUR(row.totalPayEur, language)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex w-fit items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                              isSigned
                                ? 'bg-emerald-100 text-emerald-800'
                                : isClosed
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : row.persisted
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {row.persisted
                              ? formatTimesheetStatus(row.persisted.status)
                              : tx('NÃO GUARDADO', 'UNSAVED')}
                          </span>
                          {row.incompleteDaysCount > 0 && (
                            <span className="text-[10px] font-semibold text-amber-700">
                              {tx('{count} turno(s) em aberto', '{count} open shift(s)', {
                                count: row.incompleteDaysCount,
                              })}
                            </span>
                          )}
                          {row.integrityMismatchCount > 0 && (
                            <span className="text-[10px] font-semibold text-rose-700">
                              {tx('{count} hash divergente', '{count} hash mismatch(es)', {
                                count: row.integrityMismatchCount,
                              })}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setDetailTarget({
                                employeeUid: row.employeeUid,
                                employeeName: row.employeeName,
                              })
                            }
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{tx('Detalhe', 'Details')}</span>
                          </button>

                          {!isSigned && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePersistTimesheet(row.employeeUid, 'ABERTO')
                                }
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <FileCheck2 className="h-3.5 w-3.5" />
                                )}
                                <span>{tx('Guardar', 'Save')}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePersistTimesheet(row.employeeUid, 'FECHADO')
                                }
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                              >
                                <Lock className="h-3.5 w-3.5" />
                                <span>
                                  {isClosed
                                    ? tx('Atualizar fecho', 'Update close')
                                    : tx('Fechar', 'Close')}
                                </span>
                              </button>
                            </>
                          )}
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

      {/* Histórico de espelhos guardados no Firestore */}
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            {tx('Espelhos mensais guardados ({count})', 'Saved monthly timesheets ({count})', {
              count: timesheets.length,
            })}
          </h3>
        </div>
        {loadingTimesheets ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar espelhos de ponto...', 'Loading timesheets...')}</span>
          </div>
        ) : timesheets.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            {tx(
              'Ainda não foram guardados espelhos mensais nesta empresa.',
              'No monthly timesheets saved in this company yet.'
            )}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tx('Funcionário', 'Employee')}</th>
                  <th className="px-4 py-3">{tx('Período', 'Period')}</th>
                  <th className="px-4 py-3">{tx('H. Normais', 'Regular')}</th>
                  <th className="px-4 py-3">{tx('H. Extras', 'Overtime')}</th>
                  <th className="px-4 py-3">{tx('Total EUR', 'Total EUR')}</th>
                  <th className="px-4 py-3">{tx('Estado', 'Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {timesheets.map((ts) => (
                  <tr key={ts.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{ts.employeeName}</td>
                    <td className="px-4 py-3 text-slate-600 tabular-nums">{ts.periodLabel}</td>
                    <td className="px-4 py-3 text-slate-700 tabular-nums">
                      {typeof ts.normalMinutes === 'number'
                        ? formatMinutesAsHoursPT(ts.normalMinutes)
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-amber-700 tabular-nums">
                      {typeof ts.overtimeMinutes === 'number'
                        ? formatMinutesAsHoursPT(ts.overtimeMinutes)
                        : '-'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-emerald-700 tabular-nums">
                      {typeof ts.totalPayEur === 'number'
                        ? formatCurrencyEUR(ts.totalPayEur, language)
                        : '-'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-indigo-700">
                      {formatTimesheetStatus(ts.status)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de detalhe diário por colaborador */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white pb-safe-modal shadow-2xl sm:rounded-2xl sm:pb-0">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {tx('Detalhe diário — {name}', 'Daily breakdown — {name}', {
                    name: detailTarget.employeeName,
                  })}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Período {period} · E = Entrada · IP/FP = Pausa · TR = Transferência · S = Saída',
                    'Period {period} · E = Clock in · IP/FP = Break · TR = Transfer · S = Clock out',
                    { period: periodLabel }
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                aria-label={tx('Fechar detalhe', 'Close details')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-5">
              {detailBreakdowns.length === 0 ? (
                <p className="text-sm text-slate-500">
                  {tx(
                    'Este colaborador não tem marcações registadas em {period}.',
                    'This employee has no entries recorded in {period}.',
                    { period: periodLabel }
                  )}
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50 font-semibold text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">{tx('Data', 'Date')}</th>
                      <th className="px-3 py-2.5">{tx('Obra(s)', 'Site(s)')}</th>
                      <th className="px-3 py-2.5">{tx('Marcações', 'Entries')}</th>
                      <th className="px-3 py-2.5">{tx('Pausa', 'Break')}</th>
                      <th className="px-3 py-2.5">{tx('Normais', 'Regular')}</th>
                      <th className="px-3 py-2.5">{tx('Extras', 'Overtime')}</th>
                      <th className="px-3 py-2.5">{tx('Total', 'Total')}</th>
                      <th className="px-3 py-2.5">{tx('Valor (Hist.)', 'Pay (Hist.)')}</th>
                      <th className="px-3 py-2.5">{tx('Observações', 'Notes')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailBreakdowns.map((day) => (
                      <tr key={day.dateKey}>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-slate-900 tabular-nums">
                            {day.dateDisplayPT} ({day.weekdayCode})
                          </p>
                          <p className="text-[11px] text-slate-500">{day.scheduleRuleLabel}</p>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{day.workplacesLabel}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700">
                          {day.punchesSummary}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                          {formatMinutesAsHoursPT(day.pausedMinutes)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900 tabular-nums">
                          {formatMinutesAsHoursPT(day.normalMinutes)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-amber-700 tabular-nums">
                          {formatMinutesAsHoursPT(day.overtimeMinutes)}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-900 tabular-nums">
                          {formatMinutesAsHoursPT(day.totalMinutes)}
                        </td>
                        <td className="px-3 py-2.5 text-emerald-700 tabular-nums">
                          <p className="font-semibold">
                            {formatCurrencyEUR(day.totalPayEur, language)}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {formatCurrencyEUR(day.appliedNormalHourlyRateEur, language)}/h
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          {day.warnings.length > 0 ? (
                            <ul className="space-y-0.5 text-[11px] text-amber-700">
                              {day.warnings.map((w) => (
                                <li key={w}>• {w}</li>
                              ))}
                            </ul>
                          ) : day.lateMinutes > 0 ? (
                            <span className="text-[11px] text-amber-700">
                              {tx('Atraso: {min} min', 'Delay: {min} min', {
                                min: day.lateMinutes,
                              })}
                            </span>
                          ) : (
                            <span className="text-[11px] text-emerald-700">
                              {tx('Regular', 'Regular')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
