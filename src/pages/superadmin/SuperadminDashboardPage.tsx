import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, CreditCard, Loader2, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { SuperadminEnvironmentAccessCard } from '../../components/superadmin/SuperadminEnvironmentAccessCard';
import { db, handleFirestoreError } from '../../config/firebase';
import { useLanguage } from '../../contexts/LanguageContext';
import { CompanyRecord, OperationType, PlanRecord, UserProfileRecord } from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';

export function SuperadminDashboardPage() {
  const { t, tx } = useLanguage();
  const [searchParams] = useSearchParams();
  const initialCompanyId = searchParams.get('empresa');
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [companiesSnap, usersSnap, plansSnap] = await Promise.all([
        getDocs(collection(db, 'companies')),
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'plans')),
      ]);

      setCompanies(companiesSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as CompanyRecord));
      setUsers(usersSnap.docs.map((d) => d.data() as UserProfileRecord));
      setPlans(plansSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as PlanRecord));
    } catch (err) {
      setError(
        tx(
          'Não foi possível carregar os indicadores globais.',
          'Could not load global platform metrics.'
        )
      );
      handleFirestoreError(err, OperationType.LIST, 'companies/users/plans');
    } finally {
      setLoading(false);
    }
  }, [tx]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeCompanies = companies.filter((c) => c.status === 'ATIVA');
  const planPriceMap = new Map(plans.map((p) => [p.id, p.monthlyPriceEur]));
  const mrrEur = activeCompanies.reduce((sum, c) => sum + (planPriceMap.get(c.planId) ?? 0), 0);

  return (
    <div>
      <PageHeader
        title={t('superadmin.dashboard.title')}
        subtitle={t('superadmin.dashboard.subtitle')}
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('app.refresh')}</span>
            </button>
            <Link
              to="/superadmin/relatorios"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              {t('nav.superadmin.reports')}
            </Link>
            <Link
              to="/superadmin/empresas"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              {tx('Gerir empresas', 'Manage companies')}
            </Link>
          </>
        }
      />

      {error && (
        <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>{tx('A carregar indicadores globais...', 'Loading global metrics...')}</span>
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">
                  {tx('Empresas registadas', 'Registered companies')}
                </span>
                <Building2 className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {companies.length}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {tx(
                  `${activeCompanies.length} ativas em produção`,
                  `${activeCompanies.length} active in production`
                )}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">{tx('Utilizadores', 'Users')}</span>
                <Users className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">{users.length}</p>
              <p className="mt-1 text-xs text-slate-500">
                {tx('Contas autenticadas', 'Authenticated accounts')}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">{tx('Planos ativos', 'Active plans')}</span>
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {plans.filter((p) => p.active).length}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {tx('Catálogo SaaS EUR', 'SaaS catalog EUR')}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">
                  {tx('Receita mensal est.', 'Est. monthly revenue')}
                </span>
                <CreditCard className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {formatCurrencyEUR(mrrEur)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {tx('Faturação recorrente ativa', 'Active recurring billing')}
              </p>
            </div>
          </div>

          <SuperadminEnvironmentAccessCard
            companies={companies}
            initialCompanyId={initialCompanyId}
          />

          <section className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Empresas na plataforma', 'Companies on the platform')}
              </h2>
              <Link
                to="/superadmin/empresas"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                {tx('Ver todas', 'View all')}
              </Link>
            </div>
            {companies.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-700">
                  {tx('Ainda não existem empresas registadas.', 'No companies registered yet.')}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {tx(
                    'Crie a primeira empresa para iniciar o isolamento multiempresa.',
                    'Create the first company to initialize multi-tenant isolation.'
                  )}
                </p>
                <Link
                  to="/superadmin/empresas"
                  className="mt-4 inline-flex rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  {tx('Registar primeira empresa', 'Register first company')}
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-6 py-3">{tx('Empresa', 'Company')}</th>
                      <th className="px-6 py-3">{tx('NIF', 'Tax ID')}</th>
                      <th className="px-6 py-3">{tx('Localidade', 'City')}</th>
                      <th className="px-6 py-3">{tx('Estado', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {companies.slice(0, 6).map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/60">
                        <td className="px-6 py-3.5 font-semibold text-slate-900">{c.name}</td>
                        <td className="px-6 py-3.5 font-mono text-xs text-slate-600 tabular-nums">
                          {c.nif}
                        </td>
                        <td className="px-6 py-3.5 text-slate-600">{c.city}</td>
                        <td className="px-6 py-3.5 text-xs font-semibold text-emerald-700">
                          {c.status === 'ATIVA' ? t('app.activeFem') : t('app.suspendedFem')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
