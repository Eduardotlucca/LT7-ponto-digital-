import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Fingerprint,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { collection, doc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { SidebarAvatar } from '../../components/common/SidebarAvatar';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { CompanyRecord, CompanyStatus, OperationType, PlanRecord } from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';
import {
  isValidCompanyLogoInput,
  resizeImageFileToLogoDataUrl,
  sanitizeCompanyLogoUrl,
} from '../../utils/imageUpload';

export function CompaniesPage() {
  const { profile, selectCompany, startCompanyAdminAccess, reloadCompanies } = useAuth();
  const { language, tx } = useLanguage();
  const navigate = useNavigate();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const createLogoInputRef = useRef<HTMLInputElement | null>(null);

  const [editingCompany, setEditingCompany] = useState<CompanyRecord | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const editLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    postalCode: '',
    city: '',
    planId: 'profissional',
    status: 'ATIVA' as CompanyStatus,
    normalHourlyRateEur: '8.50',
    overtimeHourlyRateEur: '12.75',
    logoUrl: '',
  });

  const [form, setForm] = useState({
    name: '',
    nif: '',
    email: '',
    phone: '',
    address: '',
    postalCode: '',
    city: '',
    planId: 'profissional',
    normalHourlyRateEur: '8.50',
    overtimeHourlyRateEur: '12.75',
    logoUrl: '',
    adminName: '',
    adminEmail: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [companiesSnap, plansSnap] = await Promise.all([
        getDocs(collection(db, 'companies')),
        getDocs(collection(db, 'plans')),
      ]);
      const loadedCompanies = companiesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as CompanyRecord)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
      setCompanies(loadedCompanies);

      const loadedPlans = plansSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as PlanRecord);
      setPlans(loadedPlans);
      if (loadedPlans.length > 0) {
        setForm((prev) => ({
          ...prev,
          planId: loadedPlans.some((p) => p.id === prev.planId) ? prev.planId : loadedPlans[0].id,
        }));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'companies');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUploadLogoFile = async (
    file: File | undefined,
    mode: 'create' | 'edit'
  ): Promise<void> => {
    if (!file) return;
    if (mode === 'create') {
      setFormError(null);
    } else {
      setEditError(null);
    }
    try {
      const dataUrl = await resizeImageFileToLogoDataUrl(file);
      if (mode === 'create') {
        setForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      } else {
        setEditForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : tx('Erro ao processar logótipo.', 'Error processing logo.');
      if (mode === 'create') {
        setFormError(message);
      } else {
        setEditError(message);
      }
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setFormError(null);

    if (!/^\d{9}$/.test(form.nif.trim())) {
      setFormError(
        tx(
          'O NIF português deve conter exatamente 9 dígitos.',
          'Portuguese tax ID (NIF) must contain exactly 9 digits.'
        )
      );
      return;
    }
    if (!/^\d{4}-\d{3}$/.test(form.postalCode.trim())) {
      setFormError(
        tx(
          'O código postal deve seguir o formato XXXX-XXX.',
          'Postal code must follow the XXXX-XXX format.'
        )
      );
      return;
    }
    if (!isValidCompanyLogoInput(form.logoUrl)) {
      setFormError(
        tx(
          'O logótipo deve ser uma imagem carregada ou um link HTTPS válido.',
          'Logo must be an uploaded image or a valid HTTPS link.'
        )
      );
      return;
    }

    const parsedNormalRate = Number(form.normalHourlyRateEur.replace(',', '.'));
    const parsedOvertimeRate = Number(form.overtimeHourlyRateEur.replace(',', '.'));
    if (!Number.isFinite(parsedNormalRate) || parsedNormalRate < 0 || parsedNormalRate > 5000) {
      setFormError(
        tx(
          'O valor da hora normal deve estar entre 0 e 5000 EUR.',
          'Normal hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }
    if (
      !Number.isFinite(parsedOvertimeRate) ||
      parsedOvertimeRate < 0 ||
      parsedOvertimeRate > 5000
    ) {
      setFormError(
        tx(
          'O valor da hora extra deve estar entre 0 e 5000 EUR.',
          'Overtime hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }

    const sanitizedLogo = sanitizeCompanyLogoUrl(form.logoUrl) ?? '';

    setSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      const companyRef = doc(collection(db, 'companies'));
      const adminEmailLower = form.adminEmail.trim().toLowerCase();

      await setDoc(companyRef, {
        name: form.name.trim(),
        nif: form.nif.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        postalCode: form.postalCode.trim(),
        city: form.city.trim(),
        logoUrl: sanitizedLogo,
        timezone: 'Europe/Lisbon',
        currency: 'EUR',
        planId: form.planId,
        status: 'ATIVA',
        requireGpsOnClock: true,
        maxGpsAccuracyMeters: 30,
        pushRemindersEnabled: true,
        reminderGraceMinutes: 15,
        toleranceMinutes: 10,
        normalHourlyRateEur: Math.round(parsedNormalRate * 100) / 100,
        overtimeHourlyRateEur: Math.round(parsedOvertimeRate * 100) / 100,
        workplaceIds: [],
        adminUids: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Cria convite verificado para o administrador inicial da empresa
      await setDoc(doc(db, 'invitations', adminEmailLower), {
        email: adminEmailLower,
        fullName: form.adminName.trim(),
        role: 'ADMINISTRADOR',
        companyId: companyRef.id,
        jobTitle: 'Administrador da Empresa',
        status: 'PENDENTE',
        adminUids: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: companyRef.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'EMPRESA_CRIADA',
        targetCollection: 'companies',
        targetId: companyRef.id,
        summary: `Empresa ${form.name.trim()} (NIF ${form.nif.trim()}) registada com convite para ${adminEmailLower}.`,
      });

      selectCompany(companyRef.id);
      await reloadCompanies();

      setModalOpen(false);
      setForm({
        name: '',
        nif: '',
        email: '',
        phone: '',
        address: '',
        postalCode: '',
        city: '',
        planId: plans[0]?.id ?? 'profissional',
        normalHourlyRateEur: '8.50',
        overtimeHourlyRateEur: '12.75',
        logoUrl: '',
        adminName: '',
        adminEmail: '',
      });
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tx('Erro ao registar empresa.', 'Error registering company.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (targetCompany: CompanyRecord) => {
    setEditError(null);
    setEditingCompany(targetCompany);
    setEditForm({
      name: targetCompany.name,
      email: targetCompany.email,
      phone: targetCompany.phone,
      address: targetCompany.address,
      postalCode: targetCompany.postalCode,
      city: targetCompany.city,
      planId: targetCompany.planId,
      status: targetCompany.status,
      normalHourlyRateEur: (typeof targetCompany.normalHourlyRateEur === 'number'
        ? targetCompany.normalHourlyRateEur
        : 8.5
      ).toFixed(2),
      overtimeHourlyRateEur: (typeof targetCompany.overtimeHourlyRateEur === 'number'
        ? targetCompany.overtimeHourlyRateEur
        : 12.75
      ).toFixed(2),
      logoUrl: targetCompany.logoUrl ?? '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !editingCompany) return;
    setEditError(null);

    if (!/^\d{4}-\d{3}$/.test(editForm.postalCode.trim())) {
      setEditError(
        tx(
          'O código postal deve seguir o formato XXXX-XXX.',
          'Postal code must follow the XXXX-XXX format.'
        )
      );
      return;
    }
    if (!isValidCompanyLogoInput(editForm.logoUrl)) {
      setEditError(
        tx(
          'O logótipo deve ser uma imagem carregada ou um link HTTPS válido.',
          'Logo must be an uploaded image or a valid HTTPS link.'
        )
      );
      return;
    }

    const parsedNormalRate = Number(editForm.normalHourlyRateEur.replace(',', '.'));
    const parsedOvertimeRate = Number(editForm.overtimeHourlyRateEur.replace(',', '.'));
    if (!Number.isFinite(parsedNormalRate) || parsedNormalRate < 0 || parsedNormalRate > 5000) {
      setEditError(
        tx(
          'O valor da hora normal deve estar entre 0 e 5000 EUR.',
          'Normal hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }
    if (
      !Number.isFinite(parsedOvertimeRate) ||
      parsedOvertimeRate < 0 ||
      parsedOvertimeRate > 5000
    ) {
      setEditError(
        tx(
          'O valor da hora extra deve estar entre 0 e 5000 EUR.',
          'Overtime hourly rate must be between 0 and 5000 EUR.'
        )
      );
      return;
    }

    const sanitizedLogo = sanitizeCompanyLogoUrl(editForm.logoUrl) ?? '';

    setEditSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      await updateDoc(doc(db, 'companies', editingCompany.id), {
        name: editForm.name.trim(),
        email: editForm.email.trim().toLowerCase(),
        phone: editForm.phone.trim(),
        address: editForm.address.trim(),
        postalCode: editForm.postalCode.trim(),
        city: editForm.city.trim(),
        planId: editForm.planId,
        status: editForm.status,
        normalHourlyRateEur: Math.round(parsedNormalRate * 100) / 100,
        overtimeHourlyRateEur: Math.round(parsedOvertimeRate * 100) / 100,
        logoUrl: sanitizedLogo,
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: editingCompany.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'EMPRESA_CONFIGURADA_SUPERADMIN',
        targetCollection: 'companies',
        targetId: editingCompany.id,
        summary: `Superadmin atualizou a configuração e logótipo da empresa ${editForm.name.trim()}.`,
      });

      await reloadCompanies();
      await loadData();
      setEditingCompany(null);
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : tx('Erro ao atualizar empresa.', 'Error updating company.')
      );
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleToggleStatus = async (targetCompany: CompanyRecord) => {
    if (!profile) return;
    const nextStatus: CompanyStatus = targetCompany.status === 'ATIVA' ? 'SUSPENSA' : 'ATIVA';
    try {
      await assertActiveDeviceSession(profile.uid);
      await updateDoc(doc(db, 'companies', targetCompany.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordAuditEntry({
        companyId: targetCompany.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'EMPRESA_ESTADO_ALTERADO',
        targetCollection: 'companies',
        targetId: targetCompany.id,
        summary: `Estado da empresa ${targetCompany.name} alterado para ${nextStatus}.`,
      });
      await reloadCompanies();
      await loadData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `companies/${targetCompany.id}`);
    }
  };

  const handleOpenCompanyPanel = async (targetCompany: CompanyRecord) => {
    await startCompanyAdminAccess(targetCompany).catch(() => {
      selectCompany(targetCompany.id);
    });
    navigate('/admin');
  };

  const handleOpenEnvironmentPicker = (companyId: string) => {
    selectCompany(companyId);
    navigate(`/superadmin?empresa=${encodeURIComponent(companyId)}#acessar-ambiente`);
  };

  const filtered = companies.filter(
    (c) =>
      c.name.toLowerCase().includes(search.trim().toLowerCase()) || c.nif.includes(search.trim())
  );

  const planMap = new Map(plans.map((p) => [p.id, p]));

  const formatCompanyStatus = (status: CompanyStatus) => {
    if (status === 'ATIVA') return tx('Ativa', 'Active');
    if (status === 'TRIAL') return tx('Experimental', 'Trial');
    if (status === 'SUSPENSA') return tx('Suspensa', 'Suspended');
    return status;
  };

  return (
    <div>
      <PageHeader
        title={tx('Empresas', 'Companies')}
        subtitle={tx(
          'Cadastro de clientes SaaS com logótipo, ambiente isolado por companyId, acesso ao painel e teste de ponto.',
          'SaaS client directory with logo, isolated companyId environment, panel access, and clock-in testing.'
        )}
        actions={
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Nova empresa', 'New company')}</span>
          </button>
        }
      />

      <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 sm:max-w-sm">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tx('Pesquisar por nome ou NIF...', 'Search by name or NIF...')}
          className="w-full text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar empresas...', 'Loading companies...')}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Building2 className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem empresas registadas', 'No companies registered')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'Registe uma empresa para gerir obras, funcionários e testar a marcação de ponto.',
                'Register a company to manage sites, employees, and test time tracking.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Empresa', 'Company')}</th>
                  <th className="px-5 py-3">{tx('NIF', 'Tax ID')}</th>
                  <th className="px-5 py-3">{tx('Localidade', 'City')}</th>
                  <th className="px-5 py-3">{tx('Plano', 'Plan')}</th>
                  <th className="px-5 py-3">{tx('Estado', 'Status')}</th>
                  <th className="px-5 py-3 text-right">{tx('Ações', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => {
                  const plan = planMap.get(c.planId);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <SidebarAvatar
                            src={c.logoUrl}
                            alt={c.name}
                            fallbackLabel={c.name}
                            kind="company"
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{c.name}</p>
                            <p className="truncate text-xs text-slate-500">{c.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                        {c.nif}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {c.postalCode} · {c.city}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700">
                        {plan
                          ? `${plan.name} · ${formatCurrencyEUR(plan.monthlyPriceEur, language)}/${tx('mês', 'mo')}`
                          : c.planId}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        <span
                          className={c.status === 'ATIVA' ? 'text-emerald-700' : 'text-amber-700'}
                        >
                          {formatCompanyStatus(c.status)}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            <Settings2 className="h-3.5 w-3.5 text-indigo-600" />
                            <span>{tx('Configurar', 'Configure')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenCompanyPanel(c)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                          >
                            <LayoutDashboard className="h-3.5 w-3.5" />
                            <span>{tx('Abrir painel', 'Open panel')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEnvironmentPicker(c.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                          >
                            <Fingerprint className="h-3.5 w-3.5" />
                            <span>{tx('Acessar ambiente', 'Access environment')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(c)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            {c.status === 'ATIVA'
                              ? tx('Suspender', 'Suspend')
                              : tx('Ativar', 'Activate')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {tx('Registar nova empresa', 'Register new company')}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {formError}
              </div>
            )}

            <form onSubmit={handleCreate} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:col-span-2">
                <p className="mb-2.5 text-xs font-semibold text-slate-700">
                  {tx(
                    'Logótipo da empresa (exibido na barra lateral web)',
                    'Company logo (shown in the web sidebar)'
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-3.5">
                  <SidebarAvatar
                    src={form.logoUrl}
                    alt={form.name || tx('Logótipo da empresa', 'Company logo')}
                    fallbackLabel={form.name || 'EM'}
                    kind="company"
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={createLogoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadLogoFile(e.target.files?.[0], 'create');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => createLogoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>{tx('Carregar imagem', 'Upload image')}</span>
                      </button>
                      {form.logoUrl && (
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, logoUrl: '' })}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tx('Remover', 'Remove')}</span>
                        </button>
                      )}
                    </div>
                    <input
                      type="url"
                      value={form.logoUrl.startsWith('data:') ? '' : form.logoUrl}
                      onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                      placeholder={
                        form.logoUrl.startsWith('data:')
                          ? tx('Imagem carregada localmente', 'Image uploaded locally')
                          : tx(
                              'Ou cole o URL HTTPS da logo (https://...)',
                              'Or paste the logo HTTPS URL (https://...)'
                            )
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Denominação social', 'Company legal name')}
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={tx(
                    'Ex: Lusitana Engenharia, Lda.',
                    'E.g. Lusitana Engineering Ltd.'
                  )}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('NIF (9 dígitos)', 'Tax ID / NIF (9 digits)')}
                </label>
                <input
                  required
                  maxLength={9}
                  value={form.nif}
                  onChange={(e) => setForm({ ...form, nif: e.target.value })}
                  placeholder="500123456"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Telemóvel / Telefone', 'Mobile / Phone')}
                </label>
                <input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="210000000"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('E-mail corporativo', 'Corporate email')}
                </label>
                <input
                  required
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="geral@empresa.pt"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Morada', 'Address')}
                </label>
                <input
                  required
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Av. da Liberdade, 100"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Código postal', 'Postal code')}
                </label>
                <input
                  required
                  value={form.postalCode}
                  onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  placeholder="1250-144"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Localidade', 'City')}
                </label>
                <input
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder={tx('Lisboa', 'Lisbon')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Plano de subscrição', 'Subscription plan')}
                </label>
                <select
                  value={form.planId}
                  onChange={(e) => setForm({ ...form, planId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatCurrencyEUR(p.monthlyPriceEur, language)}/{tx('mês', 'mo')}{' '}
                      (
                      {tx('até {{max}} funcionários', 'up to {{max}} employees', {
                        max: p.maxEmployees,
                      })}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora normal (€/h)', 'Normal hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={form.normalHourlyRateEur}
                  onChange={(e) => setForm({ ...form, normalHourlyRateEur: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora extra (€/h)', 'Overtime hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={form.overtimeHourlyRateEur}
                  onChange={(e) => setForm({ ...form, overtimeHourlyRateEur: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="mt-2 border-t border-slate-100 pt-3 sm:col-span-2">
                <p className="text-xs font-bold text-slate-700">
                  {tx(
                    'Convite ao Administrador Inicial da Empresa',
                    'Initial Company Administrator Invitation'
                  )}
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Nome completo', 'Full name')}
                </label>
                <input
                  required
                  value={form.adminName}
                  onChange={(e) => setForm({ ...form, adminName: e.target.value })}
                  placeholder="Maria Silva"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('E-mail de acesso', 'Access email')}
                </label>
                <input
                  required
                  type="email"
                  value={form.adminEmail}
                  onChange={(e) => setForm({ ...form, adminEmail: e.target.value })}
                  placeholder="admin@empresa.pt"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="mt-3 flex justify-end gap-2.5 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {submitting
                      ? tx('A criar...', 'Creating...')
                      : tx('Criar empresa e convidar', 'Create company & invite')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingCompany && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {tx('Configurar empresa', 'Configure company')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'NIF {{nif}} · Defina a logo exibida na barra lateral da empresa',
                    'Tax ID {{nif}} · Set the logo shown in the company sidebar',
                    { nif: editingCompany.nif }
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCompany(null)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 sm:col-span-2">
                <p className="mb-2.5 text-xs font-bold text-slate-800">
                  {tx('Logo da empresa (barra lateral web)', 'Company logo (web sidebar)')}
                </p>
                <div className="flex flex-wrap items-center gap-3.5">
                  <SidebarAvatar
                    src={editForm.logoUrl}
                    alt={editForm.name || editingCompany.name}
                    fallbackLabel={editForm.name || editingCompany.name}
                    kind="company"
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={editLogoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadLogoFile(e.target.files?.[0], 'edit');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => editLogoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>{tx('Carregar logo', 'Upload logo')}</span>
                      </button>
                      {editForm.logoUrl && (
                        <button
                          type="button"
                          onClick={() => setEditForm({ ...editForm, logoUrl: '' })}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tx('Remover logo', 'Remove logo')}</span>
                        </button>
                      )}
                    </div>
                    <input
                      type="url"
                      value={editForm.logoUrl.startsWith('data:') ? '' : editForm.logoUrl}
                      onChange={(e) => setEditForm({ ...editForm, logoUrl: e.target.value })}
                      placeholder={
                        editForm.logoUrl.startsWith('data:')
                          ? tx(
                              'Imagem carregada (guardada em base64 segura)',
                              'Image uploaded (saved as secure base64)'
                            )
                          : tx(
                              'Ou cole o URL HTTPS da logo (https://...)',
                              'Or paste the logo HTTPS URL (https://...)'
                            )
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Denominação social', 'Company legal name')}
                </label>
                <input
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('E-mail corporativo', 'Corporate email')}
                </label>
                <input
                  required
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Telemóvel / Telefone', 'Mobile / Phone')}
                </label>
                <input
                  required
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Morada', 'Address')}
                </label>
                <input
                  required
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Código postal', 'Postal code')}
                </label>
                <input
                  required
                  value={editForm.postalCode}
                  onChange={(e) => setEditForm({ ...editForm, postalCode: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Localidade', 'City')}
                </label>
                <input
                  required
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Plano de subscrição', 'Subscription plan')}
                </label>
                <select
                  value={editForm.planId}
                  onChange={(e) => setEditForm({ ...editForm, planId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatCurrencyEUR(p.monthlyPriceEur, language)}/{tx('mês', 'mo')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Estado', 'Status')}
                </label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm({ ...editForm, status: e.target.value as CompanyStatus })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  <option value="ATIVA">{tx('Ativa', 'Active')}</option>
                  <option value="TRIAL">{tx('Experimental', 'Trial')}</option>
                  <option value="SUSPENSA">{tx('Suspensa', 'Suspended')}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora normal (€/h)', 'Normal hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={editForm.normalHourlyRateEur}
                  onChange={(e) =>
                    setEditForm({ ...editForm, normalHourlyRateEur: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Valor hora extra (€/h)', 'Overtime hourly rate (€/h)')}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={editForm.overtimeHourlyRateEur}
                  onChange={(e) =>
                    setEditForm({ ...editForm, overtimeHourlyRateEur: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="mt-3 flex justify-end gap-2.5 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setEditingCompany(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {editSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {editSubmitting
                      ? tx('A guardar...', 'Saving...')
                      : tx('Guardar configuração', 'Save configuration')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
