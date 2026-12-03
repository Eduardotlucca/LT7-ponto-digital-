export type AppHierarchyRole = 'SUPERADMIN' | 'ADMINISTRADOR' | 'FUNCIONARIO';

export type SuperadminModuleKey =
  | 'superadmin_dashboard'
  | 'superadmin_companies'
  | 'superadmin_users'
  | 'superadmin_plans'
  | 'superadmin_reports'
  | 'superadmin_settings'
  | 'superadmin_modules';

export type AdminModuleKey =
  | 'admin_dashboard'
  | 'admin_employees'
  | 'admin_compensation'
  | 'admin_schedules'
  | 'admin_workplaces'
  | 'admin_entries'
  | 'admin_occurrences'
  | 'admin_timesheets'
  | 'admin_signatures'
  | 'admin_reports'
  | 'admin_admins'
  | 'admin_settings';

export type EmployeeModuleKey =
  | 'employee_clock_in'
  | 'employee_history'
  | 'employee_timesheet'
  | 'employee_justifications'
  | 'employee_profile';

export type AppModuleKey = SuperadminModuleKey | AdminModuleKey | EmployeeModuleKey;

export interface ModuleDefinition {
  key: AppModuleKey;
  role: AppHierarchyRole;
  route: string;
  aliases?: readonly string[];
  labelPt: string;
  labelEn: string;
  descriptionPt: string;
  descriptionEn: string;
  lockedEnabled?: boolean;
}

export type SuperadminModulePermissions = Record<SuperadminModuleKey, boolean>;
export type AdminModulePermissions = Record<AdminModuleKey, boolean>;
export type EmployeeModulePermissions = Record<EmployeeModuleKey, boolean>;

export interface ModulePermissionsState {
  superadmin: SuperadminModulePermissions;
  administrador: AdminModulePermissions;
  funcionario: EmployeeModulePermissions;
}

export const SUPERADMIN_MODULE_KEYS: readonly SuperadminModuleKey[] = [
  'superadmin_dashboard',
  'superadmin_companies',
  'superadmin_users',
  'superadmin_plans',
  'superadmin_reports',
  'superadmin_settings',
  'superadmin_modules',
];

export const ADMIN_MODULE_KEYS: readonly AdminModuleKey[] = [
  'admin_dashboard',
  'admin_employees',
  'admin_compensation',
  'admin_schedules',
  'admin_workplaces',
  'admin_entries',
  'admin_occurrences',
  'admin_timesheets',
  'admin_signatures',
  'admin_reports',
  'admin_admins',
  'admin_settings',
];

export const EMPLOYEE_MODULE_KEYS: readonly EmployeeModuleKey[] = [
  'employee_clock_in',
  'employee_history',
  'employee_timesheet',
  'employee_justifications',
  'employee_profile',
];

export const MODULE_DEFINITIONS: readonly ModuleDefinition[] = [
  // Nível SUPERADMIN
  {
    key: 'superadmin_dashboard',
    role: 'SUPERADMIN',
    route: '/superadmin',
    labelPt: 'Dashboard Global',
    labelEn: 'Global Dashboard',
    descriptionPt: 'Indicadores globais da plataforma e resumo de empresas ativas.',
    descriptionEn: 'Global platform KPIs and active companies summary.',
  },
  {
    key: 'superadmin_companies',
    role: 'SUPERADMIN',
    route: '/superadmin/empresas',
    labelPt: 'Empresas',
    labelEn: 'Companies',
    descriptionPt: 'Gestão de empresas aderentes, planos e acesso ao painel empresarial.',
    descriptionEn: 'Manage client companies, subscriptions, and panel access.',
  },
  {
    key: 'superadmin_users',
    role: 'SUPERADMIN',
    route: '/superadmin/utilizadores',
    labelPt: 'Utilizadores',
    labelEn: 'Users',
    descriptionPt: 'Consulta centralizada e controlo de contas em toda a plataforma.',
    descriptionEn: 'Centralized platform user directory and account controls.',
  },
  {
    key: 'superadmin_plans',
    role: 'SUPERADMIN',
    route: '/superadmin/planos',
    labelPt: 'Planos',
    labelEn: 'Plans',
    descriptionPt: 'Configuração dos planos comerciais, preços e limites de equipa.',
    descriptionEn: 'Configure commercial plans, pricing, and employee limits.',
  },
  {
    key: 'superadmin_reports',
    role: 'SUPERADMIN',
    route: '/superadmin/relatorios',
    labelPt: 'Relatórios e Auditoria',
    labelEn: 'Reports & Audit',
    descriptionPt: 'Registo global de auditoria, exportações e histórico de segurança.',
    descriptionEn: 'Global audit log, exports, and security event history.',
  },
  {
    key: 'superadmin_settings',
    role: 'SUPERADMIN',
    route: '/superadmin/configuracoes',
    labelPt: 'Configurações Globais',
    labelEn: 'Global Settings',
    descriptionPt: 'Parâmetros globais de fuso horário, retenção legal e GPS padrão.',
    descriptionEn: 'Global timezone, legal retention, and default GPS policies.',
  },
  {
    key: 'superadmin_modules',
    role: 'SUPERADMIN',
    route: '/superadmin/modulos',
    labelPt: 'Gestão de Módulos',
    labelEn: 'Module Management',
    descriptionPt: 'Controlo centralizado de módulos e permissões por nível hierárquico.',
    descriptionEn: 'Centralized control of modules and permissions per hierarchy level.',
    lockedEnabled: true,
  },

  // Nível ADMINISTRADOR
  {
    key: 'admin_dashboard',
    role: 'ADMINISTRADOR',
    route: '/admin',
    labelPt: 'Dashboard da Empresa',
    labelEn: 'Company Dashboard',
    descriptionPt: 'Visão operacional diária de presenças, equipa e marcações recentes.',
    descriptionEn: 'Daily operational overview of attendance, team, and recent punches.',
  },
  {
    key: 'admin_employees',
    role: 'ADMINISTRADOR',
    route: '/admin/funcionarios',
    labelPt: 'Funcionários',
    labelEn: 'Employees',
    descriptionPt: 'Cadastro, edição, acessos PWA e vinculação de colaboradores.',
    descriptionEn: 'Employee onboarding, profile management, and PWA credentials.',
  },
  {
    key: 'admin_compensation',
    role: 'ADMINISTRADOR',
    route: '/admin/remuneracoes',
    labelPt: 'Remunerações',
    labelEn: 'Compensation',
    descriptionPt: 'Gestão de valores/hora normais, extras e histórico salarial.',
    descriptionEn: 'Manage regular and overtime hourly rates and compensation history.',
  },
  {
    key: 'admin_schedules',
    role: 'ADMINISTRADOR',
    route: '/admin/jornadas',
    labelPt: 'Jornadas e Horários',
    labelEn: 'Shifts & Schedules',
    descriptionPt: 'Definição de turnos, pausas e horários atribuídos à equipa.',
    descriptionEn: 'Define shifts, break rules, and schedules assigned to employees.',
  },
  {
    key: 'admin_workplaces',
    role: 'ADMINISTRADOR',
    route: '/admin/locais',
    labelPt: 'Obras e Locais',
    labelEn: 'Sites & Workplaces',
    descriptionPt: 'Cadastro de obras/locais e perímetros opcionais de GPS.',
    descriptionEn: 'Manage construction sites/workplaces and optional GPS perimeters.',
  },
  {
    key: 'admin_entries',
    role: 'ADMINISTRADOR',
    route: '/admin/registos',
    labelPt: 'Registos de Ponto',
    labelEn: 'Time Entries',
    descriptionPt: 'Consulta de marcações imutáveis, localizações GPS e filtros diários.',
    descriptionEn: 'Review immutable time entries, GPS coordinates, and daily filters.',
  },
  {
    key: 'admin_occurrences',
    role: 'ADMINISTRADOR',
    route: '/admin/ocorrencias',
    labelPt: 'Ocorrências',
    labelEn: 'Occurrences',
    descriptionPt: 'Aprovação ou rejeição de justificações, atrasos, baixas e férias.',
    descriptionEn: 'Approve or reject employee justifications, delays, and leaves.',
  },
  {
    key: 'admin_timesheets',
    role: 'ADMINISTRADOR',
    route: '/admin/espelhos',
    labelPt: 'Espelhos de Ponto',
    labelEn: 'Timesheets',
    descriptionPt: 'Fecho mensal, snapshots validados e cálculos de horas por obra.',
    descriptionEn: 'Monthly closing, validated snapshots, and worked hours by site.',
  },
  {
    key: 'admin_signatures',
    role: 'ADMINISTRADOR',
    route: '/admin/assinaturas',
    labelPt: 'Assinaturas',
    labelEn: 'Signatures',
    descriptionPt: 'Validação e assinatura digital dos espelhos mensais pela empresa.',
    descriptionEn: 'Employer digital signature tracking on monthly timesheets.',
  },
  {
    key: 'admin_reports',
    role: 'ADMINISTRADOR',
    route: '/admin/relatorios',
    labelPt: 'Relatórios',
    labelEn: 'Reports',
    descriptionPt: 'Geração de relatórios PDF e exportações mensais da empresa.',
    descriptionEn: 'Generate company PDF reports and monthly payroll exports.',
  },
  {
    key: 'admin_admins',
    role: 'ADMINISTRADOR',
    route: '/admin/administradores',
    labelPt: 'Administradores',
    labelEn: 'Administrators',
    descriptionPt: 'Gestão de utilizadores com perfil administrativo na empresa.',
    descriptionEn: 'Manage company administrator accounts and credentials.',
  },
  {
    key: 'admin_settings',
    role: 'ADMINISTRADOR',
    route: '/admin/configuracoes',
    labelPt: 'Configurações da Empresa',
    labelEn: 'Company Settings',
    descriptionPt: 'Preferências de GPS, tolerância de ponto, logo e notificações.',
    descriptionEn: 'Configure GPS requirements, grace tolerance, logo, and alerts.',
  },

  // Nível FUNCIONARIO
  {
    key: 'employee_clock_in',
    role: 'FUNCIONARIO',
    route: '/app',
    aliases: ['/app/bater-ponto'],
    labelPt: 'Marcar Ponto',
    labelEn: 'Clock In / Out',
    descriptionPt: 'Ecrã principal PWA para registar entrada, pausa, transferência e saída.',
    descriptionEn: 'Main PWA screen to register clock-in, breaks, transfers, and clock-out.',
  },
  {
    key: 'employee_history',
    role: 'FUNCIONARIO',
    route: '/app/historico',
    labelPt: 'Meus Registos',
    labelEn: 'My Entries',
    descriptionPt: 'Histórico imutável de marcações efetuadas pelo colaborador.',
    descriptionEn: 'Immutable history of time clock punches made by the employee.',
  },
  {
    key: 'employee_timesheet',
    role: 'FUNCIONARIO',
    route: '/app/espelho',
    aliases: ['/app/horario', '/app/horas', '/app/relatorios', '/app/assinaturas'],
    labelPt: 'Horário e Horas',
    labelEn: 'Schedule & Hours',
    descriptionPt: 'Consulta de jornada atribuída, resumo de horas e assinatura mensal.',
    descriptionEn: 'View assigned schedule, monthly worked hours, and sign timesheets.',
  },
  {
    key: 'employee_justifications',
    role: 'FUNCIONARIO',
    route: '/app/justificacoes',
    labelPt: 'Justificações',
    labelEn: 'Justifications',
    descriptionPt: 'Submissão e acompanhamento de ausências, atrasos e ocorrências.',
    descriptionEn: 'Submit and track absence, delay, and leave justifications.',
  },
  {
    key: 'employee_profile',
    role: 'FUNCIONARIO',
    route: '/app/perfil',
    labelPt: 'Meu Perfil',
    labelEn: 'My Profile',
    descriptionPt: 'Dados pessoais, alteração de palavra-passe, biometria e idioma.',
    descriptionEn: 'Personal profile details, password change, biometrics, and language.',
  },
];

export const DEFAULT_MODULE_PERMISSIONS: ModulePermissionsState = {
  superadmin: {
    superadmin_dashboard: true,
    superadmin_companies: true,
    superadmin_users: true,
    superadmin_plans: true,
    superadmin_reports: true,
    superadmin_settings: true,
    superadmin_modules: true,
  },
  administrador: {
    admin_dashboard: true,
    admin_employees: true,
    admin_compensation: true,
    admin_schedules: true,
    admin_workplaces: true,
    admin_entries: true,
    admin_occurrences: true,
    admin_timesheets: true,
    admin_signatures: true,
    admin_reports: true,
    admin_admins: true,
    admin_settings: true,
  },
  funcionario: {
    employee_clock_in: true,
    employee_history: true,
    employee_timesheet: true,
    employee_justifications: true,
    employee_profile: true,
  },
};

export function createDefaultModulePermissions(): ModulePermissionsState {
  return {
    superadmin: { ...DEFAULT_MODULE_PERMISSIONS.superadmin },
    administrador: { ...DEFAULT_MODULE_PERMISSIONS.administrador },
    funcionario: { ...DEFAULT_MODULE_PERMISSIONS.funcionario },
  };
}

export function createLockedDownModulePermissions(): ModulePermissionsState {
  return {
    superadmin: {
      superadmin_dashboard: false,
      superadmin_companies: false,
      superadmin_users: false,
      superadmin_plans: false,
      superadmin_reports: false,
      superadmin_settings: false,
      superadmin_modules: true,
    },
    administrador: {
      admin_dashboard: false,
      admin_employees: false,
      admin_compensation: false,
      admin_schedules: false,
      admin_workplaces: false,
      admin_entries: false,
      admin_occurrences: false,
      admin_timesheets: false,
      admin_signatures: false,
      admin_reports: false,
      admin_admins: false,
      admin_settings: false,
    },
    funcionario: {
      employee_clock_in: false,
      employee_history: false,
      employee_timesheet: false,
      employee_justifications: false,
      employee_profile: false,
    },
  };
}

export function getModuleDefinition(key: AppModuleKey): ModuleDefinition | undefined {
  return MODULE_DEFINITIONS.find((mod) => mod.key === key);
}

export function getModulesForRole(role: AppHierarchyRole): ModuleDefinition[] {
  return MODULE_DEFINITIONS.filter((mod) => mod.role === role);
}

function mergeRoleMap<TKey extends string>(
  keys: readonly TKey[],
  defaults: Record<TKey, boolean>,
  candidate: unknown,
  lockedKey?: TKey
): Record<TKey, boolean> {
  const result = { ...defaults };
  if (candidate && typeof candidate === 'object') {
    const source = candidate as Record<string, unknown>;
    for (const key of keys) {
      if (typeof source[key] === 'boolean') {
        result[key] = source[key];
      }
    }
  }
  if (lockedKey) {
    result[lockedKey] = true;
  }
  return result;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parsePersistedRoleMap<TKey extends string>(
  keys: readonly TKey[],
  candidate: unknown,
  lockedKey?: TKey
): Record<TKey, boolean> {
  const result = {} as Record<TKey, boolean>;
  const source = isPlainRecord(candidate) ? candidate : null;
  for (const key of keys) {
    result[key] = source && typeof source[key] === 'boolean' ? source[key] : false;
  }
  if (lockedKey) {
    result[lockedKey] = true;
  }
  return result;
}

export function parsePersistedModulePermissions(raw: unknown): ModulePermissionsState | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const hasAnySection =
    isPlainRecord(raw.superadmin) ||
    isPlainRecord(raw.administrador) ||
    isPlainRecord(raw.funcionario);

  if (!hasAnySection) {
    return null;
  }

  return {
    superadmin: parsePersistedRoleMap(SUPERADMIN_MODULE_KEYS, raw.superadmin, 'superadmin_modules'),
    administrador: parsePersistedRoleMap(ADMIN_MODULE_KEYS, raw.administrador),
    funcionario: parsePersistedRoleMap(EMPLOYEE_MODULE_KEYS, raw.funcionario),
  };
}

export function normalizeModulePermissions(raw: unknown): ModulePermissionsState {
  if (!raw || typeof raw !== 'object') {
    return createDefaultModulePermissions();
  }
  const source = raw as Record<string, unknown>;
  return {
    superadmin: mergeRoleMap(
      SUPERADMIN_MODULE_KEYS,
      DEFAULT_MODULE_PERMISSIONS.superadmin,
      source.superadmin,
      'superadmin_modules'
    ),
    administrador: mergeRoleMap(
      ADMIN_MODULE_KEYS,
      DEFAULT_MODULE_PERMISSIONS.administrador,
      source.administrador
    ),
    funcionario: mergeRoleMap(
      EMPLOYEE_MODULE_KEYS,
      DEFAULT_MODULE_PERMISSIONS.funcionario,
      source.funcionario
    ),
  };
}

function readStrictRoleMap<TKey extends string>(
  keys: readonly TKey[],
  candidate: unknown,
  sectionLabel: string
): { valid: true; value: Record<TKey, boolean> } | { valid: false; error: string } {
  if (!isPlainRecord(candidate)) {
    return {
      valid: false,
      error: `Secção de módulos "${sectionLabel}" em falta ou inválida.`,
    };
  }
  const result = {} as Record<TKey, boolean>;
  for (const key of keys) {
    if (typeof candidate[key] !== 'boolean') {
      return {
        valid: false,
        error: `Permissão obrigatória "${key}" em falta ou inválida na secção "${sectionLabel}".`,
      };
    }
    result[key] = candidate[key];
  }
  return { valid: true, value: result };
}

export function validateStrictModulePermissionsPayload(
  raw: unknown
): { valid: true; normalized: ModulePermissionsState } | { valid: false; error: string } {
  if (!isPlainRecord(raw)) {
    return { valid: false, error: 'Configuração de módulos inválida.' };
  }

  const superadminParsed = readStrictRoleMap(SUPERADMIN_MODULE_KEYS, raw.superadmin, 'superadmin');
  if (!superadminParsed.valid) {
    return superadminParsed;
  }

  const administradorParsed = readStrictRoleMap(
    ADMIN_MODULE_KEYS,
    raw.administrador,
    'administrador'
  );
  if (!administradorParsed.valid) {
    return administradorParsed;
  }

  const funcionarioParsed = readStrictRoleMap(EMPLOYEE_MODULE_KEYS, raw.funcionario, 'funcionario');
  if (!funcionarioParsed.valid) {
    return funcionarioParsed;
  }

  if (superadminParsed.value.superadmin_modules !== true) {
    return {
      valid: false,
      error: 'O módulo de gestão de módulos deve permanecer ativo para o Superadministrador.',
    };
  }

  return {
    valid: true,
    normalized: {
      superadmin: superadminParsed.value,
      administrador: administradorParsed.value,
      funcionario: funcionarioParsed.value,
    },
  };
}

export type AdminModuleOverrides = Partial<Record<AdminModuleKey, boolean>> | null | undefined;
export type EmployeeModuleOverrides =
  Partial<Record<EmployeeModuleKey, boolean>> | null | undefined;

export interface CompanyModulePermissions {
  administrador: AdminModulePermissions;
  funcionario: EmployeeModulePermissions;
}

export type CompanyModulePermissionsInput = CompanyModulePermissions | null | undefined;

export function createFullAdminModulePermissions(): AdminModulePermissions {
  return { ...DEFAULT_MODULE_PERMISSIONS.administrador };
}

export function createFullEmployeeModulePermissions(): EmployeeModulePermissions {
  return { ...DEFAULT_MODULE_PERMISSIONS.funcionario };
}

export function createFullCompanyModulePermissions(): CompanyModulePermissions {
  return {
    administrador: createFullAdminModulePermissions(),
    funcionario: createFullEmployeeModulePermissions(),
  };
}

export function normalizeAdminModuleOverrides(raw: unknown): AdminModulePermissions | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const hasAnyBoolean = ADMIN_MODULE_KEYS.some((key) => typeof raw[key] === 'boolean');
  if (!hasAnyBoolean) {
    return null;
  }
  const result = {} as AdminModulePermissions;
  for (const key of ADMIN_MODULE_KEYS) {
    result[key] = raw[key] === true;
  }
  return result;
}

export function validateAdminModuleOverridesPayload(
  raw: unknown
): { valid: true; normalized: AdminModulePermissions } | { valid: false; error: string } {
  const parsed = readStrictRoleMap(ADMIN_MODULE_KEYS, raw, 'administrador');
  if (!parsed.valid) {
    return parsed;
  }
  return {
    valid: true,
    normalized: parsed.value,
  };
}

export function normalizeEmployeeModuleOverrides(raw: unknown): EmployeeModulePermissions | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const hasAnyBoolean = EMPLOYEE_MODULE_KEYS.some((key) => typeof raw[key] === 'boolean');
  if (!hasAnyBoolean) {
    return null;
  }
  const result = {} as EmployeeModulePermissions;
  for (const key of EMPLOYEE_MODULE_KEYS) {
    result[key] = raw[key] === true;
  }
  return result;
}

export function validateEmployeeModuleOverridesPayload(
  raw: unknown
): { valid: true; normalized: EmployeeModulePermissions } | { valid: false; error: string } {
  const parsed = readStrictRoleMap(EMPLOYEE_MODULE_KEYS, raw, 'funcionario');
  if (!parsed.valid) {
    return parsed;
  }
  return {
    valid: true,
    normalized: parsed.value,
  };
}

export function normalizeCompanyModulePermissions(raw: unknown): CompanyModulePermissions | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const hasAdminSection = isPlainRecord(raw.administrador);
  const hasEmployeeSection = isPlainRecord(raw.funcionario);
  if (!hasAdminSection && !hasEmployeeSection) {
    return null;
  }
  const adminNormalized = hasAdminSection ? normalizeAdminModuleOverrides(raw.administrador) : null;
  const empNormalized = hasEmployeeSection
    ? normalizeEmployeeModuleOverrides(raw.funcionario)
    : null;
  if (!adminNormalized && !empNormalized) {
    return null;
  }
  return {
    administrador: adminNormalized ?? createFullAdminModulePermissions(),
    funcionario: empNormalized ?? createFullEmployeeModulePermissions(),
  };
}

export function validateStrictCompanyModulePermissionsPayload(
  raw: unknown
): { valid: true; normalized: CompanyModulePermissions } | { valid: false; error: string } {
  if (!isPlainRecord(raw)) {
    return { valid: false, error: 'Configuração de módulos da empresa inválida.' };
  }
  const administradorParsed = readStrictRoleMap(
    ADMIN_MODULE_KEYS,
    raw.administrador,
    'administrador'
  );
  if (!administradorParsed.valid) {
    return administradorParsed;
  }
  const funcionarioParsed = readStrictRoleMap(EMPLOYEE_MODULE_KEYS, raw.funcionario, 'funcionario');
  if (!funcionarioParsed.valid) {
    return funcionarioParsed;
  }
  return {
    valid: true,
    normalized: {
      administrador: administradorParsed.value,
      funcionario: funcionarioParsed.value,
    },
  };
}

export function countEnabledAdminModules(
  permissions: ModulePermissionsState | null | undefined,
  userAdminModules?: AdminModuleOverrides,
  companyModules?: CompanyModulePermissionsInput
): { enabled: number; total: number } {
  const total = ADMIN_MODULE_KEYS.length;
  const enabled = ADMIN_MODULE_KEYS.filter((key) =>
    isModuleEnabledForRole(permissions, 'ADMINISTRADOR', key, userAdminModules, companyModules)
  ).length;
  return { enabled, total };
}

export function countEnabledEmployeeModules(
  permissions: ModulePermissionsState | null | undefined,
  userEmployeeModules?: EmployeeModuleOverrides,
  companyModules?: CompanyModulePermissionsInput
): { enabled: number; total: number } {
  const total = EMPLOYEE_MODULE_KEYS.length;
  const enabled = EMPLOYEE_MODULE_KEYS.filter((key) =>
    isModuleEnabledForRole(
      permissions,
      'FUNCIONARIO',
      key,
      undefined,
      companyModules,
      userEmployeeModules
    )
  ).length;
  return { enabled, total };
}

export function isModuleEnabledForRole(
  permissions: ModulePermissionsState | null | undefined,
  callerRole: AppHierarchyRole | null | undefined,
  moduleKey: AppModuleKey,
  userAdminModules?: AdminModuleOverrides,
  companyModules?: CompanyModulePermissionsInput,
  userEmployeeModules?: EmployeeModuleOverrides
): boolean {
  if (!callerRole) return false;
  const def = getModuleDefinition(moduleKey);
  if (!def) return false;

  if (callerRole === 'SUPERADMIN') {
    if (moduleKey === 'superadmin_modules') return true;
    if (def.role === 'SUPERADMIN') {
      return permissions
        ? permissions.superadmin[moduleKey as SuperadminModuleKey] === true
        : false;
    }
    // O Superadministrador mantém acesso transversal ao inspecionar empresas ou testar o PWA
    return true;
  }

  if (!permissions) {
    return false;
  }

  if (callerRole === 'ADMINISTRADOR') {
    if (def.role !== 'ADMINISTRADOR') return false;
    const globalEnabled = permissions.administrador[moduleKey as AdminModuleKey] === true;
    if (!globalEnabled) return false;
    if (
      companyModules?.administrador &&
      companyModules.administrador[moduleKey as AdminModuleKey] !== true
    ) {
      return false;
    }
    if (userAdminModules && typeof userAdminModules === 'object') {
      return userAdminModules[moduleKey as AdminModuleKey] === true;
    }
    return true;
  }

  if (callerRole === 'FUNCIONARIO') {
    if (def.role !== 'FUNCIONARIO') return false;
    const globalEnabled = permissions.funcionario[moduleKey as EmployeeModuleKey] === true;
    if (!globalEnabled) return false;
    if (
      companyModules?.funcionario &&
      companyModules.funcionario[moduleKey as EmployeeModuleKey] !== true
    ) {
      return false;
    }
    if (userEmployeeModules && typeof userEmployeeModules === 'object') {
      return userEmployeeModules[moduleKey as EmployeeModuleKey] === true;
    }
    return true;
  }

  return false;
}

export function resolveFirstAuthorizedRoute(
  permissions: ModulePermissionsState | null | undefined,
  role: AppHierarchyRole,
  userAdminModules?: AdminModuleOverrides,
  companyModules?: CompanyModulePermissionsInput,
  userEmployeeModules?: EmployeeModuleOverrides
): string | null {
  const candidates = getModulesForRole(role);
  const firstEnabled = candidates.find((mod) =>
    isModuleEnabledForRole(
      permissions,
      role,
      mod.key,
      userAdminModules,
      companyModules,
      userEmployeeModules
    )
  );
  return firstEnabled?.route ?? null;
}

export interface ApiModuleRequirement {
  anyOf: readonly AppModuleKey[];
}

export function resolveRequiredModulesForApiRoute(
  pathname: string,
  callerRole: AppHierarchyRole
): ApiModuleRequirement | null {
  if (callerRole === 'SUPERADMIN') {
    return null;
  }

  const normalizedPath = pathname.replace(/\/+$/, '') || '/';

  if (
    normalizedPath === '/api/time-entries/prepare' ||
    normalizedPath === '/api/time-entries/confirm' ||
    normalizedPath === '/api/time-entries/cancel'
  ) {
    return { anyOf: ['employee_clock_in'] };
  }

  if (normalizedPath.startsWith('/api/biometrics')) {
    return { anyOf: ['employee_clock_in', 'employee_profile'] };
  }

  if (normalizedPath.startsWith('/api/push')) {
    if (callerRole === 'FUNCIONARIO') {
      return { anyOf: ['employee_clock_in', 'employee_profile'] };
    }
    return { anyOf: ['admin_settings'] };
  }

  if (normalizedPath === '/api/workday/calculate') {
    if (callerRole === 'FUNCIONARIO') {
      return { anyOf: ['employee_timesheet'] };
    }
    return { anyOf: ['admin_timesheets', 'admin_reports', 'admin_entries'] };
  }

  if (normalizedPath === '/api/timesheets/prepare-snapshot') {
    return { anyOf: ['admin_timesheets'] };
  }

  if (normalizedPath === '/api/reports/blueprint') {
    return { anyOf: ['admin_reports'] };
  }

  if (normalizedPath === '/api/auth/revoke-user') {
    return { anyOf: ['admin_employees', 'admin_admins'] };
  }

  return null;
}

export function isAnyRequiredModuleEnabled(
  permissions: ModulePermissionsState | null | undefined,
  callerRole: AppHierarchyRole,
  requirement: ApiModuleRequirement | null,
  userAdminModules?: AdminModuleOverrides,
  companyModules?: CompanyModulePermissionsInput,
  userEmployeeModules?: EmployeeModuleOverrides
): boolean {
  if (!requirement) return true;
  return requirement.anyOf.some((key) =>
    isModuleEnabledForRole(
      permissions,
      callerRole,
      key,
      userAdminModules,
      companyModules,
      userEmployeeModules
    )
  );
}

export type ModulePermissionsFetchResult =
  | { status: 'OK'; permissions: ModulePermissionsState }
  | { status: 'NOT_FOUND' }
  | { status: 'ERROR'; error: string };

export class ModulePermissionsCache {
  private cachedState: ModulePermissionsState | null = null;
  private fetchedAtMs = 0;
  private invalidationEpoch = 0;
  private readonly ttlMs: number;

  constructor(ttlMs = 2_000) {
    this.ttlMs = ttlMs;
  }

  getCached(nowMs: number = Date.now()): ModulePermissionsState | null {
    if (!this.cachedState) return null;
    if (nowMs - this.fetchedAtMs >= this.ttlMs) {
      this.cachedState = null;
      this.fetchedAtMs = 0;
      return null;
    }
    return this.cachedState;
  }

  set(state: ModulePermissionsState, nowMs: number = Date.now()): void {
    this.cachedState = state;
    this.fetchedAtMs = nowMs;
  }

  invalidate(): void {
    this.cachedState = null;
    this.fetchedAtMs = 0;
    this.invalidationEpoch += 1;
  }

  async getOrFetch(
    fetcher: () => Promise<ModulePermissionsFetchResult>,
    options: { forceRefresh?: boolean; nowMs?: number } = {}
  ): Promise<ModulePermissionsFetchResult> {
    const nowMs = options.nowMs ?? Date.now();
    if (!options.forceRefresh) {
      const hit = this.getCached(nowMs);
      if (hit) {
        return { status: 'OK', permissions: hit };
      }
    }

    const epochBeforeFetch = this.invalidationEpoch;
    const result = await fetcher();

    if (result.status === 'OK') {
      if (this.invalidationEpoch === epochBeforeFetch) {
        this.set(result.permissions, Date.now());
      }
      return result;
    }

    if (this.invalidationEpoch === epochBeforeFetch) {
      this.cachedState = null;
      this.fetchedAtMs = 0;
    }
    return result;
  }
}
