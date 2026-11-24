import { describe, expect, it } from 'vitest';
import {
  computeMonthlyWorkdayReport,
  formatMinutesAsHoursPT,
  normalizePeriodToMMYYYY,
  roundEur,
  WorkdayCompanyInput,
  WorkdayCompensationRateInput,
  WorkdayEmployeeInput,
  WorkdayScheduleInput,
  WorkdayTimeEntryInput,
  WorkdayWorkplaceInput,
} from '../shared/workdayEngine';
import { DIRTY_DOZEN_CASES } from '../firestore.rules.test';

const TEST_COMPANY: WorkdayCompanyInput = {
  id: 'comp-1',
  name: 'Construções Atlântico Lda',
  nif: '509123456',
  toleranceMinutes: 10,
  normalHourlyRateEur: 10,
  overtimeHourlyRateEur: 15,
};

const TEST_SCHEDULE: WorkdayScheduleInput = {
  id: 'sched-1',
  companyId: 'comp-1',
  name: 'Obra Padrão',
  startTime: '09:00',
  endTime: '18:00',
  breakMinutes: 60,
  dailyMinutes: 480,
  workDays: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
  active: true,
};

const TEST_WORKPLACE: WorkdayWorkplaceInput = {
  id: 'wp-1',
  companyId: 'comp-1',
  name: 'Obra Lisboa Centro',
};

const TEST_WORKPLACE_B: WorkdayWorkplaceInput = {
  id: 'wp-2',
  companyId: 'comp-1',
  name: 'Obra Porto Norte',
};

const TEST_EMPLOYEE: WorkdayEmployeeInput = {
  id: 'emp-1',
  companyId: 'comp-1',
  uid: 'uid-1',
  fullName: 'João Silva',
  jobTitle: 'Encarregado',
  workplaceId: 'wp-1',
  workplaceIds: ['wp-1', 'wp-2'],
  scheduleId: 'sched-1',
  status: 'ATIVO',
};

describe('Motor de cálculo de jornada (workdayEngine)', () => {
  it('formata minutos e normaliza períodos corretamente em PT', () => {
    expect(formatMinutesAsHoursPT(510)).toBe('08h30');
    expect(formatMinutesAsHoursPT(-45)).toBe('-00h45');
    expect(roundEur(10.125)).toBe(10.13);

    expect(normalizePeriodToMMYYYY('2026-11')).toEqual({
      periodLabel: '11/2026',
      monthInput: '2026-11',
      year: 2026,
      month: 11,
    });
    expect(normalizePeriodToMMYYYY('11/2026')?.monthInput).toBe('2026-11');
    expect(normalizePeriodToMMYYYY('13/2026')).toBeNull();
  });

  it('calcula horas normais, pausas e horas extras num turno completo', () => {
    // 2026-11-23 é segunda-feira (SEG), UTC+0 em Europe/Lisbon
    const entries: WorkdayTimeEntryInput[] = [
      {
        id: 'e1',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'ENTRADA',
        recordedAtIso: '2026-11-23T09:00:00.000Z',
        integrityHash: 'hash-1',
      },
      {
        id: 'e2',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'PAUSA_INICIO',
        recordedAtIso: '2026-11-23T13:00:00.000Z',
        integrityHash: 'hash-2',
      },
      {
        id: 'e3',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'PAUSA_FIM',
        recordedAtIso: '2026-11-23T14:00:00.000Z',
        integrityHash: 'hash-3',
      },
      {
        id: 'e4',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'SAIDA',
        recordedAtIso: '2026-11-23T19:00:00.000Z', // 9h trabalhadas = 8h normal + 1h extra
        integrityHash: 'hash-4',
      },
    ];

    const report = computeMonthlyWorkdayReport({
      company: TEST_COMPANY,
      periodLabel: '11/2026',
      entries,
      employees: [TEST_EMPLOYEE],
      schedules: [TEST_SCHEDULE],
      workplaces: [TEST_WORKPLACE, TEST_WORKPLACE_B],
      validatedByServer: true,
      verifyEntryIntegrity: () => 'VERIFIED',
    });

    expect(report.totalNormalMinutes).toBe(480);
    expect(report.totalOvertimeMinutes).toBe(60);
    expect(report.totalPausedMinutes).toBe(60);
    expect(report.totalWorkedMinutes).toBe(540);
    expect(report.totalNormalPayEur).toBe(80);
    expect(report.totalOvertimePayEur).toBe(15);
    expect(report.totalPayEur).toBe(95);
    expect(report.validation.verifiedEntriesCount).toBe(4);
    expect(report.validation.incompleteDaysCount).toBe(0);
  });

  it('regista transferência entre obras preservando horários e segmentando por obra', () => {
    const entries: WorkdayTimeEntryInput[] = [
      {
        id: 't1',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'ENTRADA',
        workplaceId: 'wp-1',
        workplaceName: 'Obra Lisboa Centro',
        recordedAtIso: '2026-11-23T08:00:00.000Z',
        integrityHash: 'h1',
      },
      {
        id: 't2',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'TRANSFERENCIA_OBRA',
        workplaceId: 'wp-2',
        workplaceName: 'Obra Porto Norte',
        previousWorkplaceId: 'wp-1',
        previousWorkplaceName: 'Obra Lisboa Centro',
        recordedAtIso: '2026-11-23T12:00:00.000Z', // 4h na Obra A
        integrityHash: 'h2',
      },
      {
        id: 't3',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'SAIDA',
        workplaceId: 'wp-2',
        workplaceName: 'Obra Porto Norte',
        recordedAtIso: '2026-11-23T18:00:00.000Z', // 6h na Obra B (4h normais + 2h extras)
        integrityHash: 'h3',
      },
    ];

    const fullReport = computeMonthlyWorkdayReport({
      company: TEST_COMPANY,
      periodLabel: '11/2026',
      entries,
      employees: [TEST_EMPLOYEE],
      schedules: [TEST_SCHEDULE],
      workplaces: [TEST_WORKPLACE, TEST_WORKPLACE_B],
      verifyEntryIntegrity: () => 'VERIFIED',
    });

    expect(fullReport.totalTransfersCount).toBe(1);
    expect(fullReport.totalNormalMinutes).toBe(480);
    expect(fullReport.totalOvertimeMinutes).toBe(120);
    expect(fullReport.totalWorkedMinutes).toBe(600);
    expect(fullReport.dailyBreakdowns[0].segments).toHaveLength(2);
    expect(fullReport.dailyBreakdowns[0].segments[0]).toMatchObject({
      workplaceId: 'wp-1',
      startTimeHHMM: '08:00',
      endTimeHHMM: '12:00',
      minutes: 240,
      normalMinutes: 240,
      overtimeMinutes: 0,
    });
    expect(fullReport.dailyBreakdowns[0].segments[1]).toMatchObject({
      workplaceId: 'wp-2',
      startTimeHHMM: '12:00',
      endTimeHHMM: '18:00',
      minutes: 360,
      normalMinutes: 240,
      overtimeMinutes: 120,
    });
    expect(fullReport.workplaceSummaries).toHaveLength(2);

    const portoReport = computeMonthlyWorkdayReport({
      company: TEST_COMPANY,
      periodLabel: '11/2026',
      entries,
      employees: [TEST_EMPLOYEE],
      schedules: [TEST_SCHEDULE],
      workplaces: [TEST_WORKPLACE, TEST_WORKPLACE_B],
      filterWorkplaceId: 'wp-2',
      verifyEntryIntegrity: () => 'VERIFIED',
    });

    expect(portoReport.totalNormalMinutes).toBe(240);
    expect(portoReport.totalOvertimeMinutes).toBe(120);
    expect(portoReport.totalWorkedMinutes).toBe(360);
    expect(portoReport.dailyBreakdowns[0].segments).toHaveLength(1);
    expect(portoReport.dailyBreakdowns[0].segments[0].workplaceId).toBe('wp-2');
  });

  it('preserva o histórico de remuneração sem alterar retroativamente períodos anteriores', () => {
    const rateHistory: WorkdayCompensationRateInput[] = [
      {
        id: 'rate-base',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        normalHourlyRateEur: 10,
        overtimeHourlyRateEur: 15,
        effectiveFromDate: '2000-01-01',
        createdAtIso: '2026-11-01T08:00:00.000Z',
      },
      {
        id: 'rate-new',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        normalHourlyRateEur: 12,
        overtimeHourlyRateEur: 18,
        effectiveFromDate: '2026-11-16',
        createdAtIso: '2026-11-15T10:00:00.000Z',
      },
    ];

    const entries: WorkdayTimeEntryInput[] = [
      // Dia 2026-11-10 (terça): antes da alteração -> 8h * 10 € + 1h * 15 € = 95 €
      {
        id: 'r1',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'ENTRADA',
        recordedAtIso: '2026-11-10T09:00:00.000Z',
        integrityHash: 'h1',
      },
      {
        id: 'r2',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'SAIDA',
        recordedAtIso: '2026-11-10T18:00:00.000Z',
        integrityHash: 'h2',
      },
      // Dia 2026-11-18 (quarta): após início de validade -> 8h * 12 € + 1h * 18 € = 114 €
      {
        id: 'r3',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'ENTRADA',
        recordedAtIso: '2026-11-18T09:00:00.000Z',
        integrityHash: 'h3',
      },
      {
        id: 'r4',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'SAIDA',
        recordedAtIso: '2026-11-18T18:00:00.000Z',
        integrityHash: 'h4',
      },
    ];

    const report = computeMonthlyWorkdayReport({
      company: TEST_COMPANY,
      periodLabel: '11/2026',
      entries,
      employees: [
        {
          ...TEST_EMPLOYEE,
          normalHourlyRateEur: 12,
          overtimeHourlyRateEur: 18,
          rateEffectiveFrom: '2026-11-16',
        },
      ],
      schedules: [TEST_SCHEDULE],
      workplaces: [TEST_WORKPLACE],
      compensationRates: rateHistory,
      verifyEntryIntegrity: () => 'VERIFIED',
    });

    const day10 = report.dailyBreakdowns.find((d) => d.dateKey === '2026-11-10');
    const day18 = report.dailyBreakdowns.find((d) => d.dateKey === '2026-11-18');
    expect(day10?.appliedNormalHourlyRateEur).toBe(10);
    expect(day10?.appliedOvertimeHourlyRateEur).toBe(15);
    expect(day10?.totalPayEur).toBe(95);
    expect(day18?.appliedNormalHourlyRateEur).toBe(12);
    expect(day18?.appliedOvertimeHourlyRateEur).toBe(18);
    expect(day18?.totalPayEur).toBe(114);
    expect(report.totalPayEur).toBe(209);
  });

  it('isola registos de outras empresas e sinaliza turno incompleto', () => {
    const entries: WorkdayTimeEntryInput[] = [
      {
        id: 'e-valid',
        companyId: 'comp-1',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'ENTRADA',
        recordedAtIso: '2026-11-23T09:20:00.000Z',
        integrityHash: 'hash-1',
      },
      {
        id: 'e-other-company',
        companyId: 'comp-outra',
        employeeUid: 'uid-1',
        employeeName: 'João Silva',
        type: 'SAIDA',
        recordedAtIso: '2026-11-23T18:00:00.000Z',
        integrityHash: 'hash-2',
      },
    ];

    const report = computeMonthlyWorkdayReport({
      company: TEST_COMPANY,
      periodLabel: '11/2026',
      entries,
      employees: [TEST_EMPLOYEE],
      schedules: [TEST_SCHEDULE],
      workplaces: [TEST_WORKPLACE],
      verifyEntryIntegrity: () => 'VERIFIED',
    });

    expect(report.validation.totalEntriesCount).toBe(1);
    expect(report.validation.incompleteDaysCount).toBe(1);
    expect(report.dailyBreakdowns[0].lateMinutes).toBe(20);
    expect(report.dailyBreakdowns[0].incompleteShift).toBe(true);
  });
});

describe('Casos adversariais das regras Firestore', () => {
  it('mantém todos os 22 cenários de segurança definidos como PERMISSION_DENIED', () => {
    expect(DIRTY_DOZEN_CASES.length).toBeGreaterThanOrEqual(22);
    for (const testCase of DIRTY_DOZEN_CASES) {
      expect(testCase.expected).toBe('PERMISSION_DENIED');
    }
  });
});
