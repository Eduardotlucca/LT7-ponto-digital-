import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Plus, X } from 'lucide-react';
import { collection, doc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import { OperationType, PlanRecord } from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';

export function PlansPage() {
  const { profile } = useAuth();
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    id: '',
    name: '',
    monthlyPriceEur: '49',
    maxEmployees: '30',
    featuresText: 'PWA mobile e painel web\nRegistos imutáveis\nRelatórios PDF',
  });

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, 'plans'));
      setPlans(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PlanRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'plans');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSubmitting(true);
    try {
      const cleanId = form.id
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_\-]/g, '-');
      const features = form.featuresText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 10);

      await setDoc(doc(db, 'plans', cleanId), {
        name: form.name.trim(),
        monthlyPriceEur: Number(form.monthlyPriceEur),
        maxEmployees: Number(form.maxEmployees),
        features,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: null,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'PLANO_CRIADO',
        targetCollection: 'plans',
        targetId: cleanId,
        summary: `Plano ${form.name.trim()} (${formatCurrencyEUR(Number(form.monthlyPriceEur))}/mês) criado.`,
      });

      setModalOpen(false);
      setForm({
        id: '',
        name: '',
        monthlyPriceEur: '49',
        maxEmployees: '30',
        featuresText: '',
      });
      await loadPlans();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'plans');
    } finally {
      setSubmitting(false);
    }
  };

  const togglePlanActive = async (plan: PlanRecord) => {
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'plans', plan.id), {
        active: !plan.active,
        updatedAt: serverTimestamp(),
      });
      await loadPlans();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `plans/${plan.id}`);
    }
  };

  return (
    <div>
      <PageHeader
        title="Planos"
        subtitle="Gestão de subscrições SaaS e limites operacionais em EUR (€)."
        actions={
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>Novo plano</span>
          </button>
        }
      />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>A carregar planos...</span>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6"
            >
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">{plan.name}</h2>
                  <span
                    className={`text-xs font-semibold ${
                      plan.active ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    {plan.active ? 'Ativo' : 'Inativo'}
                  </span>
                </div>
                <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                  {formatCurrencyEUR(plan.monthlyPriceEur)}
                  <span className="text-xs font-normal text-slate-500"> / mês</span>
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Limite: até {plan.maxEmployees} funcionários
                </p>
                <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2 text-xs text-slate-600">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => void togglePlanActive(plan)}
                className="mt-6 w-full rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                {plan.active ? 'Desativar plano' : 'Ativar plano'}
              </button>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-lg font-bold text-slate-900">Criar plano SaaS</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700">Identificador</label>
                <input
                  required
                  value={form.id}
                  onChange={(e) => setForm({ ...form, id: e.target.value })}
                  placeholder="ex: escala-plus"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Nome comercial</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Escala Plus"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Preço mensal (€)</label>
                  <input
                    required
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.monthlyPriceEur}
                    onChange={(e) => setForm({ ...form, monthlyPriceEur: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Máx. funcionários</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={form.maxEmployees}
                    onChange={(e) => setForm({ ...form, maxEmployees: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Funcionalidades (uma por linha)
                </label>
                <textarea
                  rows={3}
                  value={form.featuresText}
                  onChange={(e) => setForm({ ...form, featuresText: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  {submitting ? 'A guardar...' : 'Guardar plano'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
