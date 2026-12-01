import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createDefaultModulePermissions,
  isAnyRequiredModuleEnabled,
  isModuleEnabledForRole,
  normalizeModulePermissions,
  resolveFirstAuthorizedRoute,
  resolveRequiredModulesForApiRoute,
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
    expect(rulesCode).toContain("isRoleModuleEnabled('funcionario', 'employee_clock_in')");
  });
});
