import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  X,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import {
  OccurrenceRecord,
  OperationType,
  ScheduleRecord,
  TimeEntryRecord,
} from '../../types/domain';
import {
  EmployeeCalendarDayCell,
  buildEmployeeMonthCalendar,
  formatDeviceTime24PT,
  getDeviceDateKey,
  getDeviceMonthKey,
  shiftMonthKey,
} from '../../utils/employeeCalendar';
import { formatGpsStatusLabel, formatTimeEntryLabel } from '../../utils/formatters';

const WEEKDAY_HEADERS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function formatOccurrenceTypeLabel(type: OccurrenceRecord['type']): string {
  switch (type) {
    case 'FALTA_JUSTIFICADA':
      return 'Falta justificada';
    case 'ATRASO':
      return 'Atraso';
    case 'BAIXA_MEDICA':
      return 'Baixa médica';
    case 'FERIAS':
      return 'Férias / Licença';
    case 'OUTRO':
      return 'Outro motivo';
  }
}

function formatOccurrenceStatusLabel(status: OccurrenceRecord['status']): string {
  switch (status) {
    case 'APROVADA':
      return 'Aprovada';
    case 'REJEITADA':
      return 'Rejeitada';
    case 'PENDENTE':
      return 'Pendente';
  }
}

function formatFullDayHeadingPT(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(y, m - 1, d);
  const formatted = new Intl.DateTimeFormat('pt-PT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function MyEspelhoPage() {
  const {
    company,
    effectiveEmployeeRecord,
    effectiveEmployeeUid,
    effectiveEmployeeName,
    isImpersonating,
  } = useAuth();

  const [deviceNow, setDeviceNow] = useState<Date>(() => new Date());
  const currentDeviceMonthKey = getDeviceMonthKey(deviceNow);
  const currentDeviceDateKey = getDeviceDateKey(deviceNow);
  const lastAutoDeviceMonthRef = useRef(currentDeviceMonthKey);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentDeviceMonthKey);
  const [entries, setEntries] = useState<TimeEntryRecord[]>([]);
  const [occurrences, setOccurrences] = useState<OccurrenceRecord[]>([]);
  const [schedule, setSchedule] = useState<ScheduleRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const isPendingAccount = Boolean(effectiveEmployeeUid?.startsWith('pendente-'));

  // Atualizar conforme a hora e data do aparelho automaticamente
  useEffect(() => {
    const syncDeviceClock = () => {
      const next = new Date();
      setDeviceNow(next);
      const nextMonthKey = getDeviceMonthKey(next);
      if (nextMonthKey !== lastAutoDeviceMonthRef.current) {
        const previousAutoMonth = lastAutoDeviceMonthRef.current;
        lastAutoDeviceMonthRef.current = nextMonthKey;
        setSelectedMonthKey((prev) => (prev === previousAutoMonth ? nextMonthKey : prev));
      }
    };

    const interval = window.setInterval(syncDeviceClock, 30000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncDeviceClock();
      }
    };
    window.addEventListener('focus', syncDeviceClock);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncDeviceClock);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const loadCalendarData = useCallback(async () => {
    if (!effectiveEmployeeUid || !company?.id || effectiveEmployeeUid.startsWith('pendente-')) {
      setEntries([]);
      setOccurrences([]);
      setSchedule(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    try {
      const schedulePromise = effectiveEmployeeRecord?.scheduleId
        ? getDoc(doc(db, 'schedules', effectiveEmployeeRecord.scheduleId)).catch(() => null)
        : Promise.resolve(null);

      const [entriesSnap, occurrencesSnap, scheduleSnap] = await Promise.all([
        getDocs(
          query(collection(db, 'timeEntries'), where('employeeUid', '==', effectiveEmployeeUid))
        ),
        getDocs(
          query(collection(db, 'occurrences'), where('employeeUid', '==', effectiveEmployeeUid))
        ),
        schedulePromise,
      ]);

      const loadedEntries = entriesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter((item) => item.companyId === company.id)
        .sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso));

      const loadedOccurrences = occurrencesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as OccurrenceRecord)
        .filter((item) => item.companyId === company.id);

      setEntries(loadedEntries);
      setOccurrences(loadedOccurrences);
      setSchedule(
        scheduleSnap && scheduleSnap.exists()
          ? ({ id: scheduleSnap.id, ...scheduleSnap.data() } as ScheduleRecord)
          : null
      );
    } catch (err) {
      setLoadError('Não foi possível carregar as marcações do espelho mensal.');
      handleFirestoreError(err, OperationType.LIST, 'timeEntries/occurrences');
    } finally {
      setLoading(false);
    }
  }, [company?.id, effectiveEmployeeRecord?.scheduleId, effectiveEmployeeUid]);

  useEffect(() => {
    void loadCalendarData();
  }, [loadCalendarData]);

  useEffect(() => {
    if (!selectedDayKey) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedDayKey(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedDayKey]);

  const calendar = useMemo(
    () =>
      buildEmployeeMonthCalendar({
        monthKey: selectedMonthKey,
        todayDateKey: currentDeviceDateKey,
        entries,
        occurrences,
        workDays: schedule?.active ? schedule.workDays : undefined,
      }),
    [
      currentDeviceDateKey,
      entries,
      occurrences,
      schedule?.active,
      schedule?.workDays,
      selectedMonthKey,
    ]
  );

  const selectedDayCell: EmployeeCalendarDayCell | null = useMemo(
    () => calendar.days.find((day) => day.dateKey === selectedDayKey) ?? null,
    [calendar.days, selectedDayKey]
  );

  const deviceClockLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('pt-PT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(deviceNow),
    [deviceNow]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Meu espelho de ponto"
        subtitle={`Calendário mensal de ${effectiveEmployeeName || 'colaborador'} atualizado pela data e hora do aparelho (${deviceClockLabel}).`}
        actions={
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadCalendarData()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        }
      />

      {isImpersonating && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950">
          Modo visualização administrativa: consulta das marcações mensais em modo só de leitura.
        </div>
      )}

      {isPendingAccount ? (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-6 text-sm text-indigo-950">
          Este funcionário ainda está com acesso pendente de ativação pelo administrador, pelo que
          não possui marcações apuradas no calendário.
        </div>
      ) : (
        <>
          {loadError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
            {/* Controlo de navegação do mês */}
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-indigo-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">{calendar.monthLabelPT}</h2>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {calendar.daysWithPunchesCount} dia(s) com marcação ·{' '}
                    {calendar.totalPunchesCount} batida(s) · {calendar.asteriskDaysCount} dia(s)
                    assinalado(s) com *
                  </p>
                </div>
              </div>

              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <button
                  type="button"
                  aria-label="Mês anterior"
                  onClick={() => {
                    setSelectedDayKey(null);
                    setSelectedMonthKey((prev) => shiftMonthKey(prev, -1));
                  }}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <input
                  type="month"
                  aria-label="Selecionar mês do calendário"
                  value={selectedMonthKey}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setSelectedDayKey(null);
                    setSelectedMonthKey(e.target.value);
                  }}
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 sm:flex-initial sm:px-3"
                />

                <button
                  type="button"
                  aria-label="Mês seguinte"
                  onClick={() => {
                    setSelectedDayKey(null);
                    setSelectedMonthKey((prev) => shiftMonthKey(prev, 1));
                  }}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                {selectedMonthKey !== currentDeviceMonthKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDayKey(null);
                      setSelectedMonthKey(currentDeviceMonthKey);
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Mês atual
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                <span>A carregar calendário mensal...</span>
              </div>
            ) : (
              <>
                {/* Cabeçalho dos dias da semana */}
                <div className="mt-4 grid grid-cols-7 gap-1 text-center sm:gap-2">
                  {WEEKDAY_HEADERS.map((weekday) => (
                    <div
                      key={weekday}
                      className="py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 sm:text-[11px]"
                    >
                      {weekday}
                    </div>
                  ))}
                </div>

                {/* Grelha mensal interativa */}
                <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-2">
                  {Array.from({ length: calendar.leadingEmptyCells }).map((_, index) => (
                    <div
                      key={`lead-${index}`}
                      aria-hidden="true"
                      className="min-h-[54px] rounded-xl bg-slate-50/40 sm:min-h-[76px] md:min-h-[84px]"
                    />
                  ))}

                  {calendar.days.map((day) => {
                    const isSelected = selectedDayKey === day.dateKey;
                    const cellToneClass = day.hasPunches
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950 hover:bg-emerald-100/70'
                      : day.showAsterisk
                        ? 'border-amber-200 bg-amber-50/70 text-amber-950 hover:bg-amber-100/70'
                        : day.isFuture
                          ? 'border-slate-100 bg-slate-50/50 text-slate-400 hover:bg-slate-100/70'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';

                    const activeOutlineClass = isSelected
                      ? 'ring-2 ring-slate-900 ring-offset-1'
                      : day.isToday
                        ? 'ring-2 ring-indigo-600 ring-offset-1'
                        : '';

                    const ariaStatus = [
                      day.dateDisplayPT,
                      day.hasPunches
                        ? `${day.entries.length} marcação(ões)`
                        : day.isMissingPunch
                          ? 'Sem marcação em dia útil'
                          : 'Sem marcações',
                      day.hasJustification ? 'Com justificação' : '',
                      day.showAsterisk ? 'Assinalado com asterisco' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <button
                        key={day.dateKey}
                        type="button"
                        aria-label={ariaStatus}
                        data-testid={`calendar-day-${day.dateKey}`}
                        onClick={() => setSelectedDayKey(day.dateKey)}
                        className={`relative flex min-h-[54px] flex-col justify-between rounded-xl border p-1.5 text-left transition sm:min-h-[76px] sm:p-2.5 md:min-h-[84px] ${cellToneClass} ${activeOutlineClass}`}
                      >
                        <div className="flex w-full items-start justify-between gap-1">
                          <span
                            className={`text-xs font-bold tabular-nums sm:text-sm ${
                              day.isToday ? 'text-indigo-700' : ''
                            }`}
                          >
                            {day.dayNumber}
                          </span>
                          {day.showAsterisk && (
                            <span
                              title="Falta de marcação ou marcação justificada"
                              className="text-sm font-black leading-none text-rose-600 sm:text-base"
                            >
                              *
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex w-full items-end justify-between gap-1">
                          {day.hasPunches ? (
                            <span className="truncate text-[10px] font-semibold text-emerald-800 tabular-nums sm:text-[11px]">
                              {day.entries.length} bat.
                            </span>
                          ) : day.hasJustification ? (
                            <span className="truncate text-[10px] font-semibold text-amber-800 sm:text-[11px]">
                              Justif.
                            </span>
                          ) : day.isMissingPunch ? (
                            <span className="truncate text-[10px] font-medium text-rose-700 sm:text-[11px]">
                              Falta
                            </span>
                          ) : day.isToday ? (
                            <span className="truncate text-[10px] font-semibold text-indigo-700 sm:text-[11px]">
                              Hoje
                            </span>
                          ) : (
                            <span className="text-[10px] text-transparent" aria-hidden="true">
                              ·
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}

                  {Array.from({ length: calendar.trailingEmptyCells }).map((_, index) => (
                    <div
                      key={`trail-${index}`}
                      aria-hidden="true"
                      className="min-h-[54px] rounded-xl bg-slate-50/40 sm:min-h-[76px] md:min-h-[84px]"
                    />
                  ))}
                </div>

                {/* Legenda limpa */}
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-100" />
                    <span>Dia com marcação</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="text-sm font-black leading-none text-rose-600">*</span>
                    <span>Falta de marcação ou justificação registada</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="h-3 w-3 rounded border-2 border-indigo-600 bg-white" />
                    <span>Dia atual do aparelho</span>
                  </span>
                  <span className="text-slate-400">
                    Toque num dia para consultar todas as batidas.
                  </span>
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* Caixa de diálogo ao clicar num dia mostrando as batidas e justificações */}
      {selectedDayCell && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="day-punches-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedDayKey(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <p className="text-xs font-semibold text-indigo-600">
                  Batidas do dia · {selectedDayCell.dateDisplayPT}
                </p>
                <h3
                  id="day-punches-dialog-title"
                  className="mt-0.5 text-base font-bold text-slate-900"
                >
                  {formatFullDayHeadingPT(selectedDayCell.dateKey)}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Fechar detalhes do dia"
                onClick={() => setSelectedDayKey(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-5">
              {/* Marcações do dia */}
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Marcações registadas ({selectedDayCell.entries.length})
                  </h4>
                  {selectedDayCell.hasIncompleteShift && (
                    <span className="text-xs font-semibold text-amber-700">
                      * Turno sem saída registada
                    </span>
                  )}
                </div>

                {selectedDayCell.entries.length === 0 ? (
                  <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600">
                    {selectedDayCell.isMissingPunch ? (
                      <p className="font-semibold text-rose-700">
                        * Sem marcações registadas neste dia previsto de trabalho.
                      </p>
                    ) : (
                      <p>Sem batidas registadas neste dia.</p>
                    )}
                  </div>
                ) : (
                  <ul className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {selectedDayCell.entries.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex items-start justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 font-bold text-slate-900">
                            <Clock className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                            <span>{formatTimeEntryLabel(entry.type)}</span>
                          </div>
                          {entry.type === 'TRANSFERENCIA_OBRA' && entry.workplaceName ? (
                            <p className="flex items-center gap-1 text-indigo-700">
                              <ArrowRightLeft className="h-3 w-3 shrink-0" />
                              <span>
                                {entry.previousWorkplaceName
                                  ? `${entry.previousWorkplaceName} → `
                                  : ''}
                                {entry.workplaceName}
                              </span>
                            </p>
                          ) : (
                            <p className="flex items-center gap-1 text-slate-500">
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span>
                                {formatGpsStatusLabel(
                                  entry.gpsStatus,
                                  entry.workplaceName,
                                  entry.distanceMeters
                                )}
                              </span>
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                          {formatDeviceTime24PT(entry.recordedAtIso)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Justificações associadas ao dia */}
              {selectedDayCell.occurrences.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    * Marcações / dias justificados ({selectedDayCell.occurrences.length})
                  </h4>
                  <ul className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-amber-200 bg-amber-50/50">
                    {selectedDayCell.occurrences.map((occ) => (
                      <li key={occ.id} className="space-y-1 px-4 py-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {formatOccurrenceTypeLabel(occ.type)}
                          </span>
                          <span className="font-semibold text-amber-800">
                            {formatOccurrenceStatusLabel(occ.status)}
                          </span>
                        </div>
                        <p className="text-slate-700">{occ.notes}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedDayKey(null)}
                className="min-h-[44px] rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
