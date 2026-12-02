import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Globe2,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  UserCog,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  AppHierarchyRole,
  AppModuleKey,
  CompanyModulePermissions,
  ModulePermissionsState,
  createDefaultModulePermissions,
  getModulesForRole,
  normalizeCompanyModulePermissions,
  normalizeModulePermissions,
  validateStrictCompanyModulePermissionsPayload,
} from '../../../shared/modules';
import { PageHeader } from '../../components/common/PageHeader';
import { CompanyModulesSelector } from '../../components/superadmin/CompanyModulesSelector';
import { db } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';

const ROLE_TABS: Array<{
  role: AppHierarchyRole;
  sectionKey: keyof ModulePermissionsState;
  labelPt: string;
  labelEn: string;
  subtitlePt: string;
  subtitleEn: string;
  icon: typeof ShieldCheck;
}> = [
  {
    role: 'SUPERADMIN',
    sectionKey: 'superadmin',
    labelPt: 'Superadministrador',
    labelEn: 'Superadministrator',
    subtitlePt: 'Módulos da administração global da plataforma LT7.',
    subtitleEn: 'Global platform administration modules.',
    icon: ShieldCheck,
  },
  {
    role: 'ADMINISTRADOR',
    sectionKey: 'administrador',
    labelPt: 'Administrador da Empresa',
    labelEn: 'Company Administrator',
    subtitlePt: 'Módulos de gestão empresarial e validação de equipas.',
    subtitleEn: 'Company management and workforce validation modules.',
    icon: UserCog,
  },
  {
    role: 'FUNCIONARIO',
    sectionKey: 'funcionario',
    labelPt: 'Funcionário (PWA Mobile)',
    labelEn: 'Employee (Mobile PWA)',
    subtitlePt: 'Módulos disponíveis na aplicação mobile dos colaboradores.',
    subtitleEn: 'Modules available in the employee mobile application.',
    icon: Smartphone,
  },
];

export function ModulesPage() {
  const {
    profile,
    modulePermissions,
    updateModulePermissions,
    availableCompanies,
    selectedCompanyId,
    reloadCompanies,
  } = useAuth();
  const { language, tx } = useLanguage();

  const [scope, setScope] = useState<'global' | 'company'>('global');
  const [targetCompanyId, setTargetCompanyId] = useState<string>(selectedCompanyId ?? '');
  const [companyDraft, setCompanyDraft] = useState<CompanyModulePermissions | null>(null);

  const [activeRole, setActiveRole] = useState<AppHierarchyRole>('ADMINISTRADOR');
  const [draft, setDraft] = useState<ModulePermissionsState>(() =>
    normalizeModulePermissions(modulePermissions)
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    setDraft(normalizeModulePermissions(modulePermissions));
  }, [modulePermissions]);

  useEffect(() => {
    if (availableCompanies.length === 0) return;
    setTargetCompanyId((prev) => {
      if (prev && availableCompanies.some((c) => c.id === prev)) return prev;
      if (selectedCompanyId && availableCompanies.some((c) => c.id === selectedCompanyId)) {
        return selectedCompanyId;
      }
      return availableCompanies[0].id;
    });
  }, [availableCompanies, selectedCompanyId]);

  const targetCompany = useMemo(
    () => availableCompanies.find((c) => c.id === targetCompanyId) ?? null,
    [availableCompanies, targetCompanyId]
  );

  useEffect(() => {
    setCompanyDraft(normalizeCompanyModulePermissions(targetCompany?.enabledModules));
  }, [targetCompany]);

  const hasGlobalChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(modulePermissions),
    [draft, modulePermissions]
  );

  const persistedCompanyModules = useMemo(
    () => normalizeCompanyModulePermissions(targetCompany?.enabledModules),
    [targetCompany]
  );

  const hasCompanyChanges = useMemo(
    () => JSON.stringify(companyDraft) !== JSON.stringify(persistedCompanyModules),
    [companyDraft, persistedCompanyModules]
  );

  const hasChanges = scope === 'global' ? hasGlobalChanges : hasCompanyChanges;

  const activeTab = useMemo(
    () => ROLE_TABS.find((t) => t.role === activeRole) ?? ROLE_TABS[1],
    [activeRole]
  );

  const roleModules = useMemo(() => getModulesForRole(activeRole), [activeRole]);

  const roleCounts = useMemo(() => {
    const counts: Record<AppHierarchyRole, { enabled: number; total: number }> = {
      SUPERADMIN: { enabled: 0, total: 0 },
      ADMINISTRADOR: { enabled: 0, total: 0 },
      FUNCIONARIO: { enabled: 0, total: 0 },
    };

    for (const tab of ROLE_TABS) {
      const mods = getModulesForRole(tab.role);
      const map = draft[tab.sectionKey] as Record<string, boolean>;
      counts[tab.role] = {
        total: mods.length,
        enabled: mods.filter((m) => (m.lockedEnabled ? true : map[m.key] !== false)).length,
      };
    }

    return counts;
  }, [draft]);

  const isChecked = (section: keyof ModulePermissionsState, key: AppModuleKey): boolean => {
    const map = draft[section] as Record<string, boolean>;
    return map[key] !== false;
  };

  const handleToggle = (
    section: keyof ModulePermissionsState,
    key: AppModuleKey,
    lockedEnabled?: boolean
  ) => {
    if (lockedEnabled) return;
    setFeedback(null);
    setDraft((prev) => {
      const currentMap = prev[section] as Record<string, boolean>;
      return {
        ...prev,
        [section]: {
          ...currentMap,
          [key]: !(currentMap[key] !== false),
        },
      };
    });
  };

  const handleEnableAllForActiveRole = (enabled: boolean) => {
    setFeedback(null);
    setDraft((prev) => {
      const currentMap = { ...(prev[activeTab.sectionKey] as Record<string, boolean>) };
      for (const mod of roleModules) {
        currentMap[mod.key] = mod.lockedEnabled ? true : enabled;
      }
      return {
        ...prev,
        [activeTab.sectionKey]: currentMap,
      };
    });
  };

  const handleResetDefaults = () => {
    setFeedback(null);
    if (scope === 'global') {
      setDraft(createDefaultModulePermissions());
    } else {
      setCompanyDraft(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      if (scope === 'global') {
        await updateModulePermissions(draft);
        setFeedback({
          type: 'success',
          text: tx(
            'Permissões globais guardadas e aplicadas em tempo real no frontend e backend.',
            'Global permissions saved and enforced in real time across frontend and backend.'
          ),
        });
      } else {
        if (!profile || !targetCompany) {
          throw new Error(tx('Selecione uma empresa válida.', 'Select a valid company.'));
        }
        await assertActiveDeviceSession(profile.uid);
        let payloadToSave: CompanyModulePermissions | null = null;
        if (companyDraft !== null) {
          const validation = validateStrictCompanyModulePermissionsPayload(companyDraft);
          if (!validation.valid) {
            throw new Error(validation.error);
          }
          payloadToSave = validation.normalized;
        }

        await updateDoc(doc(db, 'companies', targetCompany.id), {
          enabledModules: payloadToSave,
          updatedAt: serverTimestamp(),
        });

        await recordAuditEntry({
          companyId: targetCompany.id,
          actorUid: profile.uid,
          actorRole: profile.role,
          actorName: profile.fullName,
          actorUsername: profile.username,
          action: 'EMPRESA_MODULOS_ATUALIZADOS',
          targetCollection: 'companies',
          targetId: targetCompany.id,
          summary: payloadToSave
            ? `Módulos personalizados atualizados para a empresa ${targetCompany.name}.`
            : `Empresa ${targetCompany.name} reposta para herdar a matriz global de módulos.`,
          adminUids: (targetCompany.adminUids ?? []).slice(0, 25),
        });

        await reloadCompanies();
        setFeedback({
          type: 'success',
          text: tx(
            `Módulos de "${targetCompany.name}" guardados e aplicados em tempo real no frontend, API e Firestore.`,
            `Modules for "${targetCompany.name}" saved and enforced in real time across frontend, API, and Firestore.`
          ),
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : tx('Não foi possível guardar as permissões.', 'Could not save module permissions.'),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={tx('Gestão de módulos e permissões', 'Module & permission management')}
        subtitle={tx(
          'Ative ou desative módulos globalmente por nível hierárquico ou individualmente por cliente/empresa.',
          'Enable or disable modules globally by hierarchy level or individually per client company.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={saving || (scope === 'company' && !targetCompany)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                {scope === 'global'
                  ? tx('Repor predefinições', 'Reset defaults')
                  : tx('Usar padrão global', 'Use global default')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !hasChanges || (scope === 'company' && !targetCompany)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>
                {scope === 'global'
                  ? tx('Guardar permissões globais', 'Save global permissions')
                  : tx('Guardar módulos da empresa', 'Save company modules')}
              </span>
            </button>
          </div>
        }
      />

      {/* Seletor de âmbito: Global vs Por Empresa */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setScope('global');
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 font-semibold transition ${
              scope === 'global'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Globe2 className="h-3.5 w-3.5" />
            <span>{tx('Matriz Global da Plataforma', 'Global Platform Matrix')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setScope('company');
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 font-semibold transition ${
              scope === 'company'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>{tx('Por Empresa / Cliente', 'Per Client Company')}</span>
          </button>
        </div>

        {scope === 'company' && (
          <div className="flex min-w-[240px] flex-1 items-center justify-end gap-2 sm:flex-initial">
            <label htmlFor="company-module-select" className="text-xs font-semibold text-slate-600">
              {tx('Cliente:', 'Client:')}
            </label>
            <select
              id="company-module-select"
              value={targetCompanyId}
              onChange={(e) => {
                setFeedback(null);
                setTargetCompanyId(e.target.value);
              }}
              className="min-h-[38px] w-full max-w-xs rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
            >
              {availableCompanies.length === 0 ? (
                <option value="">{tx('Sem empresas registadas', 'No companies registered')}</option>
              ) : (
                availableCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.nif})
                  </option>
                ))
              )}
            </select>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {scope === 'company' ? (
        targetCompany ? (
          <CompanyModulesSelector
            value={companyDraft}
            onChange={(next) => {
              setFeedback(null);
              setCompanyDraft(next);
            }}
            globalPermissions={modulePermissions}
            disabled={saving}
            companyName={targetCompany.name}
          />
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {tx(
              'Registe uma empresa primeiro para personalizar os respetivos módulos.',
              'Register a company first to customize its modules.'
            )}
          </div>
        )
      ) : (
        <>
          {/* Seleção do nível hierárquico */}
          <div className="grid gap-3 sm:grid-cols-3">
            {ROLE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = tab.role === activeRole;
              const count = roleCounts[tab.role];
              return (
                <button
                  key={tab.role}
                  type="button"
                  onClick={() => setActiveRole(tab.role)}
                  className={`flex min-h-[76px] flex-col justify-between rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-500'}`}
                      />
                      <span>{language === 'en' ? tab.labelEn : tab.labelPt}</span>
                    </span>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-xs font-bold tabular-nums ${
                        active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {count.enabled}/{count.total}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    {language === 'en' ? tab.subtitleEn : tab.subtitlePt}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Lista de módulos do nível selecionado */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <SlidersHorizontal className="h-4 w-4 shrink-0 text-indigo-600" />
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-slate-900">
                    {language === 'en' ? activeTab.labelEn : activeTab.labelPt}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {tx(
                      'Cada módulo possui permissão independente persistida na base de dados.',
                      'Each module has an independent permission persisted in the database.'
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEnableAllForActiveRole(true)}
                  className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {tx('Ativar todos', 'Enable all')}
                </button>
                <button
                  type="button"
                  onClick={() => handleEnableAllForActiveRole(false)}
                  className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {tx('Desativar todos', 'Disable all')}
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {roleModules.map((mod) => {
                const checked = mod.lockedEnabled ? true : isChecked(activeTab.sectionKey, mod.key);
                const label = language === 'en' ? mod.labelEn : mod.labelPt;
                const description = language === 'en' ? mod.descriptionEn : mod.descriptionPt;

                return (
                  <div
                    key={mod.key}
                    className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{label}</span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                          {mod.route}
                        </span>
                        {mod.lockedEnabled && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            <Lock className="h-3 w-3" />
                            <span>{tx('Obrigatório', 'Required')}</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={label}
                      disabled={mod.lockedEnabled || saving}
                      onClick={() => handleToggle(activeTab.sectionKey, mod.key, mod.lockedEnabled)}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                        checked
                          ? 'border-indigo-600 bg-indigo-600'
                          : 'border-slate-300 bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                          checked ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
