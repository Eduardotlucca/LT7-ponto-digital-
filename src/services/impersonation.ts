import { SupportedLanguage } from '../i18n/translations';
import { CompanyRecord, EmployeeRecord, UserProfileRecord } from '../types/domain';
import { recordAuditEntry } from './audit';

export const IMPERSONATION_STORAGE_KEY = 'lt7_superadmin_impersonation_v1';

export interface ImpersonationSession {
  companyId: string;
  companyName: string;
  companyAdminUids: string[];
  employeeId: string;
  employeeUid: string;
  employeeName: string;
  employeeUsername?: string | null;
  employeeJobTitle?: string | null;
  startedAtIso: string;
  startedByUid: string;
  startedByName: string;
}

export function buildAdministrativeAccessBannerText(
  employeeName: string,
  language: SupportedLanguage = 'pt'
): string {
  const safeName = employeeName.trim() || (language === 'en' ? 'Employee' : 'Funcionário');
  return language === 'en'
    ? `ADMINISTRATIVE ACCESS — You are viewing ${safeName}'s environment`
    : `ACESSO ADMINISTRATIVO — Você está visualizando o ambiente de ${safeName}`;
}

export function formatImpersonationDuration(
  startedAtIso: string,
  endedAtMs: number = Date.now(),
  language: SupportedLanguage = 'pt'
): { durationSeconds: number; label: string } {
  const startMs = Date.parse(startedAtIso);
  if (!Number.isFinite(startMs)) {
    return { durationSeconds: 0, label: '0 s' };
  }

  const diffSeconds = Math.max(0, Math.round((endedAtMs - startMs) / 1000));
  if (diffSeconds < 60) {
    return { durationSeconds: diffSeconds, label: `${diffSeconds} s` };
  }

  const hours = Math.floor(diffSeconds / 3600);
  const minutes = Math.floor((diffSeconds % 3600) / 60);
  const seconds = diffSeconds % 60;
  const hourUnit = language === 'en' ? 'h' : 'h';

  if (hours > 0) {
    return {
      durationSeconds: diffSeconds,
      label: `${hours} ${hourUnit} ${String(minutes).padStart(2, '0')} min ${String(seconds).padStart(2, '0')} s`,
    };
  }

  return {
    durationSeconds: diffSeconds,
    label: `${minutes} min ${String(seconds).padStart(2, '0')} s`,
  };
}

export function isRealMutationAllowed(
  isImpersonating: boolean,
  language: SupportedLanguage = 'pt'
): {
  allowed: boolean;
  reason: string | null;
} {
  if (isImpersonating) {
    return {
      allowed: false,
      reason:
        language === 'en'
          ? 'Administrative view mode: real actions on behalf of the employee are blocked. Use local test mode or sign in with the employee account.'
          : 'Modo visualização administrativa: ações reais em nome do funcionário estão bloqueadas. Utilize o modo de teste local ou entre com a conta do funcionário.',
    };
  }
  return { allowed: true, reason: null };
}

export function loadStoredImpersonationSession(): ImpersonationSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage?.getItem(IMPERSONATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ImpersonationSession>;
    if (
      !parsed ||
      typeof parsed.companyId !== 'string' ||
      typeof parsed.employeeId !== 'string' ||
      typeof parsed.employeeUid !== 'string' ||
      typeof parsed.employeeName !== 'string' ||
      typeof parsed.startedAtIso !== 'string' ||
      typeof parsed.startedByUid !== 'string'
    ) {
      return null;
    }
    return {
      companyId: parsed.companyId,
      companyName: parsed.companyName ?? 'Empresa',
      companyAdminUids: Array.isArray(parsed.companyAdminUids) ? parsed.companyAdminUids : [],
      employeeId: parsed.employeeId,
      employeeUid: parsed.employeeUid,
      employeeName: parsed.employeeName,
      employeeUsername: parsed.employeeUsername ?? null,
      employeeJobTitle: parsed.employeeJobTitle ?? null,
      startedAtIso: parsed.startedAtIso,
      startedByUid: parsed.startedByUid,
      startedByName: parsed.startedByName ?? 'Superadministrador',
    };
  } catch {
    return null;
  }
}

export function saveStoredImpersonationSession(session: ImpersonationSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (session) {
      window.sessionStorage?.setItem(IMPERSONATION_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage?.removeItem(IMPERSONATION_STORAGE_KEY);
    }
  } catch {
    // Ignorar ambientes sem acesso a sessionStorage
  }
}

export function createImpersonationSessionPayload(params: {
  actor: Pick<UserProfileRecord, 'uid' | 'fullName' | 'role'>;
  company: Pick<CompanyRecord, 'id' | 'name' | 'adminUids'>;
  employee: Pick<EmployeeRecord, 'id' | 'uid' | 'fullName' | 'username' | 'jobTitle'>;
  startedAtIso?: string;
}): ImpersonationSession {
  if (params.actor.role !== 'SUPERADMIN') {
    throw new Error('Apenas o Superadministrador pode aceder ao ambiente de outro utilizador.');
  }

  return {
    companyId: params.company.id,
    companyName: params.company.name,
    companyAdminUids: Array.isArray(params.company.adminUids)
      ? params.company.adminUids.slice(0, 25)
      : [],
    employeeId: params.employee.id,
    employeeUid: params.employee.uid,
    employeeName: params.employee.fullName,
    employeeUsername: params.employee.username ?? null,
    employeeJobTitle: params.employee.jobTitle ?? null,
    startedAtIso: params.startedAtIso ?? new Date().toISOString(),
    startedByUid: params.actor.uid,
    startedByName: params.actor.fullName,
  };
}

export async function auditImpersonationStart(params: {
  actor: UserProfileRecord;
  session: ImpersonationSession;
}): Promise<void> {
  const summary =
    `Acesso administrativo iniciado por "${params.actor.fullName}" ao ambiente de "${params.session.employeeName}" na empresa "${params.session.companyName}".`.slice(
      0,
      295
    );

  await recordAuditEntry({
    companyId: params.session.companyId,
    actorUid: params.actor.uid,
    actorRole: 'SUPERADMIN',
    actorName: params.actor.fullName,
    actorUsername: params.actor.username,
    action: 'SUPERADMIN_ACESSO_AMBIENTE_INICIO',
    targetCollection: 'employees',
    targetId: params.session.employeeId,
    summary,
    adminUids: params.session.companyAdminUids,
  });
}

export async function auditImpersonationEnd(params: {
  actor: UserProfileRecord;
  session: ImpersonationSession;
  endedAtMs?: number;
}): Promise<void> {
  const { label } = formatImpersonationDuration(params.session.startedAtIso, params.endedAtMs);
  const summary =
    `Acesso administrativo encerrado por "${params.actor.fullName}" para "${params.session.employeeName}" (${params.session.companyName}). Duração: ${label}.`.slice(
      0,
      295
    );

  await recordAuditEntry({
    companyId: params.session.companyId,
    actorUid: params.actor.uid,
    actorRole: 'SUPERADMIN',
    actorName: params.actor.fullName,
    actorUsername: params.actor.username,
    action: 'SUPERADMIN_ACESSO_AMBIENTE_FIM',
    targetCollection: 'employees',
    targetId: params.session.employeeId,
    summary,
    adminUids: params.session.companyAdminUids,
  });
}
