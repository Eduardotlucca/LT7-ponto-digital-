import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Fingerprint, LayoutDashboard, Loader2, Plus, Search, X } from 'lucide-react';
import { collection, doc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import { CompanyRecord, CompanyStatus, OperationType, PlanRecord } from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';

export function CompaniesPage() {
  const { profile, selectCompany, startCompanyAdminAccess, reloadCompanies } = useAuth();
  const navigate = useNavigate();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setFormError(null);

    if (!/^\d{9}$/.test(form.nif.trim())) {
      setFormError('O NIF português deve conter exatamente 9 dígitos.');
      return;
    }
    if (!/^\d{4}-\d{3}$/.test(form.postalCode.trim())) {
      setFormError('O código postal deve seguir o formato XXXX-XXX.');
      return;
    }

    const parsedNormalRate = Number(form.normalHourlyRateEur.replace(',', '.'));
    const parsedOvertimeRate = Number(form.overtimeHourlyRateEur.replace(',', '.'));
    if (!Number.isFinite(parsedNormalRate) || parsedNormalRate < 0 || parsedNormalRate > 5000) {
      setFormError('O valor da hora normal deve estar entre 0 e 5000 EUR.');
      return;
    }
    if (
      !Number.isFinite(parsedOvertimeRate) ||
      parsedOvertimeRate < 0 ||
      parsedOvertimeRate > 5000
    ) {
      setFormError('O valor da hora extra deve estar entre 0 e 5000 EUR.');
      return;
    }

    setSubmitting(true);
    try {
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
        adminName: '',
        adminEmail: '',
      });
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao registar empresa.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (targetCompany: CompanyRecord) => {
    if (!profile) return;
    const nextStatus: CompanyStatus = targetCompany.status === 'ATIVA' ? 'SUSPENSA' : 'ATIVA';
    try {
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

  return (
    <div>
      <PageHeader
        title="Empresas"
        subtitle="Cadastro de clientes SaaS com ambiente isolado por companyId, acesso ao painel e teste de ponto."
        actions={
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>Nova empresa</span>
          </button>
        }
      />

      <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 sm:max-w-sm">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Pesquisar por nome ou NIF..."
          className="w-full text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar empresas...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Building2 className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">Sem empresas registadas</p>
            <p className="mt-1 text-xs text-slate-500">
              Registe uma empresa para gerir obras, funcionários e testar a marcação de ponto.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Empresa</th>
                  <th className="px-5 py-3">NIF</th>
                  <th className="px-5 py-3">Localidade</th>
                  <th className="px-5 py-3">Plano</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => {
                  const plan = planMap.get(c.planId);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-500">{c.email}</p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                        {c.nif}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {c.postalCode} · {c.city}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700">
                        {plan
                          ? `${plan.name} · ${formatCurrencyEUR(plan.monthlyPriceEur)}/mês`
                          : c.planId}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        <span
                          className={c.status === 'ATIVA' ? 'text-emerald-700' : 'text-amber-700'}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleOpenCompanyPanel(c)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                          >
                            <LayoutDashboard className="h-3.5 w-3.5" />
                            <span>Abrir painel</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEnvironmentPicker(c.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                          >
                            <Fingerprint className="h-3.5 w-3.5" />
                            <span>Acessar ambiente</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(c)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            {c.status === 'ATIVA' ? 'Suspender' : 'Ativar'}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-lg font-bold text-slate-900">Registar nova empresa</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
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
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">Denominação social</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Lusitana Engenharia, Lda."
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">NIF (9 dígitos)</label>
                <input
                  required
                  maxLength={9}
                  value={form.nif}
                  onChange={(e) => setForm({ ...form, nif: e.target.value })}
                  placeholder="500123456"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Telemóvel / Telefone</label>
                <input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="210000000"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">E-mail corporativo</label>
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
                <label className="text-xs font-semibold text-slate-700">Morada</label>
                <input
                  required
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Av. da Liberdade, 100"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Código postal</label>
                <input
                  required
                  value={form.postalCode}
                  onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  placeholder="1250-144"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Localidade</label>
                <input
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="Lisboa"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">Plano de subscrição</label>
                <select
                  value={form.planId}
                  onChange={(e) => setForm({ ...form, planId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatCurrencyEUR(p.monthlyPriceEur)}/mês (até {p.maxEmployees}{' '}
                      funcionários)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Valor hora normal (€/h)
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
                  Valor hora extra (€/h)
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
                  Convite ao Administrador Inicial da Empresa
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Nome completo</label>
                <input
                  required
                  value={form.adminName}
                  onChange={(e) => setForm({ ...form, adminName: e.target.value })}
                  placeholder="Maria Silva"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">E-mail de acesso</label>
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
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{submitting ? 'A criar...' : 'Criar empresa e convidar'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
