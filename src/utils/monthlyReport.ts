import {
  CompanyRecord,
  EmployeeRecord,
  ScheduleRecord,
  TimeEntryRecord,
  WorkplaceRecord,
} from '../types/domain';
import { formatTime24PT } from './formatters';

export interface MonthlyDailyBreakdown {
  dateKey: string;
  dateDisplayPT: string;
  employeeUid: string;
  employeeName: string;
  punchesSummary: string;
  normalMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  normalPayEur: number;
  overtimePayEur: number;
  totalPayEur: number;
  incompleteShift: boolean;
}

export interface MonthlyEmployeeSummary {
  employeeUid: string;
  employeeName: string;
  jobTitle: string;
  workplaceName: string;
  scheduleName: string;
  daysWorked: number;
  normalMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  normalPayEur: number;
  overtimePayEur: number;
  totalPayEur: number;
}

export interface MonthlyReportData {
  companyName: string;
  companyNif: string;
  periodLabel: string;
  generatedAtPT: string;
  normalHourlyRateEur: number;
  overtimeHourlyRateEur: number;
  totalDaysCount: number;
  totalNormalMinutes: number;
  totalOvertimeMinutes: number;
  totalWorkedMinutes: number;
  totalNormalPayEur: number;
  totalOvertimePayEur: number;
  totalPayEur: number;
  employeeSummaries: MonthlyEmployeeSummary[];
  dailyBreakdowns: MonthlyDailyBreakdown[];
}

const LISBON_TIMEZONE = 'Europe/Lisbon';

function roundEur(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMinutesAsHoursPT(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${String(hours).padStart(2, '0')}h${String(mins).padStart(2, '0')}`;
}

export function getCurrentLisbonMonthInputValue(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LISBON_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

export function monthInputToPeriodLabel(monthInput: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthInput.trim());
  if (!match) {
    return new Intl.DateTimeFormat('pt-PT', {
      timeZone: LISBON_TIMEZONE,
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
  }
  return `${match[2]}/${match[1]}`;
}

function getLisbonParts(iso: string): {
  dateKey: string;
  dateDisplayPT: string;
  periodLabel: string;
  timeHHMM: string;
} | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LISBON_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  const hour = parts.find((p) => p.type === 'hour')?.value;
  const minute = parts.find((p) => p.type === 'minute')?.value;
  if (!year || !month || !day || !hour || !minute) return null;

  return {
    dateKey: `${year}-${month}-${day}`,
    dateDisplayPT: `${day}/${month}/${year}`,
    periodLabel: `${month}/${year}`,
    timeHHMM: `${hour}:${minute}`,
  };
}

function computeDayWorkedMinutes(sortedEntries: TimeEntryRecord[]): {
  workedMinutes: number;
  incompleteShift: boolean;
} {
  let workStartMs: number | null = null;
  let pauseStartMs: number | null = null;
  let workedMs = 0;

  for (const entry of sortedEntries) {
    const ts = new Date(entry.recordedAtIso).getTime();
    if (Number.isNaN(ts)) continue;

    if (entry.type === 'ENTRADA') {
      if (workStartMs === null) {
        workStartMs = ts;
        pauseStartMs = null;
      }
    } else if (entry.type === 'PAUSA_INICIO') {
      if (workStartMs !== null && pauseStartMs === null) {
        workedMs += Math.max(0, ts - workStartMs);
        workStartMs = null;
        pauseStartMs = ts;
      }
    } else if (entry.type === 'PAUSA_FIM') {
      pauseStartMs = null;
      if (workStartMs === null) {
        workStartMs = ts;
      }
    } else if (entry.type === 'SAIDA') {
      if (workStartMs !== null) {
        workedMs += Math.max(0, ts - workStartMs);
        workStartMs = null;
      }
      pauseStartMs = null;
    }
  }

  return {
    workedMinutes: Math.round(workedMs / 60000),
    incompleteShift: workStartMs !== null || pauseStartMs !== null,
  };
}

export function buildMonthlyReportData(params: {
  company: CompanyRecord;
  periodLabel: string;
  entries: TimeEntryRecord[];
  employees: EmployeeRecord[];
  schedules: ScheduleRecord[];
  workplaces: WorkplaceRecord[];
  filterEmployeeUid?: string | null;
}): MonthlyReportData {
  const {
    company,
    periodLabel,
    entries,
    employees,
    schedules,
    workplaces,
    filterEmployeeUid = null,
  } = params;

  const normalHourlyRateEur =
    typeof company.normalHourlyRateEur === 'number' ? company.normalHourlyRateEur : 8.5;
  const overtimeHourlyRateEur =
    typeof company.overtimeHourlyRateEur === 'number' ? company.overtimeHourlyRateEur : 12.75;

  const scheduleMap = new Map(schedules.map((s) => [s.id, s]));
  const workplaceMap = new Map(workplaces.map((w) => [w.id, w]));
  const employeeByUid = new Map<string, EmployeeRecord>();
  for (const emp of employees) {
    if (emp.uid) {
      employeeByUid.set(emp.uid, emp);
    }
  }

  // Agrupar marcações do mês pedido por funcionário e dia civil (Europe/Lisbon)
  const dayBuckets = new Map<
    string,
    {
      employeeUid: string;
      employeeName: string;
      dateKey: string;
      dateDisplayPT: string;
      entries: TimeEntryRecord[];
    }
  >();

  for (const entry of entries) {
    if (entry.companyId !== company.id) continue;
    if (filterEmployeeUid && entry.employeeUid !== filterEmployeeUid) continue;
    const parts = getLisbonParts(entry.recordedAtIso);
    if (!parts || parts.periodLabel !== periodLabel) continue;

    const bucketKey = `${entry.employeeUid}::${parts.dateKey}`;
    const existing = dayBuckets.get(bucketKey);
    if (existing) {
      existing.entries.push(entry);
    } else {
      dayBuckets.set(bucketKey, {
        employeeUid: entry.employeeUid,
        employeeName: entry.employeeName,
        dateKey: parts.dateKey,
        dateDisplayPT: parts.dateDisplayPT,
        entries: [entry],
      });
    }
  }

  const dailyBreakdowns: MonthlyDailyBreakdown[] = [];
  const summaryByUid = new Map<string, MonthlyEmployeeSummary>();

  const ensureSummary = (uid: string, fallbackName: string): MonthlyEmployeeSummary => {
    const existing = summaryByUid.get(uid);
    if (existing) return existing;

    const emp = employeeByUid.get(uid);
    const sched = emp?.scheduleId ? scheduleMap.get(emp.scheduleId) : undefined;
    const wp = emp?.workplaceId ? workplaceMap.get(emp.workplaceId) : undefined;

    const created: MonthlyEmployeeSummary = {
      employeeUid: uid,
      employeeName: emp?.fullName || fallbackName,
      jobTitle: emp?.jobTitle?.trim() || '-',
      workplaceName: wp?.name || 'Sem obra fixa',
      scheduleName: sched ? `${sched.name} (${sched.startTime}-${sched.endTime})` : 'Padrao 8h/dia',
      daysWorked: 0,
      normalMinutes: 0,
      overtimeMinutes: 0,
      totalMinutes: 0,
      normalPayEur: 0,
      overtimePayEur: 0,
      totalPayEur: 0,
    };
    summaryByUid.set(uid, created);
    return created;
  };

  for (const bucket of dayBuckets.values()) {
    const sorted = [...bucket.entries].sort((a, b) =>
      a.recordedAtIso.localeCompare(b.recordedAtIso)
    );
    const emp = employeeByUid.get(bucket.employeeUid);
    const sched = emp?.scheduleId ? scheduleMap.get(emp.scheduleId) : undefined;
    const expectedDailyMinutes = sched?.dailyMinutes ?? 480;

    const { workedMinutes, incompleteShift } = computeDayWorkedMinutes(sorted);
    const normalMinutes = Math.min(workedMinutes, expectedDailyMinutes);
    const overtimeMinutes = Math.max(0, workedMinutes - expectedDailyMinutes);

    const normalPayEur = roundEur((normalMinutes / 60) * normalHourlyRateEur);
    const overtimePayEur = roundEur((overtimeMinutes / 60) * overtimeHourlyRateEur);
    const totalPayEur = roundEur(normalPayEur + overtimePayEur);

    const punchesSummary = sorted
      .map((item) => {
        const prefix =
          item.type === 'ENTRADA'
            ? 'E'
            : item.type === 'PAUSA_INICIO'
              ? 'IP'
              : item.type === 'PAUSA_FIM'
                ? 'FP'
                : 'S';
        return `${prefix} ${formatTime24PT(item.recordedAtIso)}`;
      })
      .join(' | ');

    dailyBreakdowns.push({
      dateKey: bucket.dateKey,
      dateDisplayPT: bucket.dateDisplayPT,
      employeeUid: bucket.employeeUid,
      employeeName: emp?.fullName || bucket.employeeName,
      punchesSummary,
      normalMinutes,
      overtimeMinutes,
      totalMinutes: workedMinutes,
      normalPayEur,
      overtimePayEur,
      totalPayEur,
      incompleteShift,
    });

    const empSummary = ensureSummary(bucket.employeeUid, bucket.employeeName);
    empSummary.daysWorked += 1;
    empSummary.normalMinutes += normalMinutes;
    empSummary.overtimeMinutes += overtimeMinutes;
    empSummary.totalMinutes += workedMinutes;
  }

  // Incluir funcionário filtrado mesmo que ainda não tenha registos no mês
  if (filterEmployeeUid && !summaryByUid.has(filterEmployeeUid)) {
    const emp = employeeByUid.get(filterEmployeeUid);
    if (emp) {
      ensureSummary(emp.uid, emp.fullName);
    }
  }

  for (const summary of summaryByUid.values()) {
    summary.normalPayEur = roundEur((summary.normalMinutes / 60) * normalHourlyRateEur);
    summary.overtimePayEur = roundEur((summary.overtimeMinutes / 60) * overtimeHourlyRateEur);
    summary.totalPayEur = roundEur(summary.normalPayEur + summary.overtimePayEur);
  }

  const employeeSummaries = Array.from(summaryByUid.values()).sort((a, b) =>
    a.employeeName.localeCompare(b.employeeName, 'pt-PT')
  );

  dailyBreakdowns.sort((a, b) => {
    const byDate = a.dateKey.localeCompare(b.dateKey);
    if (byDate !== 0) return byDate;
    return a.employeeName.localeCompare(b.employeeName, 'pt-PT');
  });

  const totalNormalMinutes = employeeSummaries.reduce((acc, s) => acc + s.normalMinutes, 0);
  const totalOvertimeMinutes = employeeSummaries.reduce((acc, s) => acc + s.overtimeMinutes, 0);
  const totalWorkedMinutes = employeeSummaries.reduce((acc, s) => acc + s.totalMinutes, 0);
  const totalNormalPayEur = roundEur(
    employeeSummaries.reduce((acc, s) => acc + s.normalPayEur, 0)
  );
  const totalOvertimePayEur = roundEur(
    employeeSummaries.reduce((acc, s) => acc + s.overtimePayEur, 0)
  );
  const totalPayEur = roundEur(totalNormalPayEur + totalOvertimePayEur);

  const now = new Date();
  const datePart = new Intl.DateTimeFormat('pt-PT', {
    timeZone: LISBON_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);
  const timePart = new Intl.DateTimeFormat('pt-PT', {
    timeZone: LISBON_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  return {
    companyName: company.name,
    companyNif: company.nif,
    periodLabel,
    generatedAtPT: `${datePart} ${timePart}`,
    normalHourlyRateEur,
    overtimeHourlyRateEur,
    totalDaysCount: dailyBreakdowns.length,
    totalNormalMinutes,
    totalOvertimeMinutes,
    totalWorkedMinutes,
    totalNormalPayEur,
    totalOvertimePayEur,
    totalPayEur,
    employeeSummaries,
    dailyBreakdowns,
  };
}
