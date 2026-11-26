import { describe, expect, it } from 'vitest';
import {
  evaluatePunchSubmissionAuthority,
  evaluateTenantEndpointAccess,
} from '../shared/tenantAuthz';
import { computeMonthlyWorkdayReport } from '../shared/workdayEngine';
import {
  buildAdministrativeAccessBannerText,
  createImpersonationSessionPayload,
  formatImpersonationDuration,
  isRealMutationAllowed,
} from '../src/services/impersonation';
import { getEmployeeAssignedWorkplaceIds, WorkplaceRecord } from '../src/types/domain';
import { evaluateGeofenceLocally, getAllowedNextEntryTypes } from '../src/utils/geolocation';
import { computeLiveWorkdayState, formatElapsedHHMMSS } from '../src/utils/workdayTimer';

describe('Acesso administrativo do Superadministrador a empresas e funcionários', () => {
  const superadminActor = {
    uid: 'super-uid-1',
    fullName: 'Lucas Torres',
    role: 'SUPERADMIN' as const,
  };

  const companyA = {
    id: 'emp-a',
    name: 'Obras Norte Lda',
    adminUids: ['admin-a1'],
  };

  const companyB = {
    id: 'emp-b',
    name: 'Construções Sul SA',
    adminUids: ['admin-b1'],
  };

  const employeeA1 = {
    id: 'emp-doc-a1',
    uid: 'func-a1',
    fullName: 'João Silva',
    username: 'joao.silva',
    jobTitle: 'Pedreiro',
  };

  const employeeB1 = {
    id: 'emp-doc-b1',
    uid: 'func-b1',
    fullName: 'Maria Costa',
    username: 'maria.costa',
    jobTitle: 'Encarregada',
  };

  it('permite apenas ao Superadmin iniciar representação mantendo identidade original e faixa obrigatória', () => {
    const session = createImpersonationSessionPayload({
      actor: superadminActor,
      company: companyA,
      employee: employeeA1,
      startedAtIso: '2026-11-24T09:00:00.000Z',
    });

    expect(session.companyId).toBe('emp-a');
    expect(session.employeeId).toBe('emp-doc-a1');
    expect(session.employeeUid).toBe('func-a1');
    expect(session.employeeName).toBe('João Silva');
    expect(session.startedByUid).toBe('super-uid-1');

    expect(buildAdministrativeAccessBannerText(session.employeeName)).toBe(
      'ACESSO ADMINISTRATIVO — Você está visualizando o ambiente de João Silva'
    );

    expect(() =>
      createImpersonationSessionPayload({
        actor: { uid: 'admin-a1', fullName: 'Admin A', role: 'ADMINISTRADOR' },
        company: companyA,
        employee: employeeA1,
      })
    ).toThrow(/Superadministrador/);

    expect(() =>
      createImpersonationSessionPayload({
        actor: { uid: 'func-a1', fullName: 'João Silva', role: 'FUNCIONARIO' },
        company: companyA,
        employee: employeeA1,
      })
    ).toThrow(/Superadministrador/);
  });

  it('permite alternar entre empresas e funcionários e calcula duração ao sair do ambiente', () => {
    const sessionA = createImpersonationSessionPayload({
      actor: superadminActor,
      company: companyA,
      employee: employeeA1,
      startedAtIso: '2026-11-24T09:00:00.000Z',
    });
    const sessionB = createImpersonationSessionPayload({
      actor: superadminActor,
      company: companyB,
      employee: employeeB1,
      startedAtIso: '2026-11-24T09:05:30.000Z',
    });

    expect(sessionA.companyId).toBe('emp-a');
    expect(sessionB.companyId).toBe('emp-b');
    expect(buildAdministrativeAccessBannerText(sessionB.employeeName)).toBe(
      'ACESSO ADMINISTRATIVO — Você está visualizando o ambiente de Maria Costa'
    );

    const endMs = Date.parse('2026-11-24T09:07:15.000Z');
    const duration = formatImpersonationDuration(sessionB.startedAtIso, endMs);
    expect(duration.durationSeconds).toBe(105);
    expect(duration.label).toBe('1 min 45 s');
  });

  it('bloqueia registo real de marcações durante representação administrativa no cliente e no servidor', () => {
    expect(isRealMutationAllowed(true)).toMatchObject({ allowed: false });
    expect(isRealMutationAllowed(false)).toMatchObject({ allowed: true, reason: null });

    const serverBlockedByFlag = evaluatePunchSubmissionAuthority({
      callerProfile: {
        uid: 'super-uid-1',
        role: 'SUPERADMIN',
        companyId: null,
        active: true,
      },
      targetCompanyId: 'emp-a',
      company: { id: 'emp-a', status: 'ATIVA' },
      isImpersonating: true,
      impersonatedEmployeeUid: 'func-a1',
    });
    expect(serverBlockedByFlag).toMatchObject({
      allowed: false,
      statusCode: 403,
      code: 'ROLE_FORBIDDEN',
    });

    const serverBlockedByMismatch = evaluatePunchSubmissionAuthority({
      callerProfile: {
        uid: 'super-uid-1',
        role: 'SUPERADMIN',
        companyId: null,
        active: true,
      },
      targetCompanyId: 'emp-a',
      company: { id: 'emp-a', status: 'ATIVA' },
      isImpersonating: false,
      impersonatedEmployeeUid: 'func-a1',
    });
    expect(serverBlockedByMismatch).toMatchObject({
      allowed: false,
      statusCode: 403,
      code: 'ROLE_FORBIDDEN',
    });

    const realEmployeeAllowed = evaluatePunchSubmissionAuthority({
      callerProfile: {
        uid: 'func-a1',
        role: 'FUNCIONARIO',
        companyId: 'emp-a',
        active: true,
      },
      targetCompanyId: 'emp-a',
      company: { id: 'emp-a', status: 'ATIVA' },
      isImpersonating: false,
      impersonatedEmployeeUid: null,
    });
    expect(realEmployeeAllowed).toMatchObject({ allowed: true, statusCode: 200, code: 'OK' });
  });
});

describe('Isolamento rigoroso do funcionário e multiempresa', () => {
  const activeCompanyA = { id: 'emp-a', status: 'ATIVA' };

  it('impede funcionário de aceder a outros funcionários, outras empresas ou rotas administrativas', () => {
    const funcProfile = {
      uid: 'func-a1',
      role: 'FUNCIONARIO',
      companyId: 'emp-a',
      active: true,
    };

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: funcProfile,
        targetCompanyId: 'emp-a',
        company: activeCompanyA,
        requirement: 'ADMIN_OR_SUPERADMIN',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'ROLE_FORBIDDEN' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: funcProfile,
        targetCompanyId: 'emp-a',
        company: activeCompanyA,
        requirement: 'SELF_OR_ADMIN',
        requestedEmployeeUid: 'func-a2',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'CROSS_EMPLOYEE_DENIED' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: funcProfile,
        targetCompanyId: 'emp-b',
        company: { id: 'emp-b', status: 'ATIVA' },
        requirement: 'SELF_OR_ADMIN',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'CROSS_TENANT_DENIED' });
  });
});

describe('Interface simplificada do funcionário: sequência 4 botões, cronómetro e múltiplas obras', () => {
  it('impõe sequência válida nos 4 botões principais (ENTRADA, PAUSA, RETORNO, SAÍDA)', () => {
    expect(getAllowedNextEntryTypes(null)).toEqual(['ENTRADA']);
    expect(getAllowedNextEntryTypes('ENTRADA')).not.toContain('ENTRADA');
    expect(getAllowedNextEntryTypes('ENTRADA')).not.toContain('PAUSA_FIM');
    expect(getAllowedNextEntryTypes('ENTRADA')).toContain('PAUSA_INICIO');
    expect(getAllowedNextEntryTypes('ENTRADA')).toContain('SAIDA');

    expect(getAllowedNextEntryTypes('PAUSA_INICIO')).toEqual(['PAUSA_FIM']);
    expect(getAllowedNextEntryTypes('PAUSA_FIM')).toContain('SAIDA');
    expect(getAllowedNextEntryTypes('PAUSA_FIM')).toContain('PAUSA_INICIO');
    expect(getAllowedNextEntryTypes('SAIDA')).toEqual(['ENTRADA']);
  });

  it('calcula cronómetro diário ao vivo (HH:MM:SS) e estado atual da jornada sem incluir pausas', () => {
    const emptyState = computeLiveWorkdayState([], Date.parse('2026-11-24T09:00:00.000Z'));
    expect(emptyState.status).toBe('NAO_INICIADA');
    expect(emptyState.formattedWorkedHHMMSS).toBe('00:00:00');

    const workingState = computeLiveWorkdayState(
      [
        {
          type: 'ENTRADA',
          recordedAtIso: '2026-11-24T09:00:00.000Z',
          workplaceId: 'obra-1',
          workplaceName: 'Obra Centro',
        },
      ],
      Date.parse('2026-11-24T10:15:30.000Z')
    );
    expect(workingState.status).toBe('EM_TRABALHO');
    expect(workingState.formattedWorkedHHMMSS).toBe('01:15:30');
    expect(workingState.activeWorkplaceId).toBe('obra-1');

    const pausedState = computeLiveWorkdayState(
      [
        {
          type: 'ENTRADA',
          recordedAtIso: '2026-11-24T09:00:00.000Z',
          workplaceId: 'obra-1',
          workplaceName: 'Obra Centro',
        },
        {
          type: 'PAUSA_INICIO',
          recordedAtIso: '2026-11-24T12:00:00.000Z',
          workplaceId: 'obra-1',
          workplaceName: 'Obra Centro',
        },
      ],
      Date.parse('2026-11-24T12:45:00.000Z')
    );
    expect(pausedState.status).toBe('EM_PAUSA');
    expect(pausedState.formattedWorkedHHMMSS).toBe('03:00:00');
    expect(pausedState.formattedPausedHHMMSS).toBe('00:45:00');

    const closedState = computeLiveWorkdayState(
      [
        { type: 'ENTRADA', recordedAtIso: '2026-11-24T09:00:00.000Z', workplaceId: 'obra-1' },
        { type: 'PAUSA_INICIO', recordedAtIso: '2026-11-24T12:00:00.000Z' },
        { type: 'PAUSA_FIM', recordedAtIso: '2026-11-24T13:00:00.000Z', workplaceId: 'obra-1' },
        { type: 'SAIDA', recordedAtIso: '2026-11-24T18:00:00.000Z', workplaceId: 'obra-1' },
      ],
      Date.parse('2026-11-24T20:00:00.000Z')
    );
    expect(closedState.status).toBe('ENCERRADA');
    expect(closedState.formattedWorkedHHMMSS).toBe('08:00:00');
    expect(closedState.formattedPausedHHMMSS).toBe('01:00:00');
    expect(formatElapsedHHMMSS(0)).toBe('00:00:00');
  });

  it('gere múltiplas obras autorizadas e preserva segmentos anteriores ao transferir de obra', () => {
    const assigned = getEmployeeAssignedWorkplaceIds({
      workplaceId: 'obra-1',
      workplaceIds: ['obra-1', 'obra-2'],
    });
    expect(assigned).toEqual(['obra-1', 'obra-2']);

    const wp1: WorkplaceRecord = {
      id: 'obra-1',
      companyId: 'emp-a',
      name: 'Obra A — Lisboa',
      latitude: 38.7223,
      longitude: -9.1393,
      radiusMeters: 150,
      active: true,
      adminUids: ['admin-a1'],
    };
    const wp2: WorkplaceRecord = {
      id: 'obra-2',
      companyId: 'emp-a',
      name: 'Obra B — Almada',
      latitude: 38.679,
      longitude: -9.1569,
      radiusMeters: 150,
      active: true,
      adminUids: ['admin-a1'],
    };

    const selectedCheck = evaluateGeofenceLocally(
      {
        latitude: 38.6791,
        longitude: -9.1569,
        accuracyMeters: 10,
        capturedAtIso: '2026-11-24T13:00:00.000Z',
      },
      [wp1, wp2],
      assigned,
      30,
      'obra-2'
    );
    expect(selectedCheck.authorized).toBe(true);
    expect(selectedCheck.nearestWorkplace?.id).toBe('obra-2');

    const report = computeMonthlyWorkdayReport({
      company: {
        id: 'emp-a',
        name: 'Obras Norte Lda',
        nif: '501234567',
        toleranceMinutes: 10,
        normalHourlyRateEur: 10,
        overtimeHourlyRateEur: 15,
      },
      periodLabel: '11/2026',
      employees: [
        {
          id: 'emp-doc-1',
          companyId: 'emp-a',
          uid: 'func-a1',
          fullName: 'João Silva',
          workplaceIds: ['obra-1', 'obra-2'],
          status: 'ATIVO',
        },
      ],
      schedules: [],
      workplaces: [
        { id: 'obra-1', companyId: 'emp-a', name: 'Obra A — Lisboa' },
        { id: 'obra-2', companyId: 'emp-a', name: 'Obra B — Almada' },
      ],
      entries: [
        {
          id: 't1',
          companyId: 'emp-a',
          employeeUid: 'func-a1',
          employeeName: 'João Silva',
          type: 'ENTRADA',
          workplaceId: 'obra-1',
          workplaceName: 'Obra A — Lisboa',
          recordedAtIso: '2026-11-24T09:00:00.000Z',
          integrityHash: 'h1',
        },
        {
          id: 't2',
          companyId: 'emp-a',
          employeeUid: 'func-a1',
          employeeName: 'João Silva',
          type: 'TRANSFERENCIA_OBRA',
          workplaceId: 'obra-2',
          workplaceName: 'Obra B — Almada',
          recordedAtIso: '2026-11-24T12:00:00.000Z',
          integrityHash: 'h2',
        },
        {
          id: 't3',
          companyId: 'emp-a',
          employeeUid: 'func-a1',
          employeeName: 'João Silva',
          type: 'SAIDA',
          workplaceId: 'obra-2',
          workplaceName: 'Obra B — Almada',
          recordedAtIso: '2026-11-24T17:00:00.000Z',
          integrityHash: 'h3',
        },
      ],
    });

    const empSummary = report.employeeSummaries[0];
    expect(empSummary.totalMinutes).toBe(480);
    expect(empSummary.workplaceBreakdowns).toHaveLength(2);
    expect(
      empSummary.workplaceBreakdowns.find((b) => b.workplaceId === 'obra-1')?.totalMinutes
    ).toBe(180);
    expect(
      empSummary.workplaceBreakdowns.find((b) => b.workplaceId === 'obra-2')?.totalMinutes
    ).toBe(300);
  });
});
