import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Clock, Euro, Loader2 } from 'lucide-react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import {
  EmployeeRecord,
  OperationType,
  ScheduleRecord,
  TimeEntryRecord,
  WorkplaceRecord,
} from '../../types/domain';
import {
  formatCurrencyEUR,
  formatDateTimePT,
  formatTimeEntryLabel,
} from '../../utils/formatters';
import {
  buildMonthlyReportData,
  formatMinutesAsHoursPT,
  getCurrentLisbonMonthInputValue,
  monthInputToPeriodLabel,
} from '../../utils/monthlyReport';

export function MyHoursPage() {
  const { profile, company } = useAuth();
  const [entries, setEntries] = useState<TimeEntryRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentLisbonMonthInputValue);
  const [loading, setLoading] = useState(true);

  const loadHoursData = useCallback(async () => {
    if (!profile?.uid || !profile.companyId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [entriesSnap, empSnap] = await Promise.all([
        getDocs(query(collection(db, 'timeEntries'), where('employeeUid', '==', profile.uid))),
        getDocs(query(collection(db, 'employees'), where('uid', '==', profile.uid))),
      ]);

      const entryList = entriesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter((item) => item.companyId === profile.companyId)
        .sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));
      setEntries(entryList);

      const empList = empSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
        .filter((item) => item.companyId === profile.companyId);
      setEmployees(empList);

      const currentEmp = empList[0];
      const loadedSchedules: ScheduleRecord[] = [];
      const loadedWorkplaces: WorkplaceRecord[] = [];

      if (currentEmp?.scheduleId) {
        const schedDoc = await getDoc(doc(db, 'schedules', currentEmp.scheduleId));
        if (schedDoc.exists()) {
          loadedSchedules.push({ id: schedDoc.id, ...schedDoc.data() } as ScheduleRecord);
        }
      }
      if (currentEmp?.workplaceId) {
        const wpDoc = await getDoc(doc(db, 'workplaces', currentEmp.workplaceId));
        if (wpDoc.exists()) {
          loadedWorkplaces.push({ id: wpDoc.id, ...wpDoc.data() } as WorkplaceRecord);
        }
      }
      setSchedules(loadedSchedules);
      setWorkplaces(loadedWorkplaces);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.uid]);

  useEffect(() => {
    void loadHoursData();
  }, [loadHoursData]);

  const monthlySummary = useMemo(() => {
    if (!company || !profile) return null;
    const periodLabel = monthInputToPeriodLabel(selectedMonth);
    return buildMonthlyReportData({
      company,
      periodLabel,
      entries,
      employees,
      schedules,
      workplaces,
      filterEmployeeUid: profile.uid,
    });
  }, [company, employees, entries, profile, schedules, selectedMonth, workplaces]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Minhas horas"
        subtitle="Apuramento mensal de horas normais, horas extras e valores definidos pela empresa."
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

      {monthlySummary && (
        <div className="grid gap-4 sm:grid-cols-3">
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
              <Euro className="h-4 w-4 text-emerald-600" />
              <span>Total apurado</span>
            </div>
            <p className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
              {formatCurrencyEUR(monthlySummary.totalPayEur)}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {monthlySummary.totalDaysCount} dia(s) com registo no mês
            </p>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            Marcações recentes ({entries.length})
          </h3>
        </div>
        {loading ? (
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
