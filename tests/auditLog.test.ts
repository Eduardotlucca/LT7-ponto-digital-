import { describe, expect, it } from 'vitest';
import { AuditLogRecord } from '../src/types/domain';
import {
  buildAuditCsvContent,
  filterAuditLogs,
  getAuditActionMeta,
  parseAuditTimestamp,
} from '../src/utils/auditLog';

const SAMPLE_LOGS: AuditLogRecord[] = [
  {
    id: 'log-1',
    companyId: 'comp-1',
    actorUid: 'adm-1',
    actorRole: 'ADMINISTRADOR',
    actorName: 'Carlos Mendes',
    actorUsername: 'carlos.mendes',
    action: 'FUNCIONARIO_ATUALIZADO',
    targetCollection: 'employees',
    targetId: 'emp-101',
    summary: 'Ficha de João Silva atualizada (obras: Obra Lisboa Centro).',
    adminUids: ['adm-1'],
    createdAt: '2026-11-23T10:15:00.000Z',
  },
  {
    id: 'log-2',
    companyId: 'comp-1',
    actorUid: 'adm-1',
    actorRole: 'ADMINISTRADOR',
    actorName: 'Carlos Mendes',
    actorUsername: 'carlos.mendes',
    action: 'HORARIO_ATUALIZADO',
    targetCollection: 'schedules',
    targetId: 'sched-9',
    summary: 'Jornada "Turno Obra" alterada para 08:00-17:00.',
    adminUids: ['adm-1'],
    createdAt: { toDate: () => new Date('2026-11-22T09:00:00.000Z') },
  },
  {
    id: 'log-3',
    companyId: 'comp-1',
    actorUid: 'adm-2',
    actorRole: 'ADMINISTRADOR',
    actorName: 'Ana Ferreira',
    actorUsername: 'ana.ferreira',
    action: 'ADMIN_ACESSO_PAINEL',
    targetCollection: 'users',
    targetId: 'adm-2',
    summary: 'Acesso administrativo iniciado no painel.',
    adminUids: ['adm-1', 'adm-2'],
    createdAt: '2026-11-23T08:00:00.000Z',
  },
  {
    id: 'log-4',
    companyId: 'comp-1',
    actorUid: 'adm-1',
    actorRole: 'ADMINISTRADOR',
    actorName: '=SUM(1+1)',
    action: 'FUNCIONARIO_HORARIO_ATUALIZADO',
    targetCollection: 'employees',
    targetId: 'emp-102',
    summary: 'Horário alterado para Turno Noite.',
    adminUids: ['adm-1'],
    createdAt: '2026-10-01T12:00:00.000Z',
  },
];

describe('Utilitários do Registo de Auditoria (auditLog)', () => {
  it('classifica corretamente ações sensíveis de colaboradores, horários e segurança', () => {
    const empEdit = getAuditActionMeta('FUNCIONARIO_ATUALIZADO', 'employees');
    expect(empEdit.category).toBe('EMPLOYEES');
    expect(empEdit.severity).toBe('CRITICAL');
    expect(empEdit.sensitive).toBe(true);

    const schedChange = getAuditActionMeta('HORARIO_ATUALIZADO', 'schedules');
    expect(schedChange.category).toBe('SCHEDULES');
    expect(schedChange.sensitive).toBe(true);

    const empSchedChange = getAuditActionMeta('FUNCIONARIO_HORARIO_ATUALIZADO', 'employees');
    expect(empSchedChange.category).toBe('SCHEDULES');
    expect(empSchedChange.sensitive).toBe(true);

    const routineAccess = getAuditActionMeta('ADMIN_ACESSO_PAINEL', 'users');
    expect(routineAccess.category).toBe('SECURITY');
    expect(routineAccess.sensitive).toBe(false);

    for (const action of [
      'FUNCIONARIO_ACESSO_CRIADO',
      'FUNCIONARIO_ACESSO_SUSPENSO',
      'FUNCIONARIO_ACESSO_REATIVADO',
      'FUNCIONARIO_PASSWORD_REDEFINIDA',
      'FUNCIONARIO_ACESSO_EXCLUIDO',
    ]) {
      const meta = getAuditActionMeta(action, 'users');
      expect(meta.category).toBe('SECURITY');
      expect(meta.severity).toBe('CRITICAL');
      expect(meta.sensitive).toBe(true);
    }
  });

  it('converte diferentes formatos de timestamp Firestore e ISO', () => {
    expect(parseAuditTimestamp('2026-11-23T10:15:00.000Z')?.toISOString()).toBe(
      '2026-11-23T10:15:00.000Z'
    );
    expect(
      parseAuditTimestamp({ toDate: () => new Date('2026-11-22T09:00:00.000Z') })?.toISOString()
    ).toBe('2026-11-22T09:00:00.000Z');
    expect(parseAuditTimestamp({ seconds: 1700000000 })?.getTime()).toBe(1700000000 * 1000);
    expect(parseAuditTimestamp(null)).toBeNull();
  });

  it('filtra por categoria, sensibilidade, período e pesquisa', () => {
    const now = new Date('2026-11-23T15:00:00.000Z');

    const sensitiveRecent = filterAuditLogs({
      logs: SAMPLE_LOGS,
      category: 'ALL',
      sensitiveOnly: true,
      period: '30D',
      searchTerm: '',
      now,
    });
    expect(sensitiveRecent.map((l) => l.id)).toEqual(['log-1', 'log-2']);

    const scheduleLogs = filterAuditLogs({
      logs: SAMPLE_LOGS,
      category: 'SCHEDULES',
      sensitiveOnly: true,
      period: 'ALL',
      searchTerm: '',
      now,
    });
    expect(scheduleLogs.map((l) => l.id)).toEqual(['log-2', 'log-4']);

    const searched = filterAuditLogs({
      logs: SAMPLE_LOGS,
      category: 'ALL',
      sensitiveOnly: false,
      period: 'ALL',
      searchTerm: 'joão silva',
      now,
    });
    expect(searched.map((l) => l.id)).toEqual(['log-1']);
  });

  it('gera CSV de auditoria protegido contra injeção de fórmulas', () => {
    const csv = buildAuditCsvContent(SAMPLE_LOGS);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Perfil de funcionário editado');
    expect(csv).toContain('"\'=SUM(1+1)"');
  });
});
