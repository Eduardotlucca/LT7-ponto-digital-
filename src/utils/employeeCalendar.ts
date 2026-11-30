import { OccurrenceRecord, TimeEntryRecord } from '../types/domain';

const JS_DAY_TO_PT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];
const DEFAULT_WORK_DAYS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX'];

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_NAMES_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export type CalendarDayStatusKind = 'HAS_PUNCHES' | 'JUSTIFIED' | 'MISSING' | 'REST_OR_FUTURE';

export interface EmployeeCalendarDayCell {
  dayNumber: number;
  dateKey: string; // YYYY-MM-DD (device local date)
  dateDisplayPT: string; // DD/MM/YYYY
  weekdayCode: string; // SEG..DOM
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
  isScheduledWorkDay: boolean;
  entries: TimeEntryRecord[];
  occurrences: OccurrenceRecord[];
  hasPunches: boolean;
  hasIncompleteShift: boolean;
  isMissingPunch: boolean;
  hasJustification: boolean;
  showAsterisk: boolean;
  statusKind: CalendarDayStatusKind;
}

export interface EmployeeMonthCalendar {
  year: number;
  month: number; // 1..12
  monthKey: string; // YYYY-MM
  monthLabelPT: string; // e.g. "Novembro de 2026"
  monthLabelEN: string; // e.g. "November 2026"
  leadingEmptyCells: number; // Monday = 0 .. Sunday = 6
  trailingEmptyCells: number;
  days: EmployeeCalendarDayCell[];
  daysWithPunchesCount: number;
  totalPunchesCount: number;
  asteriskDaysCount: number;
}

export function getDeviceDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDeviceMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  return { year, month };
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return getDeviceMonthKey();
  const shifted = new Date(parsed.year, parsed.month - 1 + deltaMonths, 1);
  return getDeviceMonthKey(shifted);
}

export function formatDeviceTime24PT(iso: string, locale: string = 'pt-PT'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function normalizeOccurrenceDateKey(dateLabel: string): string | null {
  const trimmed = dateLabel.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const ptMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (ptMatch) {
    return `${ptMatch[3]}-${ptMatch[2]}-${ptMatch[1]}`;
  }
  return null;
}

function hasOpenOrIncompleteEntries(entries: TimeEntryRecord[]): boolean {
  if (entries.length === 0) return false;
  const lastType = entries[entries.length - 1]?.type;
  return lastType !== 'SAIDA';
}

export function buildEmployeeMonthCalendar(params: {
  monthKey: string;
  todayDateKey: string;
  entries: TimeEntryRecord[];
  occurrences: OccurrenceRecord[];
  workDays?: string[] | null;
}): EmployeeMonthCalendar {
  const parsed = parseMonthKey(params.monthKey) ?? {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
  };
  const { year, month } = parsed;
  const activeWorkDays = new Set(
    params.workDays && params.workDays.length > 0 ? params.workDays : DEFAULT_WORK_DAYS
  );

  const entriesByDate = new Map<string, TimeEntryRecord[]>();
  for (const entry of params.entries) {
    const dt = new Date(entry.recordedAtIso);
    if (Number.isNaN(dt.getTime())) continue;
    const dk = getDeviceDateKey(dt);
    const list = entriesByDate.get(dk);
    if (list) {
      list.push(entry);
    } else {
      entriesByDate.set(dk, [entry]);
    }
  }
  for (const list of entriesByDate.values()) {
    list.sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso));
  }

  const occurrencesByDate = new Map<string, OccurrenceRecord[]>();
  for (const occ of params.occurrences) {
    const dk = normalizeOccurrenceDateKey(occ.dateLabel);
    if (!dk) continue;
    const list = occurrencesByDate.get(dk);
    if (list) {
      list.push(occ);
    } else {
      occurrencesByDate.set(dk, [occ]);
    }
  }

  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDayJs = new Date(year, month - 1, 1).getDay(); // 0=Sun..6=Sat
  const leadingEmptyCells = (firstDayJs + 6) % 7; // Monday-first offset (0..6)

  const days: EmployeeCalendarDayCell[] = [];
  let daysWithPunchesCount = 0;
  let totalPunchesCount = 0;
  let asteriskDaysCount = 0;

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
    const localDate = new Date(year, month - 1, dayNum);
    const dateKey = getDeviceDateKey(localDate);
    const dateDisplayPT = `${String(dayNum).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
    const weekdayCode = JS_DAY_TO_PT[localDate.getDay()] ?? 'SEG';

    const isToday = dateKey === params.todayDateKey;
    const isPast = dateKey < params.todayDateKey;
    const isFuture = dateKey > params.todayDateKey;
    const isScheduledWorkDay = activeWorkDays.has(weekdayCode);

    const dayEntries = entriesByDate.get(dateKey) ?? [];
    const dayOccurrences = occurrencesByDate.get(dateKey) ?? [];

    const hasPunches = dayEntries.length > 0;
    const hasJustification = dayOccurrences.length > 0;
    const hasIncompleteShift = isPast && hasOpenOrIncompleteEntries(dayEntries);
    const isMissingPunch = isPast && isScheduledWorkDay && !hasPunches;
    const showAsterisk = isMissingPunch || hasJustification || hasIncompleteShift;

    let statusKind: CalendarDayStatusKind = 'REST_OR_FUTURE';
    if (hasJustification && !hasPunches) {
      statusKind = 'JUSTIFIED';
    } else if (hasPunches) {
      statusKind = 'HAS_PUNCHES';
    } else if (isMissingPunch) {
      statusKind = 'MISSING';
    }

    if (hasPunches) {
      daysWithPunchesCount += 1;
      totalPunchesCount += dayEntries.length;
    }
    if (showAsterisk) {
      asteriskDaysCount += 1;
    }

    days.push({
      dayNumber: dayNum,
      dateKey,
      dateDisplayPT,
      weekdayCode,
      isToday,
      isPast,
      isFuture,
      isScheduledWorkDay,
      entries: dayEntries,
      occurrences: dayOccurrences,
      hasPunches,
      hasIncompleteShift,
      isMissingPunch,
      hasJustification,
      showAsterisk,
      statusKind,
    });
  }

  const totalCells = leadingEmptyCells + days.length;
  const trailingEmptyCells = (7 - (totalCells % 7)) % 7;

  return {
    year,
    month,
    monthKey: `${year}-${String(month).padStart(2, '0')}`,
    monthLabelPT: `${MONTH_NAMES_PT[month - 1] ?? ''} de ${year}`,
    monthLabelEN: `${MONTH_NAMES_EN[month - 1] ?? ''} ${year}`,
    leadingEmptyCells,
    trailingEmptyCells,
    days,
    daysWithPunchesCount,
    totalPunchesCount,
    asteriskDaysCount,
  };
}
