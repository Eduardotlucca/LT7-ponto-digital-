import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, CreditCard, Loader2, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { AuditLog } from '../../components/admin/AuditLog';
import { PageHeader } from '../../components/common/PageHeader';
import { SuperadminEnvironmentAccessCard } from '../../components/superadmin/SuperadminEnvironmentAccessCard';
import { db, handleFirestoreError } from '../../config/firebase';
import {
  AuditLogRecord,
  CompanyRecord,
  OperationType,
  PlanRecord,
  UserProfileRecord,
} from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';

export function SuperadminDashboardPage() {
  const [searchParams] = useSearchParams();
  const initialCompanyId = searchParams.get('empresa');
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditCompanyFilter, setAuditCompanyFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAuditError(null);
    try {
      const [companiesSnap, usersSnap, plansSnap] = await Promise.all([
        getDocs(collection(db, 'companies')),
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'plans')),
      ]);

      setCompanies(companiesSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as CompanyRecord));
      setUsers(usersSnap.docs.map((d) => d.data() as UserProfileRecord));
      setPlans(plansSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as PlanRecord));

      try {
        const auditSnap = await getDocs(collection(db, 'auditLogs'));
        setAuditLogs(auditSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogRecord));
      } catch (auditErr) {
        console.error('Firestore Error (auditLogs list):', auditErr);
        setAuditError(
          'Não foi possível carregar os registos de auditoria. Verifique as permissões ou tente novamente.'
        );
      }
    } catch (err) {
      setError('Não foi possível carregar os indicadores globais.');
      handleFirestoreError(err, OperationType.LIST, 'companies/users/plans');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const companyNamesById = useMemo(
    () => Object.fromEntries(companies.map((c) => [c.id, c.name])),
    [companies]
  );

  const filteredAuditLogs = useMemo(() => {
    if (auditCompanyFilter === 'ALL') return auditLogs;
    return auditLogs.filter((log) => log.companyId === auditCompanyFilter);
  }, [auditCompanyFilter, auditLogs]);

  const selectedAuditCompanyName =
    auditCompanyFilter === 'ALL'
      ? 'Todas as empresas'
      : (companyNamesById[auditCompanyFilter] ?? 'Empresa selecionada');

  const activeCompanies = companies.filter((c) => c.status === 'ATIVA');
  const planPriceMap = new Map(plans.map((p) => [p.id, p.monthlyPriceEur]));
  const mrrEur = activeCompanies.reduce((sum, c) => sum + (planPriceMap.get(c.planId) ?? 0), 0);

  return (
    <div>
      <PageHeader
        title="Dashboard global"
        subtitle="Indicadores consolidados da plataforma LT7 Ponto Digital em Portugal."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <Link
              to="/superadmin/empresas"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              Gerir empresas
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
          <span>A carregar indicadores globais...</span>
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Empresas registadas</span>
                <Building2 className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {companies.length}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {activeCompanies.length} ativas em produção
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Utilizadores</span>
                <Users className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">{users.length}</p>
              <p className="mt-1 text-xs text-slate-500">Contas autenticadas</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Planos ativos</span>
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {plans.filter((p) => p.active).length}
              </p>
              <p className="mt-1 text-xs text-slate-500">Catálogo SaaS EUR</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Receita mensal est.</span>
                <CreditCard className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {formatCurrencyEUR(mrrEur)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Faturação recorrente ativa</p>
            </div>
          </div>

          <SuperadminEnvironmentAccessCard
            companies={companies}
            initialCompanyId={initialCompanyId}
          />

          <section className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">Empresas na plataforma</h2>
              <Link
                to="/superadmin/empresas"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                Ver todas
              </Link>
            </div>
            {companies.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-700">
                  Ainda não existem empresas registadas.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Crie a primeira empresa para iniciar o isolamento multiempresa.
                </p>
                <Link
                  to="/superadmin/empresas"
                  className="mt-4 inline-flex rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Registar primeira empresa
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-6 py-3">Empresa</th>
                      <th className="px-6 py-3">NIF</th>
                      <th className="px-6 py-3">Localidade</th>
                      <th className="px-6 py-3">Estado</th>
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
                          {c.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="space-y-3">
            <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Âmbito da auditoria (Modo Superadministrador)
                </p>
                <p className="text-[11px] text-slate-500">
                  Visível exclusivamente no painel Superadmin. Filtre por empresa ou consulte toda a
                  plataforma.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="superadmin-audit-company"
                  className="text-xs font-semibold text-slate-600"
                >
                  Empresa:
                </label>
                <select
                  id="superadmin-audit-company"
                  value={auditCompanyFilter}
                  onChange={(e) => setAuditCompanyFilter(e.target.value)}
                  className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="ALL">Todas as empresas</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <AuditLog
              logs={filteredAuditLogs}
              loading={loading}
              error={auditError}
              companyName={selectedAuditCompanyName}
              companyNamesById={companyNamesById}
              onRefresh={() => void loadData()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
