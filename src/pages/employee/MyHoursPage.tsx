import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Coffee,
  Euro,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { OperationType, TimeEntryRecord } from '../../types/domain';
import { formatCurrencyEUR, formatDateTimePT, formatTimeEntryLabel } from '../../utils/formatters';
import {
  formatMinutesAsHoursPT,
  getCurrentLisbonMonthInputValue,
  monthInputToPeriodLabel,
  MonthlyReportData,
} from '../../utils/monthlyReport';

export function MyHoursPage() {
  const { profile, company } = useAuth();
  const [entries, setEntries] = useState<TimeEntryRecord[]>([]);
  const [monthlySummary, setMonthlySummary] = useState<MonthlyReportData | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentLisbonMonthInputValue);
  const [loadingEntries, setLoadingEntries] = useState(true);
  const [calculating, setCalculating] = useState(true);
  const [calcError, setCalcError] = useState<string | null>(null);

  const loadRecentEntries = useCallback(async () => {
    if (!profile?.uid || !profile.companyId) {
      setLoadingEntries(false);
      return;
    }
    setLoadingEntries(true);
    try {
      const entriesSnap = await getDocs(
        query(collection(db, 'timeEntries'), where('employeeUid', '==', profile.uid))
      );

      const entryList = entriesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter((item) => item.companyId === profile.companyId)
        .sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));
      setEntries(entryList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoadingEntries(false);
    }
  }, [profile?.companyId, profile?.uid]);

  const calculateServerWorkday = useCallback(async () => {
    if (!profile?.uid || !profile.companyId || !company) {
      setCalculating(false);
      return;
    }
    setCalculating(true);
    setCalcError(null);
    try {
      const periodLabel = monthInputToPeriodLabel(selectedMonth);
      const data = await apiRequest<MonthlyReportData>('/api/workday/calculate', {
        method: 'POST',
        body: JSON.stringify({
          companyId: profile.companyId,
          period: periodLabel,
          employeeUid: profile.uid,
        }),
      });
      setMonthlySummary(data);
    } catch (err) {
      setCalcError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar o apuramento mensal no servidor.'
      );
      setMonthlySummary(null);
    } finally {
      setCalculating(false);
    }
  }, [company, profile?.companyId, profile?.uid, selectedMonth]);

  useEffect(() => {
    void loadRecentEntries();
  }, [loadRecentEntries]);

  useEffect(() => {
    void calculateServerWorkday();
  }, [calculateServerWorkday]);

  const employeeSummary = monthlySummary?.employeeSummaries[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Minhas horas"
        subtitle="Motor de cálculo de jornada validado no servidor sobre os seus registos imutáveis."
        actions={
          <input
            type="month"
            aria-label="Mês de apuramento"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500"
          />
        }
      />

      {calcError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{calcError}</span>
        </div>
      )}

      {calculating ? (
        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>A processar jornada mensal no servidor...</span>
        </div>
      ) : (
        monthlySummary && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Clock className="h-4 w-4 text-indigo-600" />
                  <span>Horas normais ({monthlySummary.periodLabel})</span>
                </div>
                <p className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                  {formatMinutesAsHoursPT(monthlySummary.totalNormalMinutes)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {formatCurrencyEUR(monthlySummary.totalNormalPayEur)} (
                  {formatCurrencyEUR(monthlySummary.normalHourlyRateEur)}/h)
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <BarChart3 className="h-4 w-4 text-amber-600" />
                  <span>Horas extras ({monthlySummary.periodLabel})</span>
                </div>
                <p className="mt-2 text-xl font-bold text-amber-700 tabular-nums">
                  {formatMinutesAsHoursPT(monthlySummary.totalOvertimeMinutes)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {formatCurrencyEUR(monthlySummary.totalOvertimePayEur)} (
                  {formatCurrencyEUR(monthlySummary.overtimeHourlyRateEur)}/h)
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Coffee className="h-4 w-4 text-sky-600" />
                  <span>Jornada e pausas</span>
                </div>
                <p className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                  {formatMinutesAsHoursPT(monthlySummary.totalWorkedMinutes)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Pausas: {formatMinutesAsHoursPT(monthlySummary.totalPausedMinutes)} ·{' '}
                  {monthlySummary.totalDaysCount} dia(s)
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Euro className="h-4 w-4 text-emerald-600" />
                  <span>Total apurado</span>
                </div>
                <p className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
                  {formatCurrencyEUR(monthlySummary.totalPayEur)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {employeeSummary?.scheduleName ?? 'Padrão 8h/dia'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span className="font-semibold text-slate-800">Validação server-side ativa</span>
                <span>
                  · {monthlySummary.validation.totalEntriesCount} marcação(ões) analisada(s) ·{' '}
                  {monthlySummary.validation.verifiedEntriesCount} verificada(s) por hash
                </span>
              </div>
              {monthlySummary.validation.incompleteDaysCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 font-semibold text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {monthlySummary.validation.incompleteDaysCount} dia(s) com turno em aberto
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Jornadas do período consistentes
                </span>
              )}
            </div>

            {employeeSummary && employeeSummary.workplaceBreakdowns.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white">
                <div className="border-b border-slate-100 px-5 py-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    Horas trabalhadas por obra ({monthlySummary.periodLabel})
                  </h3>
                </div>
                <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
                  {employeeSummary.workplaceBreakdowns.map((wp) => (
                    <div
                      key={wp.workplaceId ?? wp.workplaceName}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                    >
                      <p className="font-bold text-slate-900">{wp.workplaceName}</p>
                      <p className="mt-1 text-slate-600 tabular-nums">
                        Total:{' '}
                        <strong className="text-slate-900">
                          {formatMinutesAsHoursPT(wp.totalMinutes)}
                        </strong>{' '}
                        · {wp.daysCount} dia(s)
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        Normais: {formatMinutesAsHoursPT(wp.normalMinutes)} · Extras:{' '}
                        {formatMinutesAsHoursPT(wp.overtimeMinutes)} ·{' '}
                        {formatCurrencyEUR(wp.totalPayEur)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-5 py-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Apuramento diário ({monthlySummary.periodLabel})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  E = Entrada · IP = Início intervalo · FP = Fim intervalo · TR = Transferência · S
                  = Saída
                </p>
              </div>

              {monthlySummary.dailyBreakdowns.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">
                  Sem marcações registadas neste mês civil.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50/80 font-semibold text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Data</th>
                        <th className="px-4 py-3">Obra(s)</th>
                        <th className="px-4 py-3">Marcações</th>
                        <th className="px-4 py-3">Pausa</th>
                        <th className="px-4 py-3">Normais</th>
                        <th className="px-4 py-3">Extras</th>
                        <th className="px-4 py-3">Total</th>
                        <th className="px-4 py-3">Valor</th>
                        <th className="px-4 py-3">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthlySummary.dailyBreakdowns.map((day) => (
                        <tr key={`${day.employeeUid}-${day.dateKey}`}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 tabular-nums">
                              {day.dateDisplayPT} ({day.weekdayCode})
                            </p>
                            <p className="text-[11px] text-slate-500">{day.scheduleRuleLabel}</p>
                          </td>
                          <td className="px-4 py-3 text-slate-700">{day.workplacesLabel}</td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                            {day.punchesSummary}
                          </td>
                          <td className="px-4 py-3 text-slate-600 tabular-nums">
                            {formatMinutesAsHoursPT(day.pausedMinutes)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900 tabular-nums">
                            {formatMinutesAsHoursPT(day.normalMinutes)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-amber-700 tabular-nums">
                            {formatMinutesAsHoursPT(day.overtimeMinutes)}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-900 tabular-nums">
                            {formatMinutesAsHoursPT(day.totalMinutes)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-emerald-700 tabular-nums">
                            <p>{formatCurrencyEUR(day.totalPayEur)}</p>
                            <p className="text-[10px] font-normal text-slate-500">
                              {formatCurrencyEUR(day.appliedNormalHourlyRateEur)}/h
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            {day.incompleteShift || day.warnings.length > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
                                {day.incompleteShift ? 'Em aberto' : 'Alerta'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                                Validado
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )
      )}

      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            Registos imutáveis recentes ({entries.length})
          </h3>
        </div>
        {loadingEntries ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar registos...</span>
          </div>
        ) : entries.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">Sem marcações registadas até ao momento.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {entries.slice(0, 15).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between px-5 py-3.5">
                <span className="text-sm font-medium text-slate-800">
                  {formatTimeEntryLabel(entry.type)}
                </span>
                <span className="font-mono text-xs text-slate-600 tabular-nums">
                  {formatDateTimePT(entry.recordedAtIso)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
