import { Building2, Lock, Shield, SlidersHorizontal, Smartphone, UserCog } from 'lucide-react';
import {
  ADMIN_MODULE_KEYS,
  AdminModuleKey,
  CompanyModulePermissions,
  EMPLOYEE_MODULE_KEYS,
  EmployeeModuleKey,
  ModulePermissionsState,
  createFullCompanyModulePermissions,
  getModulesForRole,
} from '../../../shared/modules';
import { useLanguage } from '../../contexts/LanguageContext';

const ADMIN_OPERATIONAL_KEYS: ReadonlySet<AdminModuleKey> = new Set([
  'admin_dashboard',
  'admin_employees',
  'admin_schedules',
  'admin_workplaces',
  'admin_entries',
  'admin_occurrences',
]);

interface CompanyModulesSelectorProps {
  value: CompanyModulePermissions | null;
  onChange: (nextValue: CompanyModulePermissions | null) => void;
  globalPermissions?: ModulePermissionsState | null;
  disabled?: boolean;
  companyName?: string;
}

export function CompanyModulesSelector({
  value,
  onChange,
  globalPermissions,
  disabled = false,
  companyName,
}: CompanyModulesSelectorProps) {
  const { language, tx } = useLanguage();
  const adminModules = getModulesForRole('ADMINISTRADOR');
  const employeeModules = getModulesForRole('FUNCIONARIO');
  const isCustom = value !== null;

  const buildGlobalAwareCompanyMap = (): CompanyModulePermissions => {
    const base = createFullCompanyModulePermissions();
    for (const key of ADMIN_MODULE_KEYS) {
      if (globalPermissions && globalPermissions.administrador[key] === false) {
        base.administrador[key] = false;
      }
    }
    for (const key of EMPLOYEE_MODULE_KEYS) {
      if (globalPermissions && globalPermissions.funcionario[key] === false) {
        base.funcionario[key] = false;
      }
    }
    return base;
  };

  const handleSelectMode = (mode: 'global' | 'custom') => {
    if (disabled) return;
    if (mode === 'global') {
      onChange(null);
      return;
    }
    onChange(buildGlobalAwareCompanyMap());
  };

  const handleToggleAdmin = (key: AdminModuleKey) => {
    if (disabled || !value) return;
    if (globalPermissions && globalPermissions.administrador[key] === false) return;
    onChange({
      ...value,
      administrador: {
        ...value.administrador,
        [key]: !value.administrador[key],
      },
    });
  };

  const handleToggleEmployee = (key: EmployeeModuleKey) => {
    if (disabled || !value) return;
    if (globalPermissions && globalPermissions.funcionario[key] === false) return;
    onChange({
      ...value,
      funcionario: {
        ...value.funcionario,
        [key]: !value.funcionario[key],
      },
    });
  };

  const applyAdminPreset = (preset: 'all' | 'operational' | 'none') => {
    if (disabled || !value) return;
    const nextAdmin = { ...value.administrador };
    for (const key of ADMIN_MODULE_KEYS) {
      const globallyBlocked = globalPermissions?.administrador[key] === false;
      if (globallyBlocked) {
        nextAdmin[key] = false;
      } else if (preset === 'all') {
        nextAdmin[key] = true;
      } else if (preset === 'operational') {
        nextAdmin[key] = ADMIN_OPERATIONAL_KEYS.has(key);
      } else {
        nextAdmin[key] = false;
      }
    }
    onChange({
      ...value,
      administrador: nextAdmin,
    });
  };

  const applyEmployeePreset = (preset: 'all' | 'clock_only' | 'none') => {
    if (disabled || !value) return;
    const nextEmp = { ...value.funcionario };
    for (const key of EMPLOYEE_MODULE_KEYS) {
      const globallyBlocked = globalPermissions?.funcionario[key] === false;
      if (globallyBlocked) {
        nextEmp[key] = false;
      } else if (preset === 'all') {
        nextEmp[key] = true;
      } else if (preset === 'clock_only') {
        nextEmp[key] = key === 'employee_clock_in';
      } else {
        nextEmp[key] = false;
      }
    }
    onChange({
      ...value,
      funcionario: nextEmp,
    });
  };

  const effectiveAdminCount = ADMIN_MODULE_KEYS.filter((key) => {
    const globallyEnabled = !globalPermissions || globalPermissions.administrador[key] === true;
    if (!globallyEnabled) return false;
    return value ? value.administrador[key] === true : true;
  }).length;

  const effectiveEmployeeCount = EMPLOYEE_MODULE_KEYS.filter((key) => {
    const globallyEnabled = !globalPermissions || globalPermissions.funcionario[key] === true;
    if (!globallyEnabled) return false;
    return value ? value.funcionario[key] === true : true;
  }).length;

  return (
    <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-indigo-600" />
          <div>
            <p className="text-xs font-bold text-slate-900">
              {companyName
                ? tx(`Módulos contratados — ${companyName}`, `Enabled modules — ${companyName}`)
                : tx('Módulos disponíveis para esta empresa', 'Available modules for this company')}
            </p>
            <p className="text-[11px] text-slate-500">
              {tx(
                `Admin: ${effectiveAdminCount}/${ADMIN_MODULE_KEYS.length} · Funcionário: ${effectiveEmployeeCount}/${EMPLOYEE_MODULE_KEYS.length}`,
                `Admin: ${effectiveAdminCount}/${ADMIN_MODULE_KEYS.length} · Employee: ${effectiveEmployeeCount}/${EMPLOYEE_MODULE_KEYS.length}`
              )}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode('global')}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              !isCustom
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            } disabled:opacity-50`}
          >
            {tx('Padrão Global', 'Global Default')}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode('custom')}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              isCustom
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            } disabled:opacity-50`}
          >
            {tx('Personalizar empresa', 'Customize client')}
          </button>
        </div>
      </div>

      {!isCustom ? (
        <div className="flex items-start gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-[11px] text-slate-600">
          <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
          <span>
            {tx(
              'Esta empresa segue todos os módulos ativos na matriz global. Selecione "Personalizar empresa" para ativar ou desativar módulos especificamente para este cliente.',
              'This company inherits all active modules from the global matrix. Select "Customize client" to enable or disable modules specifically for this client.'
            )}
          </span>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
            <SlidersHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>
              {tx(
                'Módulos desativados para esta empresa ficam imediatamente bloqueados para todos os seus administradores e funcionários (interface, rotas, APIs e base de dados).',
                'Modules disabled for this company are immediately blocked for all of its administrators and employees (UI, routes, APIs, and database).'
              )}
            </span>
          </div>

          {/* Bloco Administrador */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <UserCog className="h-3.5 w-3.5 text-indigo-600" />
                <span>{tx('Módulos do Administrador', 'Administrator Modules')}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => applyAdminPreset('all')}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  {tx('Todos', 'All')}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => applyAdminPreset('operational')}
                  className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  {tx('Operacional', 'Operational')}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => applyAdminPreset('none')}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                  {tx('Limpar', 'Clear')}
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {adminModules.map((mod) => {
                const key = mod.key as AdminModuleKey;
                const globallyBlocked = globalPermissions?.administrador[key] === false;
                const checked = !globallyBlocked && value.administrador[key] === true;
                const label = language === 'en' ? mod.labelEn : mod.labelPt;

                return (
                  <label
                    key={mod.key}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                      globallyBlocked || disabled
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100/80 opacity-65'
                        : checked
                          ? 'border-indigo-300 bg-indigo-50/40 shadow-2xs'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">{label}</p>
                      {globallyBlocked && (
                        <p className="flex items-center gap-1 text-[10px] text-amber-700">
                          <Lock className="h-2.5 w-2.5 shrink-0" />
                          <span>{tx('Desativado globalmente', 'Disabled globally')}</span>
                        </p>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled || globallyBlocked}
                      onChange={() => handleToggleAdmin(key)}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Bloco Funcionário */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Smartphone className="h-3.5 w-3.5 text-indigo-600" />
                <span>{tx('Módulos do Funcionário (Mobile)', 'Employee Modules (Mobile)')}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => applyEmployeePreset('all')}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  {tx('Todos', 'All')}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => applyEmployeePreset('clock_only')}
                  className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  {tx('Só Ponto', 'Clock-in only')}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => applyEmployeePreset('none')}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                  {tx('Limpar', 'Clear')}
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {employeeModules.map((mod) => {
                const key = mod.key as EmployeeModuleKey;
                const globallyBlocked = globalPermissions?.funcionario[key] === false;
                const checked = !globallyBlocked && value.funcionario[key] === true;
                const label = language === 'en' ? mod.labelEn : mod.labelPt;

                return (
                  <label
                    key={mod.key}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                      globallyBlocked || disabled
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100/80 opacity-65'
                        : checked
                          ? 'border-indigo-300 bg-indigo-50/40 shadow-2xs'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">{label}</p>
                      {globallyBlocked && (
                        <p className="flex items-center gap-1 text-[10px] text-amber-700">
                          <Lock className="h-2.5 w-2.5 shrink-0" />
                          <span>{tx('Desativado globalmente', 'Disabled globally')}</span>
                        </p>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled || globallyBlocked}
                      onChange={() => handleToggleEmployee(key)}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
