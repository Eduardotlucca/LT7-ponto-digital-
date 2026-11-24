export type WorkdayEntryType =
  'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'TRANSFERENCIA_OBRA' | 'SAIDA';

export interface WorkdayCompanyInput {
  id: string;
  name: string;
  nif: string;
  toleranceMinutes?: number;
  normalHourlyRateEur?: number;
  overtimeHourlyRateEur?: number;
}

export interface WorkdayEmployeeInput {
  id: string;
  companyId: string;
  uid: string;
  fullName: string;
  jobTitle?: string;
  employeeGroup?: string;
  workplaceId?: string | null;
  workplaceIds?: string[];
  normalHourlyRateEur?: number | null;
  overtimeHourlyRateEur?: number | null;
  rateEffectiveFrom?: string | null;
  scheduleId?: string | null;
  status: 'ATIVO' | 'INATIVO' | string;
}

export interface WorkdayScheduleInput {
  id: string;
  companyId: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  dailyMinutes: number;
  workDays: string[];
  active: boolean;
}

export interface WorkdayWorkplaceInput {
  id: string;
  companyId: string;
  name: string;
}

export interface WorkdayCompensationRateInput {
  id: string;
  companyId: string;
  employeeUid: string;
  normalHourlyRateEur: number;
  overtimeHourlyRateEur: number;
  effectiveFromDate: string; // YYYY-MM-DD
  createdAtIso?: string;
}

export interface WorkdayTimeEntryInput {
  id: string;
  companyId: string;
  employeeUid: string;
  employeeName: string;
  type: WorkdayEntryType;
  recordedAtIso: string;
  timezone?: string;
  source?: string;
  gpsStatus?: string;
  gpsCapturedAtIso?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  workplaceId?: string | null;
  workplaceName?: string | null;
  previousWorkplaceId?: string | null;
  previousWorkplaceName?: string | null;
  distanceMeters?: number | null;
  geofenceStatus?: string | null;
  verificationMethod?: string | null;
  biometricCredentialId?: string | null;
  integrityHash?: string;
}

export type EntryIntegrityResult = 'VERIFIED' | 'LEGACY_UNVERIFIED' | 'MISMATCH';

export interface DayWorkSegment {
  workplaceId: string | null;
  workplaceName: string;
  startIso: string;
  endIso: string;
  startTimeHHMM: string;
  endTimeHHMM: string;
  minutes: number;
  normalMinutes: number;
  overtimeMinutes: number;
  normalPayEur: number;
  overtimePayEur: number;
  totalPayEur: number;
}

export interface EmployeeWorkplaceBreakdown {
  workplaceId: string | null;
  workplaceName: string;
  daysCount: number;
  segmentsCount: number;
  normalMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  totalPayEur: number;
}

export interface MonthlyWorkplaceSummary {
  workplaceId: string | null;
  workplaceName: string;
  employeesCount: number;
  segmentsCount: number;
  transfersInCount: number;
  normalMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  totalPayEur: number;
}

export interface MonthlyDailyBreakdown {
  dateKey: string;
  dateDisplayPT: string;
  weekdayCode: string;
  employeeUid: string;
  employeeName: string;
  scheduleRuleLabel: string;
  isScheduledWorkDay: boolean;
  punchesSummary: string;
  entriesCount: number;
  transfersCount: number;
  workplacesLabel: string;
  segments: DayWorkSegment[];
  expectedMinutes: number;
  pausedMinutes: number;
  expectedBreakMinutes: number;
  normalMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  balanceMinutes: number;
  lateMinutes: number;
  appliedNormalHourlyRateEur: number;
  appliedOvertimeHourlyRateEur: number;
  normalPayEur: number;
  overtimePayEur: number;
  totalPayEur: number;
  incompleteShift: boolean;
  warnings: string[];
  verifiedEntriesCount: number;
  integrityMismatchCount: number;
}

export interface MonthlyEmployeeSummary {
  employeeUid: string;
  employeeName: string;
  jobTitle: string;
  employeeGroup: string;
  workplaceName: string;
  assignedWorkplaceNames: string[];
  scheduleName: string;
  scheduleSource: 'ATRIBUIDO' | 'PADRAO_EMPRESA';
  currentNormalHourlyRateEur: number;
  currentOvertimeHourlyRateEur: number;
  daysWorked: number;
  transfersCount: number;
  incompleteDaysCount: number;
  anomalousDaysCount: number;
  monthlyScheduledTargetMinutes: number;
  expectedMinutes: number;
  pausedMinutes: number;
  normalMinutes: number;
  overtimeMinutes: number;
  totalMinutes: number;
  balanceMinutes: number;
  normalPayEur: number;
  overtimePayEur: number;
  totalPayEur: number;
  workplaceBreakdowns: EmployeeWorkplaceBreakdown[];
  totalEntriesCount: number;
  verifiedEntriesCount: number;
  integrityMismatchCount: number;
}

export interface WorkdayValidationSummary {
  validatedByServer: boolean;
  totalEntriesCount: number;
  verifiedEntriesCount: number;
  legacyEntriesCount: number;
  integrityMismatchCount: number;
  incompleteDaysCount: number;
  sequenceWarningsCount: number;
  calculatedAtIso: string;
  calculationHash?: string;
}

export interface MonthlyReportData {
  companyId: string;
  companyName: string;
  companyNif: string;
  periodLabel: string;
  filterWorkplaceId?: string | null;
  generatedAtPT: string;
  toleranceMinutes: number;
  normalHourlyRateEur: number;
  overtimeHourlyRateEur: number;
  totalDaysCount: number;
  totalTransfersCount: number;
  totalExpectedMinutes: number;
  totalPausedMinutes: number;
  totalNormalMinutes: number;
  totalOvertimeMinutes: number;
  totalWorkedMinutes: number;
  totalNormalPayEur: number;
  totalOvertimePayEur: number;
  totalPayEur: number;
  employeeSummaries: MonthlyEmployeeSummary[];
  workplaceSummaries: MonthlyWorkplaceSummary[];
  dailyBreakdowns: MonthlyDailyBreakdown[];
  validation: WorkdayValidationSummary;
}

const LISBON_TIMEZONE = 'Europe/Lisbon';
const DEFAULT_WORK_DAYS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX'];

const WEEKDAY_EN_TO_PT: Record<string, string> = {
  Sun: 'DOM',
  Mon: 'SEG',
  Tue: 'TER',
  Wed: 'QUA',
  Thu: 'QUI',
  Fri: 'SEX',
  Sat: 'SAB',
};

const JS_DAY_TO_PT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];

export function roundEur(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMinutesAsHoursPT(totalMinutes: number): string {
  const sign = totalMinutes < 0 ? '-' : '';
  const safe = Math.abs(Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${sign}${String(hours).padStart(2, '0')}h${String(mins).padStart(2, '0')}`;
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

export function getCurrentLisbonDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LISBON_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function normalizePeriodToMMYYYY(rawPeriod: string): {
  periodLabel: string;
  monthInput: string;
  year: number;
  month: number;
} | null {
  const trimmed = rawPeriod.trim();
  let match = /^(\d{2})\/(\d{4})$/.exec(trimmed);
  if (match) {
    const month = Number(match[1]);
    const year = Number(match[2]);
    if (month >= 1 && month <= 12 && year >= 2020 && year <= 2100) {
      return {
        periodLabel: `${match[1]}/${match[2]}`,
        monthInput: `${match[2]}-${match[1]}`,
        year,
        month,
      };
    }
    return null;
  }

  match = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month >= 1 && month <= 12 && year >= 2020 && year <= 2100) {
      return {
        periodLabel: `${match[2]}/${match[1]}`,
        monthInput: `${match[1]}-${match[2]}`,
        year,
        month,
      };
    }
  }

  return null;
}

export function monthInputToPeriodLabel(monthInput: string): string {
  const normalized = normalizePeriodToMMYYYY(monthInput);
  if (normalized) return normalized.periodLabel;
  return new Intl.DateTimeFormat('pt-PT', {
    timeZone: LISBON_TIMEZONE,
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());
}

function getLisbonParts(iso: string): {
  dateKey: string;
  dateDisplayPT: string;
  periodLabel: string;
  timeHHMM: string;
  weekdayCode: string;
  minutesOfDay: number;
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
    weekday: 'short',
    hour12: false,
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  const hourRaw = parts.find((p) => p.type === 'hour')?.value;
  const minute = parts.find((p) => p.type === 'minute')?.value;
  const weekdayShort = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';

  if (!year || !month || !day || !hourRaw || !minute) return null;

  const hourNum = Number(hourRaw) === 24 ? 0 : Number(hourRaw);
  const minNum = Number(minute);
  const hourStr = String(hourNum).padStart(2, '0');

  return {
    dateKey: `${year}-${month}-${day}`,
    dateDisplayPT: `${day}/${month}/${year}`,
    periodLabel: `${month}/${year}`,
    timeHHMM: `${hourStr}:${minute}`,
    weekdayCode: WEEKDAY_EN_TO_PT[weekdayShort] ?? 'SEG',
    minutesOfDay: hourNum * 60 + minNum,
  };
}

function parseHHMMToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [hh, mm] = hhmm.split(':').map(Number);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function countScheduledTargetMinutesInMonth(
  year: number,
  month: number,
  workDays: string[],
  dailyMinutes: number
): number {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const activeSet = new Set(workDays.length > 0 ? workDays : DEFAULT_WORK_DAYS);
  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dayOfWeek = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    const code = JS_DAY_TO_PT[dayOfWeek];
    if (activeSet.has(code)) count += 1;
  }
  return count * dailyMinutes;
}

function formatTime24PTLocal(iso: string): string {
  const parsed = getLisbonParts(iso);
  return parsed ? parsed.timeHHMM : '--:--';
}

function resolveEmployeePrimaryWorkplace(
  emp: WorkdayEmployeeInput | undefined,
  workplaceMap: Map<string, WorkdayWorkplaceInput>
): { workplaceId: string | null; workplaceName: string } {
  const rawIds = [
    ...(Array.isArray(emp?.workplaceIds) ? emp.workplaceIds : []),
    ...(emp?.workplaceId ? [emp.workplaceId] : []),
  ].filter(Boolean);

  if (rawIds.length === 0) {
    return { workplaceId: null, workplaceName: 'Sem obra fixa' };
  }

  const firstId = rawIds[0];
  const firstWp = workplaceMap.get(firstId);
  return {
    workplaceId: firstId,
    workplaceName: firstWp?.name ?? 'Obra atribuída',
  };
}

function resolveWorkplaceIdentityForEntry(
  entry: WorkdayTimeEntryInput,
  emp: WorkdayEmployeeInput | undefined,
  workplaceMap: Map<string, WorkdayWorkplaceInput>,
  fallback: { workplaceId: string | null; workplaceName: string }
): { workplaceId: string | null; workplaceName: string } {
  if (entry.workplaceId) {
    const wp = workplaceMap.get(entry.workplaceId);
    return {
      workplaceId: entry.workplaceId,
      workplaceName: entry.workplaceName?.trim() || wp?.name || 'Obra registada',
    };
  }
  if (entry.workplaceName?.trim()) {
    return {
      workplaceId: null,
      workplaceName: entry.workplaceName.trim(),
    };
  }
  if (fallback.workplaceId || fallback.workplaceName !== 'Sem obra fixa') {
    return fallback;
  }
  return resolveEmployeePrimaryWorkplace(emp, workplaceMap);
}

/**
 * Resolve a remuneração horária aplicável numa data específica (YYYY-MM-DD),
 * garantindo que alterações futuras nunca alteram retroativamente períodos anteriores.
 */
export function resolveEffectiveHourlyRatesForDate(params: {
  dateKey: string;
  employee?: WorkdayEmployeeInput;
  employeeRateHistory: WorkdayCompensationRateInput[];
  companyNormalRate: number;
  companyOvertimeRate: number;
}): { normalHourlyRateEur: number; overtimeHourlyRateEur: number } {
  const { dateKey, employee, employeeRateHistory, companyNormalRate, companyOvertimeRate } = params;

  let matched: WorkdayCompensationRateInput | null = null;
  for (const record of employeeRateHistory) {
    if (!record.effectiveFromDate || record.effectiveFromDate > dateKey) continue;
    if (!matched) {
      matched = record;
      continue;
    }
    const dateCmp = record.effectiveFromDate.localeCompare(matched.effectiveFromDate);
    if (dateCmp > 0) {
      matched = record;
    } else if (dateCmp === 0) {
      const createdA = record.createdAtIso ?? '';
      const createdB = matched.createdAtIso ?? '';
      if (createdA.localeCompare(createdB) >= 0) {
        matched = record;
      }
    }
  }

  if (matched) {
    return {
      normalHourlyRateEur: matched.normalHourlyRateEur,
      overtimeHourlyRateEur: matched.overtimeHourlyRateEur,
    };
  }

  const empRateAllowedOnDate =
    !employee?.rateEffectiveFrom || employee.rateEffectiveFrom <= dateKey;
  if (
    empRateAllowedOnDate &&
    (typeof employee?.normalHourlyRateEur === 'number' ||
      typeof employee?.overtimeHourlyRateEur === 'number')
  ) {
    return {
      normalHourlyRateEur:
        typeof employee?.normalHourlyRateEur === 'number'
          ? employee.normalHourlyRateEur
          : companyNormalRate,
      overtimeHourlyRateEur:
        typeof employee?.overtimeHourlyRateEur === 'number'
          ? employee.overtimeHourlyRateEur
          : companyOvertimeRate,
    };
  }

  return {
    normalHourlyRateEur: companyNormalRate,
    overtimeHourlyRateEur: companyOvertimeRate,
  };
}

interface RawSegment {
  workplaceId: string | null;
  workplaceName: string;
  startIso: string;
  endIso: string;
  minutes: number;
}

function processDayEntries(
  sortedEntries: WorkdayTimeEntryInput[],
  emp: WorkdayEmployeeInput | undefined,
  workplaceMap: Map<string, WorkdayWorkplaceInput>
): {
  workedMinutes: number;
  pausedMinutes: number;
  transfersCount: number;
  incompleteShift: boolean;
  firstEntradaMinutesOfDay: number | null;
  rawSegments: RawSegment[];
  warnings: string[];
} {
  let workStartMs: number | null = null;
  let workStartIso: string | null = null;
  let pauseStartMs: number | null = null;
  let activeWp = resolveEmployeePrimaryWorkplace(emp, workplaceMap);
  let workedMs = 0;
  let pausedMs = 0;
  let transfersCount = 0;
  let firstEntradaMinutesOfDay: number | null = null;
  let prevTs: number | null = null;
  const rawSegments: RawSegment[] = [];
  const warnings: string[] = [];

  const closeActiveSegment = (endMs: number, endIso: string) => {
    if (workStartMs === null || workStartIso === null) return;
    const durationMs = Math.max(0, endMs - workStartMs);
    workedMs += durationMs;
    rawSegments.push({
      workplaceId: activeWp.workplaceId,
      workplaceName: activeWp.workplaceName,
      startIso: workStartIso,
      endIso,
      minutes: Math.round(durationMs / 60000),
    });
    workStartMs = null;
    workStartIso = null;
  };

  for (const entry of sortedEntries) {
    const ts = new Date(entry.recordedAtIso).getTime();
    if (Number.isNaN(ts)) continue;

    if (prevTs !== null && ts - prevTs < 60_000) {
      warnings.push('Marcações consecutivas com intervalo inferior a 1 minuto.');
    }
    prevTs = ts;

    if (entry.type === 'ENTRADA') {
      if (workStartMs === null && pauseStartMs === null) {
        activeWp = resolveWorkplaceIdentityForEntry(entry, emp, workplaceMap, activeWp);
        workStartMs = ts;
        workStartIso = entry.recordedAtIso;
        if (firstEntradaMinutesOfDay === null) {
          const lp = getLisbonParts(entry.recordedAtIso);
          firstEntradaMinutesOfDay = lp ? lp.minutesOfDay : null;
        }
      } else {
        warnings.push('Entrada duplicada detetada com turno ainda em aberto.');
      }
    } else if (entry.type === 'TRANSFERENCIA_OBRA') {
      transfersCount += 1;
      const nextWp = resolveWorkplaceIdentityForEntry(entry, emp, workplaceMap, activeWp);
      if (workStartMs !== null) {
        // Fecha segmento na obra anterior preservando todos os horários anteriores e abre segmento na nova obra
        closeActiveSegment(ts, entry.recordedAtIso);
        activeWp = nextWp;
        workStartMs = ts;
        workStartIso = entry.recordedAtIso;
      } else if (pauseStartMs !== null) {
        warnings.push('Transferência de obra registada durante o intervalo.');
        activeWp = nextWp;
      } else {
        warnings.push('Transferência de obra registada sem turno ativo.');
        activeWp = nextWp;
        workStartMs = ts;
        workStartIso = entry.recordedAtIso;
      }
    } else if (entry.type === 'PAUSA_INICIO') {
      if (workStartMs !== null && pauseStartMs === null) {
        closeActiveSegment(ts, entry.recordedAtIso);
        pauseStartMs = ts;
      } else {
        warnings.push('Início de intervalo fora de sequência (sem turno ativo).');
      }
    } else if (entry.type === 'PAUSA_FIM') {
      if (pauseStartMs !== null) {
        pausedMs += Math.max(0, ts - pauseStartMs);
        pauseStartMs = null;
        if (entry.workplaceId || entry.workplaceName) {
          activeWp = resolveWorkplaceIdentityForEntry(entry, emp, workplaceMap, activeWp);
        }
        workStartMs = ts;
        workStartIso = entry.recordedAtIso;
      } else {
        warnings.push('Fim de intervalo sem início de pausa registado.');
        if (workStartMs === null) {
          activeWp = resolveWorkplaceIdentityForEntry(entry, emp, workplaceMap, activeWp);
          workStartMs = ts;
          workStartIso = entry.recordedAtIso;
        }
      }
    } else if (entry.type === 'SAIDA') {
      if (workStartMs !== null) {
        closeActiveSegment(ts, entry.recordedAtIso);
      } else if (pauseStartMs !== null) {
        pausedMs += Math.max(0, ts - pauseStartMs);
        pauseStartMs = null;
        warnings.push('Saída registada durante o intervalo sem fim de pausa.');
      } else {
        warnings.push('Saída registada sem entrada correspondente.');
      }
    }
  }

  if (workStartMs !== null) {
    warnings.push('Turno diário em aberto (falta registo de saída).');
  } else if (pauseStartMs !== null) {
    warnings.push('Intervalo em aberto (falta fim de intervalo e saída).');
  }

  return {
    workedMinutes: Math.round(workedMs / 60000),
    pausedMinutes: Math.round(pausedMs / 60000),
    transfersCount,
    incompleteShift: workStartMs !== null || pauseStartMs !== null,
    firstEntradaMinutesOfDay,
    rawSegments,
    warnings: Array.from(new Set(warnings)),
  };
}

export function computeMonthlyWorkdayReport(params: {
  company: WorkdayCompanyInput;
  periodLabel: string;
  entries: WorkdayTimeEntryInput[];
  employees: WorkdayEmployeeInput[];
  schedules: WorkdayScheduleInput[];
  workplaces: WorkdayWorkplaceInput[];
  compensationRates?: WorkdayCompensationRateInput[];
  filterEmployeeUid?: string | null;
  filterWorkplaceId?: string | null;
  validatedByServer?: boolean;
  verifyEntryIntegrity?: (entry: WorkdayTimeEntryInput) => EntryIntegrityResult;
}): MonthlyReportData {
  const {
    company,
    periodLabel: rawPeriod,
    entries,
    employees,
    schedules,
    workplaces,
    compensationRates = [],
    filterEmployeeUid = null,
    filterWorkplaceId = null,
    validatedByServer = false,
    verifyEntryIntegrity,
  } = params;

  const normalizedPeriod = normalizePeriodToMMYYYY(rawPeriod);
  const periodLabel = normalizedPeriod?.periodLabel ?? rawPeriod;
  const periodYear = normalizedPeriod?.year ?? new Date().getUTCFullYear();
  const periodMonth = normalizedPeriod?.month ?? new Date().getUTCMonth() + 1;

  const companyNormalRate =
    typeof company.normalHourlyRateEur === 'number' && company.normalHourlyRateEur >= 0
      ? company.normalHourlyRateEur
      : 8.5;
  const companyOvertimeRate =
    typeof company.overtimeHourlyRateEur === 'number' && company.overtimeHourlyRateEur >= 0
      ? company.overtimeHourlyRateEur
      : 12.75;
  const toleranceMinutes =
    typeof company.toleranceMinutes === 'number' && company.toleranceMinutes >= 0
      ? company.toleranceMinutes
      : 10;

  const scheduleMap = new Map(schedules.map((s) => [s.id, s]));
  const workplaceMap = new Map(workplaces.map((w) => [w.id, w]));
  const employeeByUid = new Map<string, WorkdayEmployeeInput>();
  for (const emp of employees) {
    if (emp.uid && emp.companyId === company.id) {
      employeeByUid.set(emp.uid, emp);
    }
  }

  const ratesByEmployeeUid = new Map<string, WorkdayCompensationRateInput[]>();
  for (const rate of compensationRates) {
    if (rate.companyId !== company.id) continue;
    const list = ratesByEmployeeUid.get(rate.employeeUid) ?? [];
    list.push(rate);
    ratesByEmployeeUid.set(rate.employeeUid, list);
  }

  // Deduplicar registos imutáveis por id caso existam duplicados em cache
  const uniqueEntriesById = new Map<string, WorkdayTimeEntryInput>();
  for (const entry of entries) {
    if (!entry || entry.companyId !== company.id) continue;
    if (filterEmployeeUid && entry.employeeUid !== filterEmployeeUid) continue;
    uniqueEntriesById.set(entry.id, entry);
  }

  const dayBuckets = new Map<
    string,
    {
      employeeUid: string;
      employeeName: string;
      dateKey: string;
      dateDisplayPT: string;
      weekdayCode: string;
      entries: WorkdayTimeEntryInput[];
    }
  >();

  let totalEntriesCount = 0;
  let verifiedEntriesCount = 0;
  let legacyEntriesCount = 0;
  let integrityMismatchCount = 0;
  const entryIntegrityMap = new Map<string, EntryIntegrityResult>();

  for (const entry of uniqueEntriesById.values()) {
    const parts = getLisbonParts(entry.recordedAtIso);
    if (!parts || parts.periodLabel !== periodLabel) continue;

    totalEntriesCount += 1;
    const integrityResult: EntryIntegrityResult = verifyEntryIntegrity
      ? verifyEntryIntegrity(entry)
      : entry.integrityHash
        ? 'LEGACY_UNVERIFIED'
        : 'MISMATCH';
    entryIntegrityMap.set(entry.id, integrityResult);
    if (integrityResult === 'VERIFIED') verifiedEntriesCount += 1;
    else if (integrityResult === 'LEGACY_UNVERIFIED') legacyEntriesCount += 1;
    else integrityMismatchCount += 1;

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
        weekdayCode: parts.weekdayCode,
        entries: [entry],
      });
    }
  }

  const dailyBreakdowns: MonthlyDailyBreakdown[] = [];
  const summaryByUid = new Map<string, MonthlyEmployeeSummary>();
  const empWpAccumulator = new Map<
    string,
    Map<
      string,
      {
        workplaceId: string | null;
        workplaceName: string;
        daysSet: Set<string>;
        segmentsCount: number;
        normalMinutes: number;
        overtimeMinutes: number;
        totalMinutes: number;
        totalPayEur: number;
      }
    >
  >();
  const globalWpAccumulator = new Map<
    string,
    {
      workplaceId: string | null;
      workplaceName: string;
      employeesSet: Set<string>;
      segmentsCount: number;
      transfersInCount: number;
      normalMinutes: number;
      overtimeMinutes: number;
      totalMinutes: number;
      totalPayEur: number;
    }
  >();

  const todayLisbonKey = getCurrentLisbonDateKey();

  const ensureSummary = (uid: string, fallbackName: string): MonthlyEmployeeSummary => {
    const existing = summaryByUid.get(uid);
    if (existing) return existing;

    const emp = employeeByUid.get(uid);
    const rawSched = emp?.scheduleId ? scheduleMap.get(emp.scheduleId) : undefined;
    const activeSched = rawSched && rawSched.active ? rawSched : undefined;

    const assignedIds = Array.from(
      new Set([
        ...(Array.isArray(emp?.workplaceIds) ? emp.workplaceIds : []),
        ...(emp?.workplaceId ? [emp.workplaceId] : []),
      ])
    ).filter(Boolean);
    const assignedNames = assignedIds
      .map((id) => workplaceMap.get(id)?.name)
      .filter((name): name is string => Boolean(name));
    const workplaceLabel =
      assignedNames.length === 0
        ? 'Sem obra fixa'
        : assignedNames.length === 1
          ? assignedNames[0]
          : `${assignedNames.length} obras (${assignedNames.slice(0, 2).join(', ')}${assignedNames.length > 2 ? '…' : ''})`;

    const monthlyScheduledTargetMinutes = countScheduledTargetMinutesInMonth(
      periodYear,
      periodMonth,
      activeSched ? activeSched.workDays : DEFAULT_WORK_DAYS,
      activeSched ? activeSched.dailyMinutes : 480
    );

    const currentRates = resolveEffectiveHourlyRatesForDate({
      dateKey: todayLisbonKey,
      employee: emp,
      employeeRateHistory: ratesByEmployeeUid.get(uid) ?? [],
      companyNormalRate,
      companyOvertimeRate,
    });

    const created: MonthlyEmployeeSummary = {
      employeeUid: uid,
      employeeName: emp?.fullName || fallbackName,
      jobTitle: emp?.jobTitle?.trim() || '-',
      employeeGroup: emp?.employeeGroup?.trim() || '',
      workplaceName: workplaceLabel,
      assignedWorkplaceNames: assignedNames,
      scheduleName: activeSched
        ? `${activeSched.name} (${activeSched.startTime}-${activeSched.endTime})`
        : 'Padrão 8h/dia (Seg–Sex)',
      scheduleSource: activeSched ? 'ATRIBUIDO' : 'PADRAO_EMPRESA',
      currentNormalHourlyRateEur: currentRates.normalHourlyRateEur,
      currentOvertimeHourlyRateEur: currentRates.overtimeHourlyRateEur,
      daysWorked: 0,
      transfersCount: 0,
      incompleteDaysCount: 0,
      anomalousDaysCount: 0,
      monthlyScheduledTargetMinutes,
      expectedMinutes: 0,
      pausedMinutes: 0,
      normalMinutes: 0,
      overtimeMinutes: 0,
      totalMinutes: 0,
      balanceMinutes: 0,
      normalPayEur: 0,
      overtimePayEur: 0,
      totalPayEur: 0,
      workplaceBreakdowns: [],
      totalEntriesCount: 0,
      verifiedEntriesCount: 0,
      integrityMismatchCount: 0,
    };
    summaryByUid.set(uid, created);
    return created;
  };

  let sequenceWarningsCount = 0;

  for (const bucket of dayBuckets.values()) {
    const sorted = [...bucket.entries].sort((a, b) => {
      const cmp = a.recordedAtIso.localeCompare(b.recordedAtIso);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });

    const emp = employeeByUid.get(bucket.employeeUid);
    const rawSched = emp?.scheduleId ? scheduleMap.get(emp.scheduleId) : undefined;
    const activeSched = rawSched && rawSched.active ? rawSched : undefined;

    const effectiveWorkDays = activeSched?.workDays?.length
      ? activeSched.workDays
      : DEFAULT_WORK_DAYS;
    const isScheduledWorkDay = effectiveWorkDays.includes(bucket.weekdayCode);
    const expectedDailyMinutes = isScheduledWorkDay ? (activeSched?.dailyMinutes ?? 480) : 0;
    const expectedBreakMinutes = isScheduledWorkDay ? (activeSched?.breakMinutes ?? 60) : 0;
    const scheduleRuleLabel = activeSched
      ? isScheduledWorkDay
        ? `${activeSched.name} (${activeSched.startTime}–${activeSched.endTime})`
        : `Descanso / Extra (${activeSched.name})`
      : isScheduledWorkDay
        ? 'Padrão 8h/dia (Seg–Sex)'
        : 'Fim de semana / Extra';

    const dayCalc = processDayEntries(sorted, emp, workplaceMap);
    const appliedRates = resolveEffectiveHourlyRatesForDate({
      dateKey: bucket.dateKey,
      employee: emp,
      employeeRateHistory: ratesByEmployeeUid.get(bucket.employeeUid) ?? [],
      companyNormalRate,
      companyOvertimeRate,
    });

    // Distribuir quota normal cronologicamente pelos segmentos por obra do dia
    let remainingNormalQuota = expectedDailyMinutes;
    const allSegments: DayWorkSegment[] = dayCalc.rawSegments.map((seg) => {
      const segNormal = Math.min(seg.minutes, Math.max(0, remainingNormalQuota));
      const segOvertime = Math.max(0, seg.minutes - segNormal);
      remainingNormalQuota = Math.max(0, remainingNormalQuota - segNormal);
      const segNormalPay = roundEur((segNormal / 60) * appliedRates.normalHourlyRateEur);
      const segOvertimePay = roundEur((segOvertime / 60) * appliedRates.overtimeHourlyRateEur);
      return {
        workplaceId: seg.workplaceId,
        workplaceName: seg.workplaceName,
        startIso: seg.startIso,
        endIso: seg.endIso,
        startTimeHHMM: formatTime24PTLocal(seg.startIso),
        endTimeHHMM: formatTime24PTLocal(seg.endIso),
        minutes: seg.minutes,
        normalMinutes: segNormal,
        overtimeMinutes: segOvertime,
        normalPayEur: segNormalPay,
        overtimePayEur: segOvertimePay,
        totalPayEur: roundEur(segNormalPay + segOvertimePay),
      };
    });

    // Se houver filtro de obra específico, restringe os segmentos dessa obra
    const relevantSegments = filterWorkplaceId
      ? allSegments.filter((s) => s.workplaceId === filterWorkplaceId)
      : allSegments;

    if (filterWorkplaceId) {
      const hasFilteredEntry = sorted.some((e) => e.workplaceId === filterWorkplaceId);
      if (relevantSegments.length === 0 && !hasFilteredEntry) {
        continue;
      }
    }

    const totalDayMinutes = filterWorkplaceId
      ? relevantSegments.reduce((acc, s) => acc + s.minutes, 0)
      : dayCalc.workedMinutes;
    const normalMinutes = filterWorkplaceId
      ? relevantSegments.reduce((acc, s) => acc + s.normalMinutes, 0)
      : Math.min(dayCalc.workedMinutes, expectedDailyMinutes);
    const overtimeMinutes = filterWorkplaceId
      ? relevantSegments.reduce((acc, s) => acc + s.overtimeMinutes, 0)
      : Math.max(0, dayCalc.workedMinutes - expectedDailyMinutes);
    const balanceMinutes = totalDayMinutes - expectedDailyMinutes;

    const normalPayEur = roundEur((normalMinutes / 60) * appliedRates.normalHourlyRateEur);
    const overtimePayEur = roundEur((overtimeMinutes / 60) * appliedRates.overtimeHourlyRateEur);
    const totalPayEur = roundEur(normalPayEur + overtimePayEur);

    let lateMinutes = 0;
    if (isScheduledWorkDay && activeSched && dayCalc.firstEntradaMinutesOfDay !== null) {
      const schedStart = parseHHMMToMinutes(activeSched.startTime);
      if (schedStart !== null && dayCalc.firstEntradaMinutesOfDay > schedStart + toleranceMinutes) {
        lateMinutes = dayCalc.firstEntradaMinutesOfDay - schedStart;
      }
    }

    let dayVerified = 0;
    let dayMismatch = 0;
    for (const entry of sorted) {
      const status = entryIntegrityMap.get(entry.id);
      if (status === 'VERIFIED') dayVerified += 1;
      else if (status === 'MISMATCH') dayMismatch += 1;
    }

    const warnings = [...dayCalc.warnings];
    if (dayMismatch > 0) {
      warnings.push(`${dayMismatch} registo(s) com assinatura de integridade divergente.`);
    }
    sequenceWarningsCount += warnings.length;

    const punchesSummary = sorted
      .map((item) => {
        const prefix =
          item.type === 'ENTRADA'
            ? 'E'
            : item.type === 'PAUSA_INICIO'
              ? 'IP'
              : item.type === 'PAUSA_FIM'
                ? 'FP'
                : item.type === 'TRANSFERENCIA_OBRA'
                  ? 'TR'
                  : 'S';
        const wpShort =
          item.type === 'TRANSFERENCIA_OBRA' && item.workplaceName ? `→${item.workplaceName}` : '';
        return `${prefix} ${formatTime24PTLocal(item.recordedAtIso)}${wpShort}`;
      })
      .join(' | ');

    const distinctDayWpNames = Array.from(
      new Set(relevantSegments.map((s) => s.workplaceName).filter(Boolean))
    );
    const workplacesLabel =
      distinctDayWpNames.length > 0
        ? distinctDayWpNames.join(' → ')
        : resolveEmployeePrimaryWorkplace(emp, workplaceMap).workplaceName;

    // Acumular horas por obra para este colaborador e para o consolidado da empresa
    let empWpMap = empWpAccumulator.get(bucket.employeeUid);
    if (!empWpMap) {
      empWpMap = new Map();
      empWpAccumulator.set(bucket.employeeUid, empWpMap);
    }

    for (const seg of relevantSegments) {
      const wpKey = seg.workplaceId ?? `name:${seg.workplaceName}`;
      const empWp = empWpMap.get(wpKey);
      if (empWp) {
        empWp.daysSet.add(bucket.dateKey);
        empWp.segmentsCount += 1;
        empWp.normalMinutes += seg.normalMinutes;
        empWp.overtimeMinutes += seg.overtimeMinutes;
        empWp.totalMinutes += seg.minutes;
        empWp.totalPayEur = roundEur(empWp.totalPayEur + seg.totalPayEur);
      } else {
        empWpMap.set(wpKey, {
          workplaceId: seg.workplaceId,
          workplaceName: seg.workplaceName,
          daysSet: new Set([bucket.dateKey]),
          segmentsCount: 1,
          normalMinutes: seg.normalMinutes,
          overtimeMinutes: seg.overtimeMinutes,
          totalMinutes: seg.minutes,
          totalPayEur: seg.totalPayEur,
        });
      }

      const globalWp = globalWpAccumulator.get(wpKey);
      if (globalWp) {
        globalWp.employeesSet.add(bucket.employeeUid);
        globalWp.segmentsCount += 1;
        globalWp.normalMinutes += seg.normalMinutes;
        globalWp.overtimeMinutes += seg.overtimeMinutes;
        globalWp.totalMinutes += seg.minutes;
        globalWp.totalPayEur = roundEur(globalWp.totalPayEur + seg.totalPayEur);
      } else {
        globalWpAccumulator.set(wpKey, {
          workplaceId: seg.workplaceId,
          workplaceName: seg.workplaceName,
          employeesSet: new Set([bucket.employeeUid]),
          segmentsCount: 1,
          transfersInCount: 0,
          normalMinutes: seg.normalMinutes,
          overtimeMinutes: seg.overtimeMinutes,
          totalMinutes: seg.minutes,
          totalPayEur: seg.totalPayEur,
        });
      }
    }

    for (const entry of sorted) {
      if (entry.type === 'TRANSFERENCIA_OBRA') {
        const destWp = resolveWorkplaceIdentityForEntry(
          entry,
          emp,
          workplaceMap,
          resolveEmployeePrimaryWorkplace(emp, workplaceMap)
        );
        if (filterWorkplaceId && destWp.workplaceId !== filterWorkplaceId) continue;
        const wpKey = destWp.workplaceId ?? `name:${destWp.workplaceName}`;
        const existingGlobal = globalWpAccumulator.get(wpKey);
        if (existingGlobal) {
          existingGlobal.transfersInCount += 1;
        } else {
          globalWpAccumulator.set(wpKey, {
            workplaceId: destWp.workplaceId,
            workplaceName: destWp.workplaceName,
            employeesSet: new Set([bucket.employeeUid]),
            segmentsCount: 0,
            transfersInCount: 1,
            normalMinutes: 0,
            overtimeMinutes: 0,
            totalMinutes: 0,
            totalPayEur: 0,
          });
        }
      }
    }

    dailyBreakdowns.push({
      dateKey: bucket.dateKey,
      dateDisplayPT: bucket.dateDisplayPT,
      weekdayCode: bucket.weekdayCode,
      employeeUid: bucket.employeeUid,
      employeeName: emp?.fullName || bucket.employeeName,
      scheduleRuleLabel,
      isScheduledWorkDay,
      punchesSummary,
      entriesCount: sorted.length,
      transfersCount: dayCalc.transfersCount,
      workplacesLabel,
      segments: relevantSegments,
      expectedMinutes: expectedDailyMinutes,
      pausedMinutes: dayCalc.pausedMinutes,
      expectedBreakMinutes,
      normalMinutes,
      overtimeMinutes,
      totalMinutes: totalDayMinutes,
      balanceMinutes,
      lateMinutes,
      appliedNormalHourlyRateEur: appliedRates.normalHourlyRateEur,
      appliedOvertimeHourlyRateEur: appliedRates.overtimeHourlyRateEur,
      normalPayEur,
      overtimePayEur,
      totalPayEur,
      incompleteShift: dayCalc.incompleteShift,
      warnings,
      verifiedEntriesCount: dayVerified,
      integrityMismatchCount: dayMismatch,
    });

    const empSummary = ensureSummary(bucket.employeeUid, bucket.employeeName);
    empSummary.daysWorked += 1;
    empSummary.transfersCount += dayCalc.transfersCount;
    if (dayCalc.incompleteShift) empSummary.incompleteDaysCount += 1;
    if (warnings.length > 0) empSummary.anomalousDaysCount += 1;
    empSummary.expectedMinutes += expectedDailyMinutes;
    empSummary.pausedMinutes += dayCalc.pausedMinutes;
    empSummary.normalMinutes += normalMinutes;
    empSummary.overtimeMinutes += overtimeMinutes;
    empSummary.totalMinutes += totalDayMinutes;
    empSummary.balanceMinutes += balanceMinutes;
    empSummary.normalPayEur = roundEur(empSummary.normalPayEur + normalPayEur);
    empSummary.overtimePayEur = roundEur(empSummary.overtimePayEur + overtimePayEur);
    empSummary.totalPayEur = roundEur(empSummary.normalPayEur + empSummary.overtimePayEur);
    empSummary.totalEntriesCount += sorted.length;
    empSummary.verifiedEntriesCount += dayVerified;
    empSummary.integrityMismatchCount += dayMismatch;
  }

  // Incluir funcionário filtrado mesmo sem marcações no mês
  if (filterEmployeeUid && !summaryByUid.has(filterEmployeeUid)) {
    const emp = employeeByUid.get(filterEmployeeUid);
    if (emp) {
      ensureSummary(emp.uid, emp.fullName);
    }
  }

  for (const summary of summaryByUid.values()) {
    const wpMap = empWpAccumulator.get(summary.employeeUid);
    if (wpMap) {
      summary.workplaceBreakdowns = Array.from(wpMap.values())
        .map((item) => ({
          workplaceId: item.workplaceId,
          workplaceName: item.workplaceName,
          daysCount: item.daysSet.size,
          segmentsCount: item.segmentsCount,
          normalMinutes: item.normalMinutes,
          overtimeMinutes: item.overtimeMinutes,
          totalMinutes: item.totalMinutes,
          totalPayEur: item.totalPayEur,
        }))
        .sort((a, b) => b.totalMinutes - a.totalMinutes);
    }
  }

  const employeeSummaries = Array.from(summaryByUid.values()).sort((a, b) =>
    a.employeeName.localeCompare(b.employeeName, 'pt-PT')
  );

  const workplaceSummaries: MonthlyWorkplaceSummary[] = Array.from(globalWpAccumulator.values())
    .map((item) => ({
      workplaceId: item.workplaceId,
      workplaceName: item.workplaceName,
      employeesCount: item.employeesSet.size,
      segmentsCount: item.segmentsCount,
      transfersInCount: item.transfersInCount,
      normalMinutes: item.normalMinutes,
      overtimeMinutes: item.overtimeMinutes,
      totalMinutes: item.totalMinutes,
      totalPayEur: item.totalPayEur,
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes);

  dailyBreakdowns.sort((a, b) => {
    const byDate = a.dateKey.localeCompare(b.dateKey);
    if (byDate !== 0) return byDate;
    return a.employeeName.localeCompare(b.employeeName, 'pt-PT');
  });

  const totalTransfersCount = dailyBreakdowns.reduce((acc, d) => acc + d.transfersCount, 0);
  const totalExpectedMinutes = employeeSummaries.reduce((acc, s) => acc + s.expectedMinutes, 0);
  const totalPausedMinutes = employeeSummaries.reduce((acc, s) => acc + s.pausedMinutes, 0);
  const totalNormalMinutes = employeeSummaries.reduce((acc, s) => acc + s.normalMinutes, 0);
  const totalOvertimeMinutes = employeeSummaries.reduce((acc, s) => acc + s.overtimeMinutes, 0);
  const totalWorkedMinutes = employeeSummaries.reduce((acc, s) => acc + s.totalMinutes, 0);
  const totalNormalPayEur = roundEur(employeeSummaries.reduce((acc, s) => acc + s.normalPayEur, 0));
  const totalOvertimePayEur = roundEur(
    employeeSummaries.reduce((acc, s) => acc + s.overtimePayEur, 0)
  );
  const totalPayEur = roundEur(totalNormalPayEur + totalOvertimePayEur);
  const incompleteDaysCount = dailyBreakdowns.filter((d) => d.incompleteShift).length;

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
    companyId: company.id,
    companyName: company.name,
    companyNif: company.nif,
    periodLabel,
    filterWorkplaceId: filterWorkplaceId ?? null,
    generatedAtPT: `${datePart} ${timePart}`,
    toleranceMinutes,
    normalHourlyRateEur: companyNormalRate,
    overtimeHourlyRateEur: companyOvertimeRate,
    totalDaysCount: dailyBreakdowns.length,
    totalTransfersCount,
    totalExpectedMinutes,
    totalPausedMinutes,
    totalNormalMinutes,
    totalOvertimeMinutes,
    totalWorkedMinutes,
    totalNormalPayEur,
    totalOvertimePayEur,
    totalPayEur,
    employeeSummaries,
    workplaceSummaries,
    dailyBreakdowns,
    validation: {
      validatedByServer,
      totalEntriesCount,
      verifiedEntriesCount,
      legacyEntriesCount,
      integrityMismatchCount,
      incompleteDaysCount,
      sequenceWarningsCount,
      calculatedAtIso: now.toISOString(),
    },
  };
}
