import { SupportedLanguage } from '../i18n/translations';
import { ScheduleRecord, TimeEntryType } from '../types/domain';

export const SCHEDULE_PUNCH_TOLERANCE_MINUTES = 15;

const LISBON_TIMEZONE = 'Europe/Lisbon';

const WEEKDAY_EN_TO_PT: Record<string, string> = {
  Sun: 'DOM',
  Mon: 'SEG',
  Tue: 'TER',
  Wed: 'QUA',
  Thu: 'QUI',
  Fri: 'SEX',
  Sat: 'SAB',
};

const WEEKDAY_PT_LABELS: Record<string, string> = {
  DOM: 'Domingo',
  SEG: 'Segunda-feira',
  TER: 'Terça-feira',
  QUA: 'Quarta-feira',
  QUI: 'Quinta-feira',
  SEX: 'Sexta-feira',
  SAB: 'Sábado',
};

const WEEKDAY_EN_LABELS: Record<string, string> = {
  DOM: 'Sunday',
  SEG: 'Monday',
  TER: 'Tuesday',
  QUA: 'Wednesday',
  QUI: 'Thursday',
  SEX: 'Friday',
  SAB: 'Saturday',
};

export interface EffectiveScheduleTemplate {
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  dailyMinutes: number;
  workDays: string[];
  isAssigned: boolean;
}

export interface PunchScheduleCheckResult {
  isOutsideSchedule: boolean;
  reasonCode:
    'WITHIN_SCHEDULE' | 'OUTSIDE_TIME_WINDOW' | 'OUTSIDE_WORKDAY' | 'NO_BREAK_IN_SCHEDULE';
  currentTimeHHMM: string;
  currentWeekdayCode: string;
  expectedTimeHHMM: string | null;
  windowStartHHMM: string | null;
  windowEndHHMM: string | null;
  toleranceMinutes: number;
  differenceMinutes: number | null;
  scheduleName: string;
  message: string;
}

export function resolveEffectiveScheduleTemplate(
  schedule?: ScheduleRecord | null,
  language: SupportedLanguage = 'pt'
): EffectiveScheduleTemplate {
  if (schedule && schedule.active) {
    return {
      name: schedule.name,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      breakMinutes: Math.max(0, Number(schedule.breakMinutes) || 0),
      dailyMinutes: Math.max(0, Number(schedule.dailyMinutes) || 480),
      workDays:
        Array.isArray(schedule.workDays) && schedule.workDays.length > 0
          ? schedule.workDays
          : ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
      isAssigned: true,
    };
  }

  return {
    name: language === 'en' ? 'Standard schedule (8h/day)' : 'Horário padrão (8h/dia)',
    startTime: '09:00',
    endTime: '18:00',
    breakMinutes: 60,
    dailyMinutes: 480,
    workDays: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
    isAssigned: false,
  };
}

export function parseHHMMToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [hh, mm] = hhmm.split(':').map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

export function formatMinutesAsHHMM(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(normalized / 60);
  const mm = normalized % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function getCircularMinutesDifference(aMinutes: number, bMinutes: number): number {
  const normA = ((aMinutes % 1440) + 1440) % 1440;
  const normB = ((bMinutes % 1440) + 1440) % 1440;
  const diff = Math.abs(normA - normB);
  return Math.min(diff, 1440 - diff);
}

export function getExpectedPunchMinutesMap(schedule: EffectiveScheduleTemplate): {
  ENTRADA: number;
  PAUSA_INICIO: number | null;
  PAUSA_FIM: number | null;
  SAIDA: number;
} {
  const startMin = parseHHMMToMinutes(schedule.startTime) ?? 9 * 60;
  let endMin = parseHHMMToMinutes(schedule.endTime) ?? 18 * 60;
  if (endMin <= startMin) {
    endMin += 1440;
  }

  const totalSpan = endMin - startMin;
  const breakMins = Math.max(0, Math.min(schedule.breakMinutes, totalSpan));
  const netWorkMinutes = Math.max(0, totalSpan - breakMins);
  const firstHalfMinutes = Math.floor(netWorkMinutes / 2);

  const pauseStart = breakMins > 0 ? (startMin + firstHalfMinutes) % 1440 : null;
  const pauseEnd = breakMins > 0 && pauseStart !== null ? (pauseStart + breakMins) % 1440 : null;

  return {
    ENTRADA: startMin % 1440,
    PAUSA_INICIO: pauseStart,
    PAUSA_FIM: pauseEnd,
    SAIDA: endMin % 1440,
  };
}

export function getLisbonClockSnapshot(date: Date = new Date()): {
  minutesOfDay: number;
  timeHHMM: string;
  weekdayCode: string;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LISBON_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(date);

  const hourRaw = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minuteRaw = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const weekdayShort = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';

  const hourNum = Number(hourRaw) === 24 ? 0 : Number(hourRaw);
  const minuteNum = Number(minuteRaw);

  return {
    minutesOfDay: hourNum * 60 + minuteNum,
    timeHHMM: `${String(hourNum).padStart(2, '0')}:${String(minuteNum).padStart(2, '0')}`,
    weekdayCode: WEEKDAY_EN_TO_PT[weekdayShort] ?? 'SEG',
  };
}

function getActionLabel(type: TimeEntryType, language: SupportedLanguage = 'pt'): string {
  const en = language === 'en';
  switch (type) {
    case 'ENTRADA':
      return en ? 'Clock in' : 'Entrada';
    case 'PAUSA_INICIO':
      return en ? 'Break' : 'Pausa';
    case 'PAUSA_FIM':
      return en ? 'Return' : 'Retorno';
    case 'SAIDA':
      return en ? 'Clock out' : 'Saída';
    case 'TRANSFERENCIA_OBRA':
      return en ? 'Site transfer' : 'Transferência de obra';
  }
}

export function evaluatePunchAgainstSchedule(params: {
  type: TimeEntryType;
  schedule?: ScheduleRecord | null;
  now?: Date;
  toleranceMinutes?: number;
  language?: SupportedLanguage;
}): PunchScheduleCheckResult {
  const language = params.language ?? 'pt';
  const en = language === 'en';
  const toleranceMinutes = params.toleranceMinutes ?? SCHEDULE_PUNCH_TOLERANCE_MINUTES;
  const resolved = resolveEffectiveScheduleTemplate(params.schedule, language);
  const snapshot = getLisbonClockSnapshot(params.now ?? new Date());

  if (params.type === 'TRANSFERENCIA_OBRA') {
    return {
      isOutsideSchedule: false,
      reasonCode: 'WITHIN_SCHEDULE',
      currentTimeHHMM: snapshot.timeHHMM,
      currentWeekdayCode: snapshot.weekdayCode,
      expectedTimeHHMM: null,
      windowStartHHMM: null,
      windowEndHHMM: null,
      toleranceMinutes,
      differenceMinutes: null,
      scheduleName: resolved.name,
      message: '',
    };
  }

  const expectedMap = getExpectedPunchMinutesMap(resolved);
  const expectedMin = expectedMap[params.type];
  const actionLabel = getActionLabel(params.type, language);

  if (!resolved.workDays.includes(snapshot.weekdayCode)) {
    const weekdayName =
      (en ? WEEKDAY_EN_LABELS[snapshot.weekdayCode] : WEEKDAY_PT_LABELS[snapshot.weekdayCode]) ??
      snapshot.weekdayCode;
    return {
      isOutsideSchedule: true,
      reasonCode: 'OUTSIDE_WORKDAY',
      currentTimeHHMM: snapshot.timeHHMM,
      currentWeekdayCode: snapshot.weekdayCode,
      expectedTimeHHMM: expectedMin !== null ? formatMinutesAsHHMM(expectedMin) : null,
      windowStartHHMM:
        expectedMin !== null ? formatMinutesAsHHMM(expectedMin - toleranceMinutes) : null,
      windowEndHHMM:
        expectedMin !== null ? formatMinutesAsHHMM(expectedMin + toleranceMinutes) : null,
      toleranceMinutes,
      differenceMinutes: null,
      scheduleName: resolved.name,
      message: en
        ? `${weekdayName} is not included in your assigned workdays (${resolved.name}: ${resolved.workDays.join(', ')}). Are you sure you want to record ${actionLabel} at ${snapshot.timeHHMM}?`
        : `${weekdayName} não faz parte dos dias previstos na sua carga horária (${resolved.name}: ${resolved.workDays.join(', ')}). Tem a certeza que pretende marcar ${actionLabel} às ${snapshot.timeHHMM}?`,
    };
  }

  if (expectedMin === null) {
    return {
      isOutsideSchedule: true,
      reasonCode: 'NO_BREAK_IN_SCHEDULE',
      currentTimeHHMM: snapshot.timeHHMM,
      currentWeekdayCode: snapshot.weekdayCode,
      expectedTimeHHMM: null,
      windowStartHHMM: null,
      windowEndHHMM: null,
      toleranceMinutes,
      differenceMinutes: null,
      scheduleName: resolved.name,
      message: en
        ? `Your schedule (${resolved.name}) does not include a break window (${resolved.startTime} — ${resolved.endTime}). Do you still want to record ${actionLabel} at ${snapshot.timeHHMM}?`
        : `A sua carga horária (${resolved.name}) não prevê intervalo de pausa (${resolved.startTime} — ${resolved.endTime}). Quer mesmo marcar ${actionLabel} às ${snapshot.timeHHMM}?`,
    };
  }

  const expectedHHMM = formatMinutesAsHHMM(expectedMin);
  const windowStartHHMM = formatMinutesAsHHMM(expectedMin - toleranceMinutes);
  const windowEndHHMM = formatMinutesAsHHMM(expectedMin + toleranceMinutes);
  const diff = getCircularMinutesDifference(snapshot.minutesOfDay, expectedMin);

  if (diff <= toleranceMinutes) {
    return {
      isOutsideSchedule: false,
      reasonCode: 'WITHIN_SCHEDULE',
      currentTimeHHMM: snapshot.timeHHMM,
      currentWeekdayCode: snapshot.weekdayCode,
      expectedTimeHHMM: expectedHHMM,
      windowStartHHMM,
      windowEndHHMM,
      toleranceMinutes,
      differenceMinutes: diff,
      scheduleName: resolved.name,
      message: '',
    };
  }

  return {
    isOutsideSchedule: true,
    reasonCode: 'OUTSIDE_TIME_WINDOW',
    currentTimeHHMM: snapshot.timeHHMM,
    currentWeekdayCode: snapshot.weekdayCode,
    expectedTimeHHMM: expectedHHMM,
    windowStartHHMM,
    windowEndHHMM,
    toleranceMinutes,
    differenceMinutes: diff,
    scheduleName: resolved.name,
    message: en
      ? `Recording ${actionLabel} at ${snapshot.timeHHMM} is outside your standard schedule (${expectedHHMM}, ${toleranceMinutes} min window: ${windowStartHHMM} to ${windowEndHHMM}). Confirm this entry?`
      : `A marcação de ${actionLabel} às ${snapshot.timeHHMM} está fora do horário padrão definido na sua carga horária (${expectedHHMM}, janela com ${toleranceMinutes} min de tolerância: ${windowStartHHMM} às ${windowEndHHMM}). Quer mesmo marcar esta batida?`,
  };
}
