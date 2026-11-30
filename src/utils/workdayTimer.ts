import { SupportedLanguage } from '../i18n/translations';
import { TimeEntryRecord } from '../types/domain';

export type WorkdayLiveStatus = 'NAO_INICIADA' | 'EM_TRABALHO' | 'EM_PAUSA' | 'ENCERRADA';

export interface LiveWorkdayState {
  status: WorkdayLiveStatus;
  statusLabel: string;
  workedSeconds: number;
  pausedSeconds: number;
  formattedWorkedHHMMSS: string;
  formattedPausedHHMMSS: string;
  activeWorkplaceId: string | null;
  activeWorkplaceName: string | null;
  lastEntryType: TimeEntryRecord['type'] | null;
}

export function formatElapsedHHMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function getWorkdayLiveStatusLabel(
  status: WorkdayLiveStatus,
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  switch (status) {
    case 'NAO_INICIADA':
      return en ? 'Shift not started' : 'Jornada não iniciada';
    case 'EM_TRABALHO':
      return en ? 'Working' : 'Em trabalho';
    case 'EM_PAUSA':
      return en ? 'On break' : 'Em pausa';
    case 'ENCERRADA':
      return en ? 'Shift completed' : 'Jornada encerrada';
  }
}

export function computeLiveWorkdayState(
  entries: Array<Pick<TimeEntryRecord, 'type' | 'recordedAtIso' | 'workplaceId' | 'workplaceName'>>,
  nowMs: number = Date.now(),
  language: SupportedLanguage = 'pt'
): LiveWorkdayState {
  const sorted = [...entries].sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso));

  let workStartMs: number | null = null;
  let pauseStartMs: number | null = null;
  let accumulatedWorkMs = 0;
  let accumulatedPauseMs = 0;
  let activeWorkplaceId: string | null = null;
  let activeWorkplaceName: string | null = null;
  let hasClosedShift = false;
  let lastEntryType: TimeEntryRecord['type'] | null = null;

  for (const entry of sorted) {
    const ts = Date.parse(entry.recordedAtIso);
    if (!Number.isFinite(ts)) continue;
    lastEntryType = entry.type;

    if (entry.type === 'ENTRADA') {
      if (workStartMs === null && pauseStartMs === null) {
        workStartMs = ts;
        hasClosedShift = false;
      }
      if (entry.workplaceId) activeWorkplaceId = entry.workplaceId;
      if (entry.workplaceName) activeWorkplaceName = entry.workplaceName;
    } else if (entry.type === 'TRANSFERENCIA_OBRA') {
      if (workStartMs !== null) {
        accumulatedWorkMs += Math.max(0, ts - workStartMs);
        workStartMs = ts;
      }
      if (entry.workplaceId) activeWorkplaceId = entry.workplaceId;
      if (entry.workplaceName) activeWorkplaceName = entry.workplaceName;
    } else if (entry.type === 'PAUSA_INICIO') {
      if (workStartMs !== null) {
        accumulatedWorkMs += Math.max(0, ts - workStartMs);
        workStartMs = null;
      }
      if (pauseStartMs === null) {
        pauseStartMs = ts;
      }
    } else if (entry.type === 'PAUSA_FIM') {
      if (pauseStartMs !== null) {
        accumulatedPauseMs += Math.max(0, ts - pauseStartMs);
        pauseStartMs = null;
      }
      if (workStartMs === null) {
        workStartMs = ts;
      }
      if (entry.workplaceId) activeWorkplaceId = entry.workplaceId;
      if (entry.workplaceName) activeWorkplaceName = entry.workplaceName;
    } else if (entry.type === 'SAIDA') {
      if (workStartMs !== null) {
        accumulatedWorkMs += Math.max(0, ts - workStartMs);
        workStartMs = null;
      }
      if (pauseStartMs !== null) {
        accumulatedPauseMs += Math.max(0, ts - pauseStartMs);
        pauseStartMs = null;
      }
      activeWorkplaceId = null;
      activeWorkplaceName = null;
      hasClosedShift = true;
    }
  }

  const openWorkMs = workStartMs !== null ? Math.max(0, nowMs - workStartMs) : 0;
  const openPauseMs = pauseStartMs !== null ? Math.max(0, nowMs - pauseStartMs) : 0;

  const workedSeconds = Math.floor((accumulatedWorkMs + openWorkMs) / 1000);
  const pausedSeconds = Math.floor((accumulatedPauseMs + openPauseMs) / 1000);

  let status: WorkdayLiveStatus = 'NAO_INICIADA';
  if (workStartMs !== null) {
    status = 'EM_TRABALHO';
  } else if (pauseStartMs !== null) {
    status = 'EM_PAUSA';
  } else if (hasClosedShift || sorted.length > 0) {
    status = 'ENCERRADA';
  }

  return {
    status,
    statusLabel: getWorkdayLiveStatusLabel(status, language),
    workedSeconds,
    pausedSeconds,
    formattedWorkedHHMMSS: formatElapsedHHMMSS(workedSeconds),
    formattedPausedHHMMSS: formatElapsedHHMMSS(pausedSeconds),
    activeWorkplaceId,
    activeWorkplaceName,
    lastEntryType,
  };
}
