import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  countEnabledAdminModules,
  countEnabledEmployeeModules,
  createDefaultModulePermissions,
  createFullAdminModulePermissions,
  createFullCompanyModulePermissions,
  createFullEmployeeModulePermissions,
  isAnyRequiredModuleEnabled,
  isModuleEnabledForRole,
  normalizeAdminModuleOverrides,
  normalizeCompanyModulePermissions,
  normalizeEmployeeModuleOverrides,
  normalizeModulePermissions,
  resolveFirstAuthorizedRoute,
  resolveRequiredModulesForApiRoute,
  validateAdminModuleOverridesPayload,
  validateEmployeeModuleOverridesPayload,
  validateStrictCompanyModulePermissionsPayload,
  validateStrictModulePermissionsPayload,
} from '../shared/modules';

describe('Arquitetura modular e controlo hierárquico de permissões', () => {
  it('ativa todos os módulos por omissão e impede a desativação de superadmin_modules', () => {
    const defaults = createDefaultModulePermissions();

    expect(isModuleEnabledForRole(defaults, 'SUPERADMIN', 'superadmin_modules')).toBe(true);
    expect(isModuleEnabledForRole(defaults, 'ADMINISTRADOR', 'admin_dashboard')).toBe(true);
    expect(isModuleEnabledForRole(defaults, 'FUNCIONARIO', 'employee_clock_in')).toBe(true);

    const normalized = normalizeModulePermissions({
      superadmin: { superadmin_modules: false, superadmin_plans: false },
      administrador: { admin_reports: false },
      funcionario: { employee_history: false },
    });

    // O módulo superadmin_modules é sempre mantido ativo para evitar bloqueio permanente
    expect(normalized.superadmin.superadmin_modules).toBe(true);
    expect(normalized.superadmin.superadmin_plans).toBe(false);
    expect(normalized.administrador.admin_reports).toBe(false);
    expect(normalized.administrador.admin_employees).toBe(true);
    expect(normalized.funcionario.employee_history).toBe(false);
    expect(normalized.funcionario.employee_clock_in).toBe(true);

    const strictResult = validateStrictModulePermissionsPayload(normalized);
    expect(strictResult.valid).toBe(true);
  });

  it('isola permissões estritamente por nível hierárquico e impede acesso cruzado', () => {
    const perms = createDefaultModulePermissions();

    expect(isModuleEnabledForRole(perms, 'FUNCIONARIO', 'admin_dashboard')).toBe(false);
    expect(isModuleEnabledForRole(perms, 'FUNCIONARIO', 'superadmin_modules')).toBe(false);
    expect(isModuleEnabledForRole(perms, 'ADMINISTRADOR', 'superadmin_companies')).toBe(false);
    expect(isModuleEnabledForRole(perms, 'ADMINISTRADOR', 'employee_clock_in')).toBe(false);

    // Superadmin mantém inspeção transversal de empresa e simulação PWA
    expect(isModuleEnabledForRole(perms, 'SUPERADMIN', 'admin_dashboard')).toBe(true);
    expect(isModuleEnabledForRole(perms, 'SUPERADMIN', 'employee_clock_in')).toBe(true);
  });

  it('resolve corretamente a rota inicial autorizada quando o módulo principal é desativado', () => {
    const perms = normalizeModulePermissions({
      administrador: {
        admin_dashboard: false,
        admin_employees: false,
        admin_compensation: true,
      },
      funcionario: {
        employee_clock_in: false,
        employee_history: false,
        employee_timesheet: false,
        employee_justifications: false,
        employee_profile: false,
      },
    });

    expect(resolveFirstAuthorizedRoute(perms, 'ADMINISTRADOR')).toBe('/admin/remuneracoes');
    expect(resolveFirstAuthorizedRoute(perms, 'FUNCIONARIO')).toBeNull();
  });

  it('bloqueia endpoints da API no backend quando o módulo correspondente está desativado', () => {
    const perms = normalizeModulePermissions({
      administrador: {
        admin_reports: false,
        admin_timesheets: false,
        admin_entries: false,
        admin_employees: true,
        admin_admins: true,
      },
      funcionario: {
        employee_clock_in: false,
        employee_timesheet: false,
        employee_profile: true,
      },
    });

    const empPunchReq = resolveRequiredModulesForApiRoute(
      '/api/time-entries/prepare',
      'FUNCIONARIO'
    );
    expect(empPunchReq).toEqual({ anyOf: ['employee_clock_in'] });
    expect(isAnyRequiredModuleEnabled(perms, 'FUNCIONARIO', empPunchReq)).toBe(false);
    expect(resolveRequiredModulesForApiRoute('/api/time-entries/confirm', 'FUNCIONARIO')).toEqual({
      anyOf: ['employee_clock_in'],
    });
    expect(resolveRequiredModulesForApiRoute('/api/time-entries/cancel', 'FUNCIONARIO')).toEqual({
      anyOf: ['employee_clock_in'],
    });

    const empBioReq = resolveRequiredModulesForApiRoute('/api/biometrics/challenge', 'FUNCIONARIO');
    expect(isAnyRequiredModuleEnabled(perms, 'FUNCIONARIO', empBioReq)).toBe(true);

    const empHoursReq = resolveRequiredModulesForApiRoute('/api/workday/calculate', 'FUNCIONARIO');
    expect(isAnyRequiredModuleEnabled(perms, 'FUNCIONARIO', empHoursReq)).toBe(false);

    const adminReportsReq = resolveRequiredModulesForApiRoute(
      '/api/reports/blueprint',
      'ADMINISTRADOR'
    );
    expect(isAnyRequiredModuleEnabled(perms, 'ADMINISTRADOR', adminReportsReq)).toBe(false);

    const adminRevokeReq = resolveRequiredModulesForApiRoute(
      '/api/auth/revoke-user',
      'ADMINISTRADOR'
    );
    expect(isAnyRequiredModuleEnabled(perms, 'ADMINISTRADOR', adminRevokeReq)).toBe(true);

    // Superadmin nunca fica bloqueado nos endpoints transversais
    expect(resolveRequiredModulesForApiRoute('/api/reports/blueprint', 'SUPERADMIN')).toBeNull();
  });

  it('mantém guardas obrigatórios no App.tsx, server.ts e firestore.rules', () => {
    const appCode = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    expect(appCode).toContain('<ModuleGuard moduleKey="admin_reports"');
    expect(appCode).toContain('<ModuleGuard moduleKey="employee_clock_in"');
    expect(appCode).toContain('<ModuleGuard moduleKey="superadmin_modules"');

    const serverCode = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
    expect(serverCode).toContain('MODULE_ACCESS_DENIED');
    expect(serverCode).toContain('resolveRequiredModulesForApiRoute');

    const rulesCode = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
    expect(rulesCode).toContain('function isRoleModuleEnabled(');
    expect(rulesCode).toContain('function isRoleModuleEnabledFromData(');
    expect(rulesCode).toContain('function isCompanyModuleAllowed(');
    expect(rulesCode).toContain('function isCompanyModuleAllowedFromData(');
    expect(rulesCode).toContain('function isEmployeeModuleAllowed(');
    expect(rulesCode).toContain("isEmployeeModuleAllowed('employee_clock_in')");
    expect(rulesCode).toContain('function isTimeEntryCreateAuthorized(');
    expect(rulesCode).toContain('function isAdminModuleAllowed(');
    expect(rulesCode).toContain('function isAdminOfCompany(');
  });

  it('aplica blocos individuais de acesso por administrador mantendo o teto global e rota inicial segura', () => {
    const globalPerms = normalizeModulePermissions({
      administrador: {
        admin_dashboard: true,
        admin_employees: true,
        admin_schedules: true,
        admin_workplaces: true,
        admin_entries: true,
        admin_reports: false,
      },
    });

    const restrictedAdminBlocks = createFullAdminModulePermissions();
    restrictedAdminBlocks.admin_dashboard = false;
    restrictedAdminBlocks.admin_employees = false;
    restrictedAdminBlocks.admin_compensation = false;
    restrictedAdminBlocks.admin_schedules = true;
    restrictedAdminBlocks.admin_workplaces = true;
    restrictedAdminBlocks.admin_entries = true;
    restrictedAdminBlocks.admin_occurrences = false;
    restrictedAdminBlocks.admin_timesheets = false;
    restrictedAdminBlocks.admin_signatures = false;
    restrictedAdminBlocks.admin_reports = true; // Teto global está false, não deve conceder acesso
    restrictedAdminBlocks.admin_admins = false;
    restrictedAdminBlocks.admin_settings = false;

    const strictOverride = validateAdminModuleOverridesPayload(restrictedAdminBlocks);
    expect(strictOverride.valid).toBe(true);

    expect(
      isModuleEnabledForRole(globalPerms, 'ADMINISTRADOR', 'admin_dashboard', restrictedAdminBlocks)
    ).toBe(false);
    expect(
      isModuleEnabledForRole(globalPerms, 'ADMINISTRADOR', 'admin_schedules', restrictedAdminBlocks)
    ).toBe(true);
    expect(
      isModuleEnabledForRole(globalPerms, 'ADMINISTRADOR', 'admin_reports', restrictedAdminBlocks)
    ).toBe(false);

    expect(resolveFirstAuthorizedRoute(globalPerms, 'ADMINISTRADOR', restrictedAdminBlocks)).toBe(
      '/admin/jornadas'
    );

    const counted = countEnabledAdminModules(globalPerms, restrictedAdminBlocks);
    expect(counted).toEqual({ enabled: 3, total: 12 });

    expect(normalizeAdminModuleOverrides(null)).toBeNull();

    const timesheetsReq = resolveRequiredModulesForApiRoute(
      '/api/timesheets/prepare-snapshot',
      'ADMINISTRADOR'
    );
    expect(
      isAnyRequiredModuleEnabled(globalPerms, 'ADMINISTRADOR', timesheetsReq, restrictedAdminBlocks)
    ).toBe(false);

    const workdayReq = resolveRequiredModulesForApiRoute('/api/workday/calculate', 'ADMINISTRADOR');
    expect(
      isAnyRequiredModuleEnabled(globalPerms, 'ADMINISTRADOR', workdayReq, restrictedAdminBlocks)
    ).toBe(true);
  });

  it('vincula empresa, administrador e dados operacionais desde o início via companyId', () => {
    const companiesPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/superadmin/CompaniesPage.tsx'),
      'utf-8'
    );
    expect(companiesPage).toContain('createCompanyAdminAccount');
    expect(companiesPage).toContain('AdminAccessBlocksSelector');
    expect(companiesPage).toContain('checkAdminUsernameAvailable');

    const adminsPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/admin/AdminsPage.tsx'),
      'utf-8'
    );
    expect(adminsPage).toContain('updateCompanyAdminPermissions');
    expect(adminsPage).toContain('AdminAccessBlocksSelector');

    const schedulesPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/admin/SchedulesPage.tsx'),
      'utf-8'
    );
    expect(schedulesPage).toContain("where('companyId', '==', profile.companyId)");
    expect(schedulesPage).not.toContain('array-contains');
  });

  it('impõe a hierarquia de 3 camadas (global && empresa && utilizador) para administradores e funcionários', () => {
    const globalPerms = createDefaultModulePermissions();

    const companyModules = createFullCompanyModulePermissions();
    companyModules.administrador.admin_reports = false;
    companyModules.administrador.admin_compensation = false;
    companyModules.funcionario.employee_justifications = false;

    const companyStrict = validateStrictCompanyModulePermissionsPayload(companyModules);
    expect(companyStrict.valid).toBe(true);
    expect(normalizeCompanyModulePermissions(null)).toBeNull();

    // Mesmo que o admin tenha override = true, o teto da empresa bloqueia admin_reports e admin_compensation
    const adminOverride = createFullAdminModulePermissions();
    adminOverride.admin_reports = true;
    adminOverride.admin_employees = false;

    expect(
      isModuleEnabledForRole(
        globalPerms,
        'ADMINISTRADOR',
        'admin_reports',
        adminOverride,
        companyModules
      )
    ).toBe(false);
    expect(
      isModuleEnabledForRole(
        globalPerms,
        'ADMINISTRADOR',
        'admin_compensation',
        adminOverride,
        companyModules
      )
    ).toBe(false);
    expect(
      isModuleEnabledForRole(
        globalPerms,
        'ADMINISTRADOR',
        'admin_employees',
        adminOverride,
        companyModules
      )
    ).toBe(false);
    expect(
      isModuleEnabledForRole(
        globalPerms,
        'ADMINISTRADOR',
        'admin_dashboard',
        adminOverride,
        companyModules
      )
    ).toBe(true);

    expect(countEnabledAdminModules(globalPerms, adminOverride, companyModules)).toEqual({
      enabled: 9,
      total: 12,
    });

    // Funcionário: empresa bloqueou justificações; utilizador individual bloqueou clock_in e history
    const empOverride = createFullEmployeeModulePermissions();
    empOverride.employee_clock_in = false;
    empOverride.employee_history = false;
    empOverride.employee_justifications = true; // Bloqueado na empresa -> deve continuar false

    expect(validateEmployeeModuleOverridesPayload(empOverride).valid).toBe(true);
    expect(normalizeEmployeeModuleOverrides(null)).toBeNull();

    expect(
      isModuleEnabledForRole(
        globalPerms,
        'FUNCIONARIO',
        'employee_justifications',
        undefined,
        companyModules,
        empOverride
      )
    ).toBe(false);
    expect(
      isModuleEnabledForRole(
        globalPerms,
        'FUNCIONARIO',
        'employee_clock_in',
        undefined,
        companyModules,
        empOverride
      )
    ).toBe(false);
    expect(
      isModuleEnabledForRole(
        globalPerms,
        'FUNCIONARIO',
        'employee_timesheet',
        undefined,
        companyModules,
        empOverride
      )
    ).toBe(true);

    expect(countEnabledEmployeeModules(globalPerms, empOverride, companyModules)).toEqual({
      enabled: 2,
      total: 5,
    });

    expect(
      resolveFirstAuthorizedRoute(
        globalPerms,
        'FUNCIONARIO',
        undefined,
        companyModules,
        empOverride
      )
    ).toBe('/app/espelho');

    const punchReq = resolveRequiredModulesForApiRoute('/api/time-entries/prepare', 'FUNCIONARIO');
    expect(
      isAnyRequiredModuleEnabled(
        globalPerms,
        'FUNCIONARIO',
        punchReq,
        undefined,
        companyModules,
        empOverride
      )
    ).toBe(false);

    const hoursReq = resolveRequiredModulesForApiRoute('/api/workday/calculate', 'FUNCIONARIO');
    expect(
      isAnyRequiredModuleEnabled(
        globalPerms,
        'FUNCIONARIO',
        hoursReq,
        undefined,
        companyModules,
        empOverride
      )
    ).toBe(true);
  });

  it('integra seletores de módulos por empresa e por funcionário na interface administrativa', () => {
    const companiesPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/superadmin/CompaniesPage.tsx'),
      'utf-8'
    );
    expect(companiesPage).toContain('CompanyModulesSelector');
    expect(companiesPage).toContain('enabledModules');

    const modulesPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/superadmin/ModulesPage.tsx'),
      'utf-8'
    );
    expect(modulesPage).toContain('CompanyModulesSelector');
    expect(modulesPage).toContain('enabledModules');

    const employeesPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/admin/EmployeesPage.tsx'),
      'utf-8'
    );
    expect(employeesPage).toContain('EmployeeAccessBlocksSelector');

    const employeeAccessModal = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/admin/EmployeeAccessModal.tsx'),
      'utf-8'
    );
    expect(employeeAccessModal).toContain('EmployeeAccessBlocksSelector');
    expect(employeeAccessModal).toContain('updateEmployeeModulePermissions');
  });

  it('garante que firestore.rules usa helpers de leitura única e não excede o orçamento de get/exists na criação de funcionários pelo administrador', () => {
    const rulesCode = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');

    expect(rulesCode).toContain('function userResource(');
    expect(rulesCode).toContain('function companyResource(');
    expect(rulesCode).toContain('function moduleConfigResource(');
    expect(rulesCode).toContain('function hasAnyAdminModuleWithResources(');
    expect(rulesCode).toContain('function hasAnyEmployeeModuleWithResources(');
    expect(rulesCode).toContain('function canSuperOrAdminCreateInCompany(');
    expect(rulesCode).toContain('function canCreateUserWithRes(');
    expect(rulesCode).toContain('function canCreateCompensationWithRes(');
    expect(rulesCode).toContain('function canEmployeeCreateOccurrence(');
    expect(rulesCode).toContain('function canEmployeeCreateWorkplaceTransfer(');
    expect(rulesCode).toContain('function canEmployeeCreateReport(');

    // Helpers duplicados (exists + get) e cadeias OR multi-módulo aumentam leituras acima de 10/20
    expect(rulesCode).not.toContain('function userDocExists(');
    expect(rulesCode).not.toContain('function moduleConfigExists(');
    expect(rulesCode).not.toContain('function companyDocExists(');
    expect(rulesCode).not.toContain("isAdminModuleAllowed('admin_employees') ||");
    expect(rulesCode).not.toContain("isEmployeeModuleAllowed('employee_clock_in') ||");
  });

  it('condiciona campos de taxa horária em EmployeesPage à permissão admin_compensation', () => {
    const employeesPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/admin/EmployeesPage.tsx'),
      'utf-8'
    );
    expect(employeesPage).toContain(
      "const canManageCompensation = isModuleEnabled('admin_compensation');"
    );
    expect(employeesPage).toContain('canManageCompensation &&');
    expect(employeesPage).toContain('await syncEmployeeEmailInvitationSafe(');
  });

  it('reforça segurança em firestore.rules (utilizador ativo, nulidade em get, auditoria isolada, admin_settings restrito e integridade de ponto)', () => {
    const rulesCode = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');

    expect(rulesCode).toContain('function isActiveRegisteredUser(');
    expect(rulesCode).toContain('function isActiveRegisteredAuditActor(');
    expect(rulesCode).toContain('inviteId == request.auth.token.email.lower()');
    expect(rulesCode).toContain("&& data.integrityHash.matches('^[a-f0-9]{64}$')");
    expect(rulesCode).toContain("(data.gpsStatus == 'DISPENSA_GPS' && data.source == 'PAINEL')");
    expect(rulesCode).toContain(
      'exists(/databases/$(database)/documents/timeEntries/$(incoming().timeEntryId))'
    );
    expect(rulesCode).toContain(
      'get(/databases/$(database)/documents/workplaces/$(incoming().toWorkplaceId)).data.active == true'
    );

    // admin_settings não pode alterar adminUids nem workplaceIds na empresa
    expect(rulesCode).not.toContain(
      "'overtimeHourlyRateEur', 'workplaceIds', 'adminUids', 'updatedAt']) && isAdminModuleAllowedWithResources(uRes.data, companyResource(companyId), moduleConfigResource(), 'admin_settings')"
    );
    // biometricCredentials allow get não deve ignorar controlo de módulos de administrador
    expect(rulesCode).not.toContain('|| (isCompanyAdmin(existing().companyId))');
  });
});
