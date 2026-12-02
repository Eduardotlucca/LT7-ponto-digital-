import { Lock, Shield, SlidersHorizontal } from 'lucide-react';
import {
  ADMIN_MODULE_KEYS,
  AdminModuleKey,
  AdminModulePermissions,
  CompanyModulePermissionsInput,
  ModulePermissionsState,
  createFullAdminModulePermissions,
  getModulesForRole,
} from '../../../shared/modules';
import { useLanguage } from '../../contexts/LanguageContext';

const OPERATIONAL_PRESET_KEYS: ReadonlySet<AdminModuleKey> = new Set([
  'admin_dashboard',
  'admin_employees',
  'admin_schedules',
  'admin_workplaces',
  'admin_entries',
  'admin_occurrences',
]);

interface AdminAccessBlocksSelectorProps {
  value: AdminModulePermissions | null;
  onChange: (nextValue: AdminModulePermissions | null) => void;
  globalPermissions?: ModulePermissionsState | null;
  companyPermissions?: CompanyModulePermissionsInput;
  disabled?: boolean;
  disabledKeys?: readonly AdminModuleKey[];
}

export function AdminAccessBlocksSelector({
  value,
  onChange,
  globalPermissions,
  companyPermissions,
  disabled = false,
  disabledKeys = [],
}: AdminAccessBlocksSelectorProps) {
  const { language, tx } = useLanguage();
  const adminModules = getModulesForRole('ADMINISTRADOR');
  const isCustom = value !== null;
  const disabledKeySet = new Set<AdminModuleKey>(disabledKeys);

  const getBlockedReason = (key: AdminModuleKey): 'global' | 'company' | null => {
    if (globalPermissions && globalPermissions.administrador[key] === false) {
      return 'global';
    }
    if (companyPermissions?.administrador && companyPermissions.administrador[key] === false) {
      return 'company';
    }
    return null;
  };

  const buildGlobalAwareFullMap = (): AdminModulePermissions => {
    const base = createFullAdminModulePermissions();
    for (const key of ADMIN_MODULE_KEYS) {
      if (getBlockedReason(key) !== null) {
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
    onChange(buildGlobalAwareFullMap());
  };

  const handleToggleModule = (key: AdminModuleKey) => {
    if (disabled || !value) return;
    if (disabledKeySet.has(key)) return;
    if (getBlockedReason(key) !== null) return;
    onChange({
      ...value,
      [key]: !value[key],
    });
  };

  const applyPreset = (preset: 'all' | 'operational' | 'none') => {
    if (disabled) return;
    const next = createFullAdminModulePermissions();
    for (const key of ADMIN_MODULE_KEYS) {
      const blockedReason = getBlockedReason(key);
      if (blockedReason !== null) {
        next[key] = false;
      } else if (preset === 'all') {
        next[key] = true;
      } else if (preset === 'operational') {
        next[key] = OPERATIONAL_PRESET_KEYS.has(key);
      } else {
        next[key] = false;
      }
    }
    onChange(next);
  };

  const effectiveEnabledCount = ADMIN_MODULE_KEYS.filter((key) => {
    if (getBlockedReason(key) !== null) return false;
    return value ? value[key] === true : true;
  }).length;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
          <div>
            <p className="text-xs font-bold text-slate-900">
              {tx('Blocos de acesso do administrador', 'Administrator access blocks')}
            </p>
            <p className="text-[11px] text-slate-500">
              {tx(
                `${effectiveEnabledCount} de ${ADMIN_MODULE_KEYS.length} módulos ativos para este administrador`,
                `${effectiveEnabledCount} of ${ADMIN_MODULE_KEYS.length} modules enabled for this administrator`
              )}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelectMode('full')}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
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
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              isCustom
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            } disabled:opacity-50`}
          >
            {tx('Personalizar blocos', 'Customize blocks')}
          </button>
        </div>
      </div>

      {!isCustom ? (
        <div className="flex items-start gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-[11px] text-slate-600">
          <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
          <span>
            {tx(
              'Este administrador terá acesso a todos os módulos permitidos para esta empresa e para o nível Administrador.',
              'This administrator will have access to all modules allowed for this company and the Administrator tier.'
            )}
          </span>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-600">
              {tx(
                'Selecione exatamente os blocos que este administrador pode aceder:',
                'Select the exact blocks this administrator can access:'
              )}
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset('all')}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {tx('Todos', 'All')}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset('operational')}
                className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {tx('Operacional', 'Operational')}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => applyPreset('none')}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                {tx('Limpar', 'Clear')}
              </button>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {adminModules.map((mod) => {
              const key = mod.key as AdminModuleKey;
              const blockedReason = getBlockedReason(key);
              const blockedByHierarchy = blockedReason !== null;
              const lockedKey = disabledKeySet.has(key);
              const checked = !blockedByHierarchy && value[key] === true;
              const label = language === 'en' ? mod.labelEn : mod.labelPt;

              return (
                <label
                  key={mod.key}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                    blockedByHierarchy || lockedKey || disabled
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
                    disabled={disabled || blockedByHierarchy || lockedKey}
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
