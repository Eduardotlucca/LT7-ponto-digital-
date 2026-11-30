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
import { useLanguage } from '../../contexts/LanguageContext';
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
  const { language, tx } = useLanguage();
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
          : tx(
              'Não foi possível validar o apuramento mensal no servidor.',
              'Could not validate the monthly calculation on the server.'
            )
      );
      setMonthlySummary(null);
    } finally {
      setCalculating(false);
    }
  }, [company, profile?.companyId, profile?.uid, selectedMonth, tx]);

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
        title={tx('Minhas horas', 'My hours')}
        subtitle={tx(
          'Motor de cálculo de jornada validado no servidor sobre os seus registos imutáveis.',
          'Server-validated workday calculation engine based on your immutable records.'
        )}
        actions={
          <input
            type="month"
            aria-label={tx('Mês de apuramento', 'Calculation month')}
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
          <span>
            {tx(
              'A processar jornada mensal no servidor...',
              'Processing monthly schedule on the server...'
            )}
          </span>
        </div>
      ) : (
        monthlySummary && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Clock className="h-4 w-4 text-indigo-600" />
                  <span>
                    {tx('Horas normais ({{period}})', 'Regular hours ({{period}})', {
                      period: monthlySummary.periodLabel,
                    })}
                  </span>
                </div>
                <p className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                  {formatMinutesAsHoursPT(monthlySummary.totalNormalMinutes)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {formatCurrencyEUR(monthlySummary.totalNormalPayEur, language)} (
                  {formatCurrencyEUR(monthlySummary.normalHourlyRateEur, language)}/h)
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <BarChart3 className="h-4 w-4 text-amber-600" />
                  <span>
                    {tx('Horas extras ({{period}})', 'Overtime hours ({{period}})', {
                      period: monthlySummary.periodLabel,
                    })}
                  </span>
                </div>
                <p className="mt-2 text-xl font-bold text-amber-700 tabular-nums">
                  {formatMinutesAsHoursPT(monthlySummary.totalOvertimeMinutes)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {formatCurrencyEUR(monthlySummary.totalOvertimePayEur, language)} (
                  {formatCurrencyEUR(monthlySummary.overtimeHourlyRateEur, language)}/h)
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Coffee className="h-4 w-4 text-sky-600" />
                  <span>{tx('Jornada e pausas', 'Hours & breaks')}</span>
                </div>
                <p className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                  {formatMinutesAsHoursPT(monthlySummary.totalWorkedMinutes)}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {tx(
                    'Pausas: {{paused}} · {{days}} dia(s)',
                    'Breaks: {{paused}} · {{days}} day(s)',
                    {
                      paused: formatMinutesAsHoursPT(monthlySummary.totalPausedMinutes),
                      days: monthlySummary.totalDaysCount,
                    }
                  )}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Euro className="h-4 w-4 text-emerald-600" />
                  <span>{tx('Total apurado', 'Total calculated')}</span>
                </div>
                <p className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
                  {formatCurrencyEUR(monthlySummary.totalPayEur, language)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {employeeSummary?.scheduleName ?? tx('Padrão 8h/dia', 'Standard 8h/day')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span className="font-semibold text-slate-800">
                  {tx('Validação server-side ativa', 'Server-side validation active')}
                </span>
                <span>
                  {tx(
                    '· {{total}} marcação(ões) analisada(s) · {{verified}} verificada(s) por hash',
                    '· {{total}} punch(es) analyzed · {{verified}} hash-verified',
                    {
                      total: monthlySummary.validation.totalEntriesCount,
                      verified: monthlySummary.validation.verifiedEntriesCount,
                    }
                  )}
                </span>
              </div>
              {monthlySummary.validation.incompleteDaysCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 font-semibold text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {tx('{{count}} dia(s) com turno em aberto', '{{count}} day(s) with open shift', {
                    count: monthlySummary.validation.incompleteDaysCount,
                  })}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {tx('Jornadas do período consistentes', 'Period shifts consistent')}
                </span>
              )}
            </div>

            {employeeSummary && employeeSummary.workplaceBreakdowns.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white">
                <div className="border-b border-slate-100 px-5 py-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    {tx(
                      'Horas trabalhadas por obra ({{period}})',
                      'Hours worked by site ({{period}})',
                      {
                        period: monthlySummary.periodLabel,
                      }
                    )}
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
                        {tx('Total:', 'Total:')}{' '}
                        <strong className="text-slate-900">
                          {formatMinutesAsHoursPT(wp.totalMinutes)}
                        </strong>{' '}
                        · {tx('{{days}} dia(s)', '{{days}} day(s)', { days: wp.daysCount })}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {tx('Normais:', 'Regular:')} {formatMinutesAsHoursPT(wp.normalMinutes)} ·{' '}
                        {tx('Extras:', 'Overtime:')} {formatMinutesAsHoursPT(wp.overtimeMinutes)} ·{' '}
                        {formatCurrencyEUR(wp.totalPayEur, language)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-5 py-4">
                <h3 className="text-sm font-bold text-slate-900">
                  {tx('Apuramento diário ({{period}})', 'Daily breakdown ({{period}})', {
                    period: monthlySummary.periodLabel,
                  })}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {tx(
                    'E = Entrada · IP = Início intervalo · FP = Fim intervalo · TR = Transferência · S = Saída',
                    'E = Clock In · IP = Break Start · FP = Break End · TR = Site Transfer · S = Clock Out'
                  )}
                </p>
              </div>

              {monthlySummary.dailyBreakdowns.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">
                  {tx(
                    'Sem marcações registadas neste mês civil.',
                    'No punches recorded in this calendar month.'
                  )}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50/80 font-semibold text-slate-500">
                      <tr>
                        <th className="px-4 py-3">{tx('Data', 'Date')}</th>
                        <th className="px-4 py-3">{tx('Obra(s)', 'Site(s)')}</th>
                        <th className="px-4 py-3">{tx('Marcações', 'Punches')}</th>
                        <th className="px-4 py-3">{tx('Pausa', 'Break')}</th>
                        <th className="px-4 py-3">{tx('Normais', 'Regular')}</th>
                        <th className="px-4 py-3">{tx('Extras', 'Overtime')}</th>
                        <th className="px-4 py-3">{tx('Total', 'Total')}</th>
                        <th className="px-4 py-3">{tx('Valor', 'Amount')}</th>
                        <th className="px-4 py-3">{tx('Estado', 'Status')}</th>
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
                            <p>{formatCurrencyEUR(day.totalPayEur, language)}</p>
                            <p className="text-[10px] font-normal text-slate-500">
                              {formatCurrencyEUR(day.appliedNormalHourlyRateEur, language)}/h
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            {day.incompleteShift || day.warnings.length > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
                                {day.incompleteShift
                                  ? tx('Em aberto', 'Open')
                                  : tx('Alerta', 'Alert')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                                {tx('Validado', 'Validated')}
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
            {tx('Registos imutáveis recentes ({{count}})', 'Recent immutable entries ({{count}})', {
              count: entries.length,
            })}
          </h3>
        </div>
        {loadingEntries ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar registos...', 'Loading entries...')}</span>
          </div>
        ) : entries.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">
            {tx('Sem marcações registadas até ao momento.', 'No time entries recorded so far.')}
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {entries.slice(0, 15).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between px-5 py-3.5">
                <span className="text-sm font-medium text-slate-800">
                  {formatTimeEntryLabel(entry.type, language)}
                </span>
                <span className="font-mono text-xs text-slate-600 tabular-nums">
                  {formatDateTimePT(entry.recordedAtIso, language)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
