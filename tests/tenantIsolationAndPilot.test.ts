import { describe, expect, it } from 'vitest';
import { evaluateTenantEndpointAccess } from '../shared/tenantAuthz';
import { computeMonthlyWorkdayReport } from '../shared/workdayEngine';
import {
  mapFirebaseAuthError,
  extractFirebaseAuthErrorCode,
} from '../src/utils/firebaseAuthErrors';
import { evaluateGeofenceLocally, getAllowedNextEntryTypes } from '../src/utils/geolocation';
import { WorkplaceRecord } from '../src/types/domain';

describe('Isolamento multiempresa e controlo de acesso da API (tenantAuthz)', () => {
  const activeCompany = { id: 'emp-a', status: 'ATIVA' };
  const suspendedCompany = { id: 'emp-b', status: 'SUSPENSA' };

  it('rejeita conta sem perfil ativo, suspensa ou com acesso excluído', () => {
    expect(
      evaluateTenantEndpointAccess({
        callerProfile: null,
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'ANY_ACTIVE_MEMBER',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'PROFILE_INACTIVE' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'u-del',
          role: 'FUNCIONARIO',
          companyId: 'emp-a',
          active: false,
          accessDeleted: true,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'ANY_ACTIVE_MEMBER',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'PROFILE_DELETED' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'u-susp',
          role: 'ADMINISTRADOR',
          companyId: 'emp-a',
          active: false,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'ADMIN_OR_SUPERADMIN',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'PROFILE_INACTIVE' });
  });

  it('impede acesso cruzado entre empresas (colaborador e administrador)', () => {
    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'func-b',
          role: 'FUNCIONARIO',
          companyId: 'emp-b',
          active: true,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'ANY_ACTIVE_MEMBER',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'CROSS_TENANT_DENIED' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'admin-b',
          role: 'ADMINISTRADOR',
          companyId: 'emp-b',
          active: true,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'ADMIN_OR_SUPERADMIN',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'CROSS_TENANT_DENIED' });
  });

  it('impede colaborador de aceder a operações administrativas ou dados de terceiros', () => {
    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'func-a1',
          role: 'FUNCIONARIO',
          companyId: 'emp-a',
          active: true,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'ADMIN_OR_SUPERADMIN',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'ROLE_FORBIDDEN' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'func-a1',
          role: 'FUNCIONARIO',
          companyId: 'emp-a',
          active: true,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'SELF_OR_ADMIN',
        requestedEmployeeUid: 'func-a2',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'CROSS_EMPLOYEE_DENIED' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'func-a1',
          role: 'FUNCIONARIO',
          companyId: 'emp-a',
          active: true,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'SELF_OR_ADMIN',
        requestedEmployeeUid: null,
      })
    ).toMatchObject({
      allowed: true,
      statusCode: 200,
      code: 'OK',
      effectiveEmployeeUid: 'func-a1',
    });
  });

  it('bloqueia empresa suspensa ou inexistente e permite administrador/superadministrador ativos', () => {
    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'admin-b',
          role: 'ADMINISTRADOR',
          companyId: 'emp-b',
          active: true,
        },
        targetCompanyId: 'emp-b',
        company: suspendedCompany,
        requirement: 'ANY_ACTIVE_MEMBER',
      })
    ).toMatchObject({ allowed: false, statusCode: 403, code: 'COMPANY_SUSPENDED' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'super-1',
          role: 'SUPERADMIN',
          companyId: null,
          active: true,
        },
        targetCompanyId: 'emp-404',
        company: null,
        requirement: 'ADMIN_OR_SUPERADMIN',
      })
    ).toMatchObject({ allowed: false, statusCode: 404, code: 'COMPANY_NOT_FOUND' });

    expect(
      evaluateTenantEndpointAccess({
        callerProfile: {
          uid: 'admin-a',
          role: 'ADMINISTRADOR',
          companyId: 'emp-a',
          active: true,
        },
        targetCompanyId: 'emp-a',
        company: activeCompany,
        requirement: 'ADMIN_OR_SUPERADMIN',
      })
    ).toMatchObject({ allowed: true, statusCode: 200, code: 'OK' });
  });
});

describe('Mapeamento de erros Firebase Auth em português (pt-PT)', () => {
  it('traduz auth/operation-not-allowed e nunca expõe mensagens brutas auth/*', () => {
    const errWithCode = Object.assign(new Error('Firebase: Error (auth/operation-not-allowed).'), {
      code: 'auth/operation-not-allowed',
    });
    const mapped = mapFirebaseAuthError(errWithCode, 'PROVISION');
    expect(mapped).toContain('E-mail/Palavra-passe');
    expect(mapped).toContain('Firebase Authentication');
    expect(mapped).not.toContain('Firebase: Error');

    const rawOnlyErr = new Error('Firebase: Error (auth/email-already-in-use).');
    expect(extractFirebaseAuthErrorCode(rawOnlyErr)).toBe('auth/email-already-in-use');
    expect(mapFirebaseAuthError(rawOnlyErr, 'PROVISION')).toContain('Já existe uma conta');

    const unknownAuthErr = new Error('Firebase: Error (auth/internal-error).');
    expect(mapFirebaseAuthError(unknownAuthErr, 'LOGIN')).toBe(
      'Credenciais inválidas ou conta sem acesso autorizado.'
    );
  });
});

describe('Fluxo completo de piloto em produção (sequência, GPS e espelho)', () => {
  const workplace: WorkplaceRecord = {
    id: 'obra-lisboa',
    companyId: 'emp-piloto',
    name: 'Obra Marquês de Pombal',
    address: 'Av. da Liberdade 200',
    city: 'Lisboa',
    latitude: 38.7253,
    longitude: -9.15,
    radiusMeters: 120,
    active: true,
    adminUids: ['admin-piloto'],
  };

  it('valida sequência diária Entrada -> Pausa -> Retorno -> Saída, GPS e apuramento em EUR', () => {
    expect(getAllowedNextEntryTypes(null)).toEqual(['ENTRADA']);
    expect(getAllowedNextEntryTypes('ENTRADA')).toEqual([
      'PAUSA_INICIO',
      'TRANSFERENCIA_OBRA',
      'SAIDA',
    ]);
    expect(getAllowedNextEntryTypes('PAUSA_INICIO')).toEqual(['PAUSA_FIM']);
    expect(getAllowedNextEntryTypes('PAUSA_FIM')).toEqual([
      'PAUSA_INICIO',
      'TRANSFERENCIA_OBRA',
      'SAIDA',
    ]);
    expect(getAllowedNextEntryTypes('SAIDA')).toEqual(['ENTRADA']);

    const insideGps = evaluateGeofenceLocally(
      {
        latitude: 38.72535,
        longitude: -9.15005,
        accuracyMeters: 12,
        capturedAtIso: '2026-11-24T09:00:00.000Z',
      },
      [workplace],
      ['obra-lisboa']
    );
    expect(insideGps.authorized).toBe(true);
    expect(insideGps.reason).toBe('INSIDE');

    const outsideGps = evaluateGeofenceLocally(
      {
        latitude: 38.735,
        longitude: -9.15,
        accuracyMeters: 10,
        capturedAtIso: '2026-11-24T09:00:00.000Z',
      },
      [workplace],
      ['obra-lisboa']
    );
    expect(outsideGps.authorized).toBe(false);
    expect(outsideGps.reason).toBe('OUTSIDE');

    const report = computeMonthlyWorkdayReport({
      company: {
        id: 'emp-piloto',
        name: 'Piloto Construções Lda',
        nif: '501234567',
        toleranceMinutes: 10,
        normalHourlyRateEur: 9.5,
        overtimeHourlyRateEur: 14.25,
      },
      periodLabel: '11/2026',
      employees: [
        {
          id: 'emp-doc-1',
          companyId: 'emp-piloto',
          uid: 'func-piloto-1',
          fullName: 'Carlos Mendes',
          jobTitle: 'Técnico',
          workplaceId: 'obra-lisboa',
          workplaceIds: ['obra-lisboa'],
          scheduleId: 'sched-piloto',
          status: 'ATIVO',
        },
      ],
      schedules: [
        {
          id: 'sched-piloto',
          companyId: 'emp-piloto',
          name: 'Geral 40h',
          startTime: '09:00',
          endTime: '18:00',
          breakMinutes: 60,
          dailyMinutes: 480,
          workDays: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
          active: true,
        },
      ],
      workplaces: [{ id: 'obra-lisboa', companyId: 'emp-piloto', name: 'Obra Marquês de Pombal' }],
      entries: [
        {
          id: 'p1',
          companyId: 'emp-piloto',
          employeeUid: 'func-piloto-1',
          employeeName: 'Carlos Mendes',
          type: 'ENTRADA',
          workplaceId: 'obra-lisboa',
          workplaceName: 'Obra Marquês de Pombal',
          recordedAtIso: '2026-11-24T09:00:00.000Z',
          integrityHash: 'h1',
        },
        {
          id: 'p2',
          companyId: 'emp-piloto',
          employeeUid: 'func-piloto-1',
          employeeName: 'Carlos Mendes',
          type: 'PAUSA_INICIO',
          workplaceId: 'obra-lisboa',
          workplaceName: 'Obra Marquês de Pombal',
          recordedAtIso: '2026-11-24T13:00:00.000Z',
          integrityHash: 'h2',
        },
        {
          id: 'p3',
          companyId: 'emp-piloto',
          employeeUid: 'func-piloto-1',
          employeeName: 'Carlos Mendes',
          type: 'PAUSA_FIM',
          workplaceId: 'obra-lisboa',
          workplaceName: 'Obra Marquês de Pombal',
          recordedAtIso: '2026-11-24T14:00:00.000Z',
          integrityHash: 'h3',
        },
        {
          id: 'p4',
          companyId: 'emp-piloto',
          employeeUid: 'func-piloto-1',
          employeeName: 'Carlos Mendes',
          type: 'SAIDA',
          workplaceId: 'obra-lisboa',
          workplaceName: 'Obra Marquês de Pombal',
          recordedAtIso: '2026-11-24T18:00:00.000Z',
          integrityHash: 'h4',
        },
      ],
      validatedByServer: true,
      verifyEntryIntegrity: () => 'VERIFIED',
    });

    expect(report.totalWorkedMinutes).toBe(480);
    expect(report.totalPausedMinutes).toBe(60);
    expect(report.totalNormalPayEur).toBe(76);
    expect(report.totalOvertimePayEur).toBe(0);
    expect(report.totalPayEur).toBe(76);
    expect(report.validation.incompleteDaysCount).toBe(0);
  });
});
