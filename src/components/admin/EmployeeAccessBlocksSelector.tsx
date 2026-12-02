import { Lock, Shield, Smartphone } from 'lucide-react';
import {
  CompanyModulePermissionsInput,
  EMPLOYEE_MODULE_KEYS,
  EmployeeModuleKey,
  EmployeeModulePermissions,
  ModulePermissionsState,
  createFullEmployeeModulePermissions,
  getModulesForRole,
} from '../../../shared/modules';
import { useLanguage } from '../../contexts/LanguageContext';

interface EmployeeAccessBlocksSelectorProps {
  value: EmployeeModulePermissions | null;
  onChange: (nextValue: EmployeeModulePermissions | null) => void;
  globalPermissions?: ModulePermissionsState | null;
  companyPermissions?: CompanyModulePermissionsInput;
  disabled?: boolean;
}

export function EmployeeAccessBlocksSelector({
  value,
  onChange,
  globalPermissions,
  companyPermissions,
  disabled = false,
}: EmployeeAccessBlocksSelectorProps) {
  const { language, tx } = useLanguage();
  const employeeModules = getModulesForRole('FUNCIONARIO');
  const isCustom = value !== null;

  const isKeyBlocked = (key: EmployeeModuleKey): 'global' | 'company' | null => {
    if (globalPermissions && globalPermissions.funcionario[key] === false) {
      return 'global';
    }
    if (companyPermissions?.funcionario && companyPermissions.funcionario[key] === false) {
      return 'company';
    }
    return null;
  };

  const buildAllowedFullMap = (): EmployeeModulePermissions => {
    const base = createFullEmployeeModulePermissions();
    for (const key of EMPLOYEE_MODULE_KEYS) {
      if (isKeyBlocked(key) !== null) {
        base[key] = false;
      }
    }
    return base;
  };

  const handleSelectMode = (mode: 'full' | 'custom') => {
    if (disabled) return;
    if (mode === 'full') {
      onChange(null);
      return;
    }
    onChange(buildAllowedFullMap());
  };

  const handleToggleModule = (key: EmployeeModuleKey) => {
    if (disabled || !value) return;
    if (isKeyBlocked(key) !== null) return;
    onChange({
      ...value,
      [key]: !value[key],
    });
  };

  const applyPreset = (preset: 'all' | 'clock_only' | 'none') => {
    if (disabled) return;
    const next = createFullEmployeeModulePermissions();
    for (const key of EMPLOYEE_MODULE_KEYS) {
      if (isKeyBlocked(key) !== null) {
        next[key] = false;
      } else if (preset === 'all') {
        next[key] = true;
      } else if (preset === 'clock_only') {
        next[key] = key === 'employee_clock_in';
      } else {
        next[key] = false;
      }
    }
    onChange(next);
  };

  const effectiveEnabledCount = EMPLOYEE_MODULE_KEYS.filter((key) => {
    if (isKeyBlocked(key) !== null) return false;
    return value ? value[key] === true : true;
  }).length;

  return (
    <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-indigo-600" />
          <div>
            <p className="text-xs font-bold text-slate-900">
              {tx('Módulos do funcionário (Mobile)', 'Employee modules (Mobile)')}
            </p>
            <p className="text-[11px] text-slate-500">
              {tx(
                `${effectiveEnabledCount} de ${EMPLOYEE_MODULE_KEYS.length} módulos ativos`,
                `${effectiveEnabledCount} of ${EMPLOYEE_MODULE_KEYS.length} modules enabled`
              )}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode('full')}
            className={`rounded-md px-2 py-1 font-semibold transition ${
              !isCustom
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            } disabled:opacity-50`}
          >
            {tx('Acesso completo', 'Full access')}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode('custom')}
            className={`rounded-md px-2 py-1 font-semibold transition ${
              isCustom
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            } disabled:opacity-50`}
          >
            {tx('Personalizar', 'Customize')}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50/60 px-2.5 py-1.5 text-[11px] font-medium text-indigo-900">
        <Smartphone className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
        <span>
          {tx(
            'Acesso exclusivo em dispositivo móvel (Android / iOS) — bloqueado em computadores.',
            'Mobile device only access (Android / iOS) — blocked on desktop computers.'
          )}
        </span>
      </div>

      {!isCustom ? (
        <div className="flex items-start gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-[11px] text-slate-600">
          <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
          <span>
            {tx(
              'O colaborador terá acesso a todos os módulos permitidos à empresa na aplicação móvel.',
              'The employee will have access to all modules allowed for the company in the mobile app.'
            )}
          </span>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-slate-600">
              {tx('Módulos autorizados:', 'Authorized modules:')}
            </span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset('all')}
                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {tx('Todos', 'All')}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset('clock_only')}
                className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {tx('Só Ponto', 'Clock-in only')}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset('none')}
                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                {tx('Limpar', 'Clear')}
              </button>
            </div>
          </div>

          <div className="grid gap-1.5 sm:grid-cols-2">
            {employeeModules.map((mod) => {
              const key = mod.key as EmployeeModuleKey;
              const blockedReason = isKeyBlocked(key);
              const blocked = blockedReason !== null;
              const checked = !blocked && value[key] === true;
              const label = language === 'en' ? mod.labelEn : mod.labelPt;

              return (
                <label
                  key={mod.key}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                    blocked || disabled
                      ? 'cursor-not-allowed border-slate-200 bg-slate-100/80 opacity-65'
                      : checked
                        ? 'border-indigo-300 bg-white shadow-2xs'
                        : 'border-slate-200 bg-white/60 hover:bg-white'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-800">{label}</p>
                    {blockedReason === 'global' && (
                      <p className="flex items-center gap-1 text-[10px] text-amber-700">
                        <Lock className="h-2.5 w-2.5 shrink-0" />
                        <span>{tx('Desativado globalmente', 'Disabled globally')}</span>
                      </p>
                    )}
                    {blockedReason === 'company' && (
                      <p className="flex items-center gap-1 text-[10px] text-amber-700">
                        <Lock className="h-2.5 w-2.5 shrink-0" />
                        <span>{tx('Desativado para a empresa', 'Disabled for company')}</span>
                      </p>
                    )}
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled || blocked}
                    onChange={() => handleToggleModule(key)}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
