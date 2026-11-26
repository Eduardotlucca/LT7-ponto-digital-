import { AuditLogRecord, UserRole } from '../types/domain';
import { formatDateTimePT } from './formatters';

export type AuditCategory = 'EMPLOYEES' | 'SCHEDULES' | 'COMPENSATION' | 'SECURITY' | 'COMPLIANCE';

export type AuditSeverity = 'CRITICAL' | 'CHANGE' | 'INFO';

export interface AuditActionMeta {
  label: string;
  category: AuditCategory;
  severity: AuditSeverity;
  sensitive: boolean;
}

export const AUDIT_CATEGORY_LABELS: Record<'ALL' | AuditCategory, string> = {
  ALL: 'Todos',
  EMPLOYEES: 'Funcionários',
  SCHEDULES: 'Horários',
  COMPENSATION: 'Remunerações',
  SECURITY: 'Segurança e Admins',
  COMPLIANCE: 'Ponto e Conformidade',
};

const ACTION_CATALOG: Record<string, AuditActionMeta> = {
  FUNCIONARIO_REGISTADO: {
    label: 'Novo funcionário registado',
    category: 'EMPLOYEES',
    severity: 'CHANGE',
    sensitive: true,
  },
  FUNCIONARIO_ATUALIZADO: {
    label: 'Perfil de funcionário editado',
    category: 'EMPLOYEES',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_LOCAL_ATUALIZADO: {
    label: 'Obras do funcionário alteradas',
    category: 'EMPLOYEES',
    severity: 'CHANGE',
    sensitive: true,
  },
  FUNCIONARIO_HORARIO_ATUALIZADO: {
    label: 'Horário do funcionário alterado',
    category: 'SCHEDULES',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_ACESSO_CRIADO: {
    label: 'Acesso ao aplicativo criado',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_ACESSO_ATIVADO: {
    label: 'Acesso do funcionário ativado',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_ACESSO_REATIVADO: {
    label: 'Acesso do funcionário reativado',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_ACESSO_DESATIVADO: {
    label: 'Acesso do funcionário desativado',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_ACESSO_SUSPENSO: {
    label: 'Acesso do funcionário suspenso',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_ACESSO_EXCLUIDO: {
    label: 'Acesso do funcionário excluído',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_PASSWORD_REDEFINIDA: {
    label: 'Palavra-passe de funcionário redefinida',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_ALTERACAO_PASSWORD_FORCADA: {
    label: 'Troca de palavra-passe forçada',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  FUNCIONARIO_PASSWORD_ALTERADA: {
    label: 'Palavra-passe alterada pelo funcionário',
    category: 'SECURITY',
    severity: 'CHANGE',
    sensitive: true,
  },
  FUNCIONARIO_ACESSO_APP: {
    label: 'Início de sessão na aplicação',
    category: 'SECURITY',
    severity: 'INFO',
    sensitive: false,
  },
  EQUIPA_OBRA_ATUALIZADA: {
    label: 'Equipa da obra atualizada',
    category: 'EMPLOYEES',
    severity: 'CHANGE',
    sensitive: true,
  },
  HORARIO_CRIADO: {
    label: 'Nova jornada configurada',
    category: 'SCHEDULES',
    severity: 'CHANGE',
    sensitive: true,
  },
  HORARIO_ATUALIZADO: {
    label: 'Jornada de trabalho editada',
    category: 'SCHEDULES',
    severity: 'CRITICAL',
    sensitive: true,
  },
  HORARIO_ESTADO_ALTERADO: {
    label: 'Estado de jornada alterado',
    category: 'SCHEDULES',
    severity: 'CRITICAL',
    sensitive: true,
  },
  REMUNERACAO_ATUALIZADA: {
    label: 'Remuneração horária atualizada',
    category: 'COMPENSATION',
    severity: 'CRITICAL',
    sensitive: true,
  },
  REMUNERACAO_ATUALIZADA_LOTE: {
    label: 'Alteração em lote de remuneração',
    category: 'COMPENSATION',
    severity: 'CRITICAL',
    sensitive: true,
  },
  ADMIN_CRIADO: {
    label: 'Novo administrador criado',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  ADMIN_ATIVADO: {
    label: 'Administrador ativado',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  ADMIN_DESATIVADO: {
    label: 'Administrador desativado',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  ADMIN_PASSWORD_ATUALIZADA: {
    label: 'Palavra-passe atualizada',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  ADMIN_ACESSO_PAINEL: {
    label: 'Acesso ao painel administrativo',
    category: 'SECURITY',
    severity: 'INFO',
    sensitive: false,
  },
  EMPRESA_CONFIGURACAO_ATUALIZADA: {
    label: 'Configurações da empresa alteradas',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  LOCAL_TRABALHO_CRIADO: {
    label: 'Nova obra/local criado',
    category: 'COMPLIANCE',
    severity: 'CHANGE',
    sensitive: true,
  },
  LOCAL_TRABALHO_ATUALIZADO: {
    label: 'Obra/local e perímetro editados',
    category: 'COMPLIANCE',
    severity: 'CRITICAL',
    sensitive: true,
  },
  CORRECAO_PONTO_REGISTADA: {
    label: 'Correção manual de ponto',
    category: 'COMPLIANCE',
    severity: 'CRITICAL',
    sensitive: true,
  },
  PONTO_BLOQUEADO_GPS: {
    label: 'Marcação bloqueada por GPS/perímetro',
    category: 'COMPLIANCE',
    severity: 'CRITICAL',
    sensitive: true,
  },
  ESPELHO_PONTO_FECHADO: {
    label: 'Espelho mensal fechado',
    category: 'COMPLIANCE',
    severity: 'CRITICAL',
    sensitive: true,
  },
  ESPELHO_PONTO_ATUALIZADO: {
    label: 'Espelho mensal reaberto/atualizado',
    category: 'COMPLIANCE',
    severity: 'CRITICAL',
    sensitive: true,
  },
  RELATORIO_PDF_GERADO: {
    label: 'Relatório oficial PDF gerado',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  NOTIFICACOES_PUSH_ATIVADAS: {
    label: 'Lembretes Push ativados',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  NOTIFICACOES_PUSH_DESATIVADAS: {
    label: 'Lembretes Push desativados',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  LEMBRETES_PUSH_ENVIADOS: {
    label: 'Envio em lote de lembretes Push',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  LEMBRETE_PUSH_INDIVIDUAL: {
    label: 'Lembrete Push individual enviado',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  PONTO_ENTRADA: {
    label: 'Marcação de entrada',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  PONTO_PAUSA_INICIO: {
    label: 'Início de pausa',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  PONTO_PAUSA_FIM: {
    label: 'Fim de pausa',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  PONTO_TRANSFERENCIA_OBRA: {
    label: 'Transferência entre obras',
    category: 'COMPLIANCE',
    severity: 'CHANGE',
    sensitive: true,
  },
  PONTO_SAIDA: {
    label: 'Marcação de saída',
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  },
  SUPERADMIN_ACESSO_AMBIENTE_INICIO: {
    label: 'Acesso administrativo ao ambiente do funcionário',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  SUPERADMIN_ACESSO_AMBIENTE_FIM: {
    label: 'Saída do acesso administrativo ao ambiente',
    category: 'SECURITY',
    severity: 'CRITICAL',
    sensitive: true,
  },
  SUPERADMIN_ACESSO_PAINEL_EMPRESA: {
    label: 'Acesso administrativo ao painel da empresa',
    category: 'SECURITY',
    severity: 'CHANGE',
    sensitive: true,
  },
  JUSTIFICACAO_SUBMETIDA: {
    label: 'Justificação submetida pelo funcionário',
    category: 'COMPLIANCE',
    severity: 'CHANGE',
    sensitive: true,
  },
};

export function parseAuditTimestamp(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    const converted = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(converted.getTime()) ? null : converted;
  }
  if (typeof (value as { seconds?: number }).seconds === 'number') {
    const secs = (value as { seconds: number }).seconds;
    const parsed = new Date(secs * 1000);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export function getAuditActionMeta(action: string, targetCollection?: string): AuditActionMeta {
  const known = ACTION_CATALOG[action];
  if (known) return known;

  if (action.startsWith('OCORRENCIA_')) {
    const suffix = action.replace('OCORRENCIA_', '').toLowerCase();
    return {
      label: `Ocorrência ${suffix}`,
      category: 'COMPLIANCE',
      severity: 'CHANGE',
      sensitive: true,
    };
  }

  if (action.startsWith('FUNCIONARIO_') || targetCollection === 'employees') {
    return {
      label: action.replaceAll('_', ' ').toLowerCase(),
      category: 'EMPLOYEES',
      severity: 'CHANGE',
      sensitive: true,
    };
  }

  if (action.startsWith('HORARIO_') || targetCollection === 'schedules') {
    return {
      label: action.replaceAll('_', ' ').toLowerCase(),
      category: 'SCHEDULES',
      severity: 'CHANGE',
      sensitive: true,
    };
  }

  if (action.startsWith('REMUNERACAO_') || targetCollection === 'compensationRates') {
    return {
      label: action.replaceAll('_', ' ').toLowerCase(),
      category: 'COMPENSATION',
      severity: 'CRITICAL',
      sensitive: true,
    };
  }

  if (
    action.startsWith('ADMIN_') ||
    action.startsWith('EMPRESA_') ||
    action.startsWith('UTILIZADOR_')
  ) {
    return {
      label: action.replaceAll('_', ' ').toLowerCase(),
      category: 'SECURITY',
      severity: 'CRITICAL',
      sensitive: true,
    };
  }

  return {
    label: action.replaceAll('_', ' '),
    category: 'COMPLIANCE',
    severity: 'INFO',
    sensitive: false,
  };
}

export function formatActorRoleLabel(role: UserRole): string {
  if (role === 'SUPERADMIN') return 'Superadministrador';
  if (role === 'ADMINISTRADOR') return 'Administrador';
  return 'Funcionário';
}

export function formatTargetCollectionLabel(collectionName: string): string {
  const labels: Record<string, string> = {
    employees: 'Funcionários',
    schedules: 'Jornadas e horários',
    workplaces: 'Obras e locais',
    compensationRates: 'Remunerações',
    users: 'Utilizadores / Admins',
    appUsernames: 'Nomes de utilizador',
    companies: 'Empresa',
    timeEntries: 'Registos de ponto',
    workplaceTransfers: 'Transferências de obra',
    timesheets: 'Espelhos de ponto',
    occurrences: 'Ocorrências',
    reports: 'Relatórios PDF',
    pushSubscriptions: 'Notificações Push',
  };
  return labels[collectionName] ?? collectionName;
}

export type AuditPeriodFilter = 'ALL' | 'TODAY' | '7D' | '30D';

export interface FilterAuditLogsParams {
  logs: AuditLogRecord[];
  category: 'ALL' | AuditCategory;
  sensitiveOnly: boolean;
  period: AuditPeriodFilter;
  searchTerm: string;
  now?: Date;
}

export function filterAuditLogs(params: FilterAuditLogsParams): AuditLogRecord[] {
  const { logs, category, sensitiveOnly, period, searchTerm, now = new Date() } = params;
  const term = searchTerm.trim().toLowerCase();

  let cutoffMs: number | null = null;
  if (period === 'TODAY') {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    cutoffMs = startOfDay.getTime();
  } else if (period === '7D') {
    cutoffMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  } else if (period === '30D') {
    cutoffMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  }

  return logs.filter((log) => {
    const meta = getAuditActionMeta(log.action, log.targetCollection);

    if (category !== 'ALL' && meta.category !== category) {
      return false;
    }

    if (sensitiveOnly && !meta.sensitive) {
      return false;
    }

    if (cutoffMs !== null) {
      const dt = parseAuditTimestamp(log.createdAt);
      if (!dt || dt.getTime() < cutoffMs) {
        return false;
      }
    }

    if (term.length > 0) {
      const haystack = [
        log.actorName ?? '',
        log.actorUsername ? `@${log.actorUsername}` : '',
        log.actorUid,
        log.action,
        meta.label,
        AUDIT_CATEGORY_LABELS[meta.category],
        log.targetCollection,
        formatTargetCollectionLabel(log.targetCollection),
        log.targetId,
        log.summary,
      ]
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(term)) {
        return false;
      }
    }

    return true;
  });
}

function escapeCsvCell(raw: string): string {
  const normalized = raw.replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(normalized) ? `'${normalized}` : normalized;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildAuditCsvContent(logs: AuditLogRecord[]): string {
  const headers = [
    'Data/Hora (Lisboa)',
    'Responsavel',
    'Utilizador',
    'Perfil',
    'UID Responsavel',
    'Categoria',
    'Acao',
    'Codigo Acao',
    'Colecao Alvo',
    'ID Alvo',
    'Resumo',
  ];

  const rows = logs.map((log) => {
    const meta = getAuditActionMeta(log.action, log.targetCollection);
    const dt = parseAuditTimestamp(log.createdAt);
    return [
      dt ? formatDateTimePT(dt) : '—',
      log.actorName || log.actorUid,
      log.actorUsername ? `@${log.actorUsername}` : '—',
      formatActorRoleLabel(log.actorRole),
      log.actorUid,
      AUDIT_CATEGORY_LABELS[meta.category],
      meta.label,
      log.action,
      formatTargetCollectionLabel(log.targetCollection),
      log.targetId,
      log.summary,
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  return `\uFEFF${headers.map(escapeCsvCell).join(';')}\n${rows.join('\n')}`;
}
