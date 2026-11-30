import { SupportedLanguage } from '../i18n/translations';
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

const AUDIT_CATEGORY_LABELS_EN: Record<'ALL' | AuditCategory, string> = {
  ALL: 'All',
  EMPLOYEES: 'Employees',
  SCHEDULES: 'Schedules',
  COMPENSATION: 'Compensation',
  SECURITY: 'Security & Admins',
  COMPLIANCE: 'Time & Compliance',
};

export function getAuditCategoryLabels(
  language: SupportedLanguage = 'pt'
): Record<'ALL' | AuditCategory, string> {
  return language === 'en' ? AUDIT_CATEGORY_LABELS_EN : AUDIT_CATEGORY_LABELS;
}

const ACTION_EN_LABELS: Record<string, string> = {
  FUNCIONARIO_REGISTADO: 'New employee registered',
  FUNCIONARIO_ATUALIZADO: 'Employee profile edited',
  FUNCIONARIO_LOCAL_ATUALIZADO: 'Employee workplaces updated',
  FUNCIONARIO_HORARIO_ATUALIZADO: 'Employee schedule updated',
  FUNCIONARIO_ACESSO_CRIADO: 'App access created',
  FUNCIONARIO_ACESSO_ATIVADO: 'Employee access activated',
  FUNCIONARIO_ACESSO_REATIVADO: 'Employee access reactivated',
  FUNCIONARIO_ACESSO_DESATIVADO: 'Employee access deactivated',
  FUNCIONARIO_ACESSO_SUSPENSO: 'Employee access suspended',
  FUNCIONARIO_ACESSO_EXCLUIDO: 'Employee access deleted',
  FUNCIONARIO_PASSWORD_REDEFINIDA: 'Employee password reset',
  FUNCIONARIO_ALTERACAO_PASSWORD_FORCADA: 'Forced password change',
  FUNCIONARIO_PASSWORD_ALTERADA: 'Password changed by employee',
  FUNCIONARIO_ACESSO_APP: 'App sign-in',
  EQUIPA_OBRA_ATUALIZADA: 'Site team updated',
  HORARIO_CRIADO: 'New schedule created',
  HORARIO_ATUALIZADO: 'Work schedule edited',
  HORARIO_ESTADO_ALTERADO: 'Schedule status changed',
  REMUNERACAO_ATUALIZADA: 'Hourly compensation updated',
  REMUNERACAO_ATUALIZADA_LOTE: 'Bulk compensation update',
  ADMIN_CRIADO: 'New administrator created',
  ADMIN_ATIVADO: 'Administrator activated',
  ADMIN_DESATIVADO: 'Administrator deactivated',
  ADMIN_PASSWORD_ATUALIZADA: 'Password updated',
  ADMIN_ACESSO_PAINEL: 'Admin panel access',
  EMPRESA_CONFIGURACAO_ATUALIZADA: 'Company settings updated',
  LOCAL_TRABALHO_CRIADO: 'New site/workplace created',
  LOCAL_TRABALHO_ATUALIZADO: 'Site/workplace and perimeter edited',
  CORRECAO_PONTO_REGISTADA: 'Manual time entry correction',
  PONTO_BLOQUEADO_GPS: 'Entry blocked by GPS/perimeter',
  ESPELHO_PONTO_FECHADO: 'Monthly timesheet closed',
  ESPELHO_PONTO_ATUALIZADO: 'Monthly timesheet reopened/updated',
  RELATORIO_PDF_GERADO: 'Official PDF report generated',
  NOTIFICACOES_PUSH_ATIVADAS: 'Push reminders enabled',
  NOTIFICACOES_PUSH_DESATIVADAS: 'Push reminders disabled',
  LEMBRETES_PUSH_ENVIADOS: 'Bulk push reminders sent',
  LEMBRETE_PUSH_INDIVIDUAL: 'Individual push reminder sent',
  PONTO_ENTRADA: 'Clock-in recorded',
  PONTO_PAUSA_INICIO: 'Break started',
  PONTO_PAUSA_FIM: 'Break ended',
  PONTO_TRANSFERENCIA_OBRA: 'Site transfer',
  PONTO_SAIDA: 'Clock-out recorded',
  SUPERADMIN_ACESSO_AMBIENTE_INICIO: 'Admin access to employee environment',
  SUPERADMIN_ACESSO_AMBIENTE_FIM: 'Exited employee environment access',
  SUPERADMIN_ACESSO_PAINEL_EMPRESA: 'Admin access to company panel',
  JUSTIFICACAO_SUBMETIDA: 'Justification submitted by employee',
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

export function getAuditActionMeta(
  action: string,
  targetCollection?: string,
  language: SupportedLanguage = 'pt'
): AuditActionMeta {
  const known = ACTION_CATALOG[action];
  if (known) {
    return {
      ...known,
      label: language === 'en' ? (ACTION_EN_LABELS[action] ?? known.label) : known.label,
    };
  }

  if (action.startsWith('OCORRENCIA_')) {
    const suffix = action.replace('OCORRENCIA_', '').toLowerCase();
    return {
      label: language === 'en' ? `Occurrence ${suffix}` : `Ocorrência ${suffix}`,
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

export function formatActorRoleLabel(role: UserRole, language: SupportedLanguage = 'pt'): string {
  const en = language === 'en';
  if (role === 'SUPERADMIN') return en ? 'Superadmin' : 'Superadministrador';
  if (role === 'ADMINISTRADOR') return en ? 'Administrator' : 'Administrador';
  return en ? 'Employee' : 'Funcionário';
}

export function formatTargetCollectionLabel(
  collectionName: string,
  language: SupportedLanguage = 'pt'
): string {
  const labelsPt: Record<string, string> = {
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
  const labelsEn: Record<string, string> = {
    employees: 'Employees',
    schedules: 'Shifts & schedules',
    workplaces: 'Sites & workplaces',
    compensationRates: 'Compensation',
    users: 'Users / Admins',
    appUsernames: 'Usernames',
    companies: 'Company',
    timeEntries: 'Time entries',
    workplaceTransfers: 'Site transfers',
    timesheets: 'Timesheets',
    occurrences: 'Occurrences',
    reports: 'PDF reports',
    pushSubscriptions: 'Push notifications',
  };
  const map = language === 'en' ? labelsEn : labelsPt;
  return map[collectionName] ?? collectionName;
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

export function buildAuditCsvContent(
  logs: AuditLogRecord[],
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  const catLabels = getAuditCategoryLabels(language);
  const headers = en
    ? [
        'Date/Time (Lisbon)',
        'Actor',
        'Username',
        'Role',
        'Actor UID',
        'Category',
        'Action',
        'Action Code',
        'Target Collection',
        'Target ID',
        'Summary',
      ]
    : [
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
    const meta = getAuditActionMeta(log.action, log.targetCollection, language);
    const dt = parseAuditTimestamp(log.createdAt);
    return [
      dt ? formatDateTimePT(dt, language) : '—',
      log.actorName || log.actorUid,
      log.actorUsername ? `@${log.actorUsername}` : '—',
      formatActorRoleLabel(log.actorRole, language),
      log.actorUid,
      catLabels[meta.category],
      meta.label,
      log.action,
      formatTargetCollectionLabel(log.targetCollection, language),
      log.targetId,
      log.summary,
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  return `\uFEFF${headers.map(escapeCsvCell).join(';')}\n${rows.join('\n')}`;
}
