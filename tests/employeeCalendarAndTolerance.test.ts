import { describe, expect, it } from 'vitest';
import { OccurrenceRecord, ScheduleRecord, TimeEntryRecord } from '../src/types/domain';
import {
  buildEmployeeMonthCalendar,
  getDeviceDateKey,
  normalizeOccurrenceDateKey,
} from '../src/utils/employeeCalendar';
import {
  SCHEDULE_PUNCH_TOLERANCE_MINUTES,
  evaluatePunchAgainstSchedule,
  getExpectedPunchMinutesMap,
  resolveEffectiveScheduleTemplate,
} from '../src/utils/scheduleTolerance';

const SAMPLE_SCHEDULE: ScheduleRecord = {
  id: 'sched-1',
  companyId: 'emp-1',
  name: 'Turno Obras Padrão',
  startTime: '09:00',
  endTime: '18:00',
  breakMinutes: 60,
  dailyMinutes: 480,
  workDays: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
  active: true,
  adminUids: ['admin-1'],
};

function makeLocalIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): string {
  return new Date(year, month - 1, day, hour, minute, 0).toISOString();
}

describe('Calendário mensal do colaborador (employeeCalendar)', () => {
  it('assinala dias com marcação e coloca * em faltas passadas e dias justificados', () => {
    const entries: TimeEntryRecord[] = [
      {
        id: 'e1',
        companyId: 'emp-1',
        employeeUid: 'func-1',
        employeeName: 'Ana Silva',
        type: 'ENTRADA',
        recordedAtIso: makeLocalIso(2026, 11, 24, 9, 0),
        timezone: 'Europe/Lisbon',
        source: 'PWA',
        gpsStatus: 'VALIDADO_PERIMETRO',
        workplaceName: 'Obra Lisboa',
        integrityHash: 'h1',
        adminUids: [],
      },
      {
        id: 'e2',
        companyId: 'emp-1',
        employeeUid: 'func-1',
        employeeName: 'Ana Silva',
        type: 'SAIDA',
        recordedAtIso: makeLocalIso(2026, 11, 24, 18, 0),
        timezone: 'Europe/Lisbon',
        source: 'PWA',
        gpsStatus: 'VALIDADO_PERIMETRO',
        workplaceName: 'Obra Lisboa',
        integrityHash: 'h2',
        adminUids: [],
      },
    ];

    const occurrences: OccurrenceRecord[] = [
      {
        id: 'occ-1',
        companyId: 'emp-1',
        employeeUid: 'func-1',
        employeeName: 'Ana Silva',
        type: 'FALTA_JUSTIFICADA',
        dateLabel: '25/11/2026',
        notes: 'Consulta médica',
        status: 'APROVADA',
        adminUids: [],
      },
    ];

    const cal = buildEmployeeMonthCalendar({
      monthKey: '2026-11',
      todayDateKey: '2026-11-26',
      entries,
      occurrences,
      workDays: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
    });

    expect(cal.days).toHaveLength(30);
    // 1 Nov 2026 is Sunday -> Monday-first offset is 6
    expect(cal.leadingEmptyCells).toBe(6);

    const day24 = cal.days.find((d) => d.dayNumber === 24)!;
    expect(day24.hasPunches).toBe(true);
    expect(day24.entries).toHaveLength(2);
    expect(day24.showAsterisk).toBe(false);

    const day25 = cal.days.find((d) => d.dayNumber === 25)!;
    expect(day25.hasJustification).toBe(true);
    expect(day25.showAsterisk).toBe(true);

    // 23 Nov 2026 (Monday) has no punches and no justification -> missing punch -> *
    const day23 = cal.days.find((d) => d.dayNumber === 23)!;
    expect(day23.isScheduledWorkDay).toBe(true);
    expect(day23.isMissingPunch).toBe(true);
    expect(day23.showAsterisk).toBe(true);

    // 22 Nov 2026 (Sunday) is rest day -> no *
    const day22 = cal.days.find((d) => d.dayNumber === 22)!;
    expect(day22.isScheduledWorkDay).toBe(false);
    expect(day22.showAsterisk).toBe(false);

    // 27 Nov 2026 (future) -> no *
    const day27 = cal.days.find((d) => d.dayNumber === 27)!;
    expect(day27.isFuture).toBe(true);
    expect(day27.showAsterisk).toBe(false);
  });

  it('normaliza datas de justificações PT e ISO e formata data local do aparelho', () => {
    expect(normalizeOccurrenceDateKey('26/11/2026')).toBe('2026-11-26');
    expect(normalizeOccurrenceDateKey('2026-11-26')).toBe('2026-11-26');
    expect(getDeviceDateKey(new Date(2026, 10, 26, 15, 30))).toBe('2026-11-26');
  });
});

describe('Tolerância de 15 minutos no horário padrão (scheduleTolerance)', () => {
  it('calcula horários esperados para Entrada, Pausa, Retorno e Saída', () => {
    const template = resolveEffectiveScheduleTemplate(SAMPLE_SCHEDULE);
    const map = getExpectedPunchMinutesMap(template);
    expect(map.ENTRADA).toBe(9 * 60);
    expect(map.PAUSA_INICIO).toBe(13 * 60);
    expect(map.PAUSA_FIM).toBe(14 * 60);
    expect(map.SAIDA).toBe(18 * 60);
    expect(SCHEDULE_PUNCH_TOLERANCE_MINUTES).toBe(15);
  });

  it('permite batidas dentro de ±15 minutos sem abrir confirmação extra', () => {
    // Quinta-feira 26/11/2026 09:15 UTC = 09:15 Europe/Lisbon (WET)
    const at0915 = new Date('2026-11-26T09:15:00Z');
    const entradaOk = evaluatePunchAgainstSchedule({
      type: 'ENTRADA',
      schedule: SAMPLE_SCHEDULE,
      now: at0915,
    });
    expect(entradaOk.isOutsideSchedule).toBe(false);

    const pausaOk = evaluatePunchAgainstSchedule({
      type: 'PAUSA_INICIO',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T12:45:00Z'),
    });
    expect(pausaOk.isOutsideSchedule).toBe(false);

    const retornoOk = evaluatePunchAgainstSchedule({
      type: 'PAUSA_FIM',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T14:15:00Z'),
    });
    expect(retornoOk.isOutsideSchedule).toBe(false);

    const saidaOk = evaluatePunchAgainstSchedule({
      type: 'SAIDA',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T17:45:00Z'),
    });
    expect(saidaOk.isOutsideSchedule).toBe(false);
  });

  it('exige confirmação explícita a partir de 16 minutos fora do horário padrão ou fora dos dias úteis', () => {
    const entradaLate = evaluatePunchAgainstSchedule({
      type: 'ENTRADA',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T09:16:00Z'),
    });
    expect(entradaLate.isOutsideSchedule).toBe(true);
    expect(entradaLate.reasonCode).toBe('OUTSIDE_TIME_WINDOW');
    expect(entradaLate.differenceMinutes).toBe(16);

    const pausaEarly = evaluatePunchAgainstSchedule({
      type: 'PAUSA_INICIO',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T12:44:00Z'),
    });
    expect(pausaEarly.isOutsideSchedule).toBe(true);

    const retornoLate = evaluatePunchAgainstSchedule({
      type: 'PAUSA_FIM',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T14:20:00Z'),
    });
    expect(retornoLate.isOutsideSchedule).toBe(true);

    const saidaEarly = evaluatePunchAgainstSchedule({
      type: 'SAIDA',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T17:30:00Z'),
    });
    expect(saidaEarly.isOutsideSchedule).toBe(true);

    // Domingo fora de SEG..SEX
    const sundayPunch = evaluatePunchAgainstSchedule({
      type: 'ENTRADA',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-29T09:00:00Z'),
    });
    expect(sundayPunch.isOutsideSchedule).toBe(true);
    expect(sundayPunch.reasonCode).toBe('OUTSIDE_WORKDAY');
  });

  it('sinaliza pausa quando a carga horária não prevê intervalo e isenta transferência de obra', () => {
    const noBreakSchedule: ScheduleRecord = {
      ...SAMPLE_SCHEDULE,
      breakMinutes: 0,
      dailyMinutes: 360,
      endTime: '15:00',
    };
    const pausaSemIntervalo = evaluatePunchAgainstSchedule({
      type: 'PAUSA_INICIO',
      schedule: noBreakSchedule,
      now: new Date('2026-11-26T12:00:00Z'),
    });
    expect(pausaSemIntervalo.isOutsideSchedule).toBe(true);
    expect(pausaSemIntervalo.reasonCode).toBe('NO_BREAK_IN_SCHEDULE');

    const transferencia = evaluatePunchAgainstSchedule({
      type: 'TRANSFERENCIA_OBRA',
      schedule: SAMPLE_SCHEDULE,
      now: new Date('2026-11-26T15:00:00Z'),
    });
    expect(transferencia.isOutsideSchedule).toBe(false);
  });
});
