import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Eye,
  LayoutDashboard,
  Loader2,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { CompanyRecord, EmployeeRecord, OperationType } from '../../types/domain';

interface SuperadminEnvironmentAccessCardProps {
  companies: CompanyRecord[];
  initialCompanyId?: string | null;
}

export function SuperadminEnvironmentAccessCard({
  companies,
  initialCompanyId,
}: SuperadminEnvironmentAccessCardProps) {
  const { selectedCompanyId, impersonationSession, startEmployeePreview, startCompanyAdminAccess } =
    useAuth();
  const { tx } = useLanguage();
  const navigate = useNavigate();

  const [pickedCompanyId, setPickedCompanyId] = useState<string>(() => {
    return initialCompanyId ?? selectedCompanyId ?? companies[0]?.id ?? '';
  });
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (companies.length === 0) {
      setPickedCompanyId('');
      return;
    }
    const stillExists = companies.some((c) => c.id === pickedCompanyId);
    if (!stillExists) {
      const preferred =
        (initialCompanyId && companies.find((c) => c.id === initialCompanyId)?.id) ||
        (selectedCompanyId && companies.find((c) => c.id === selectedCompanyId)?.id) ||
        companies[0]?.id ||
        '';
      setPickedCompanyId(preferred);
    }
  }, [companies, initialCompanyId, pickedCompanyId, selectedCompanyId]);

  const selectedCompany = useMemo(
    () => companies.find((c) => c.id === pickedCompanyId) ?? null,
    [companies, pickedCompanyId]
  );

  const loadCompanyEmployees = useCallback(
    async (companyId: string) => {
      if (!companyId) {
        setEmployees([]);
        return;
      }
      setLoadingEmployees(true);
      setErrorMsg(null);
      try {
        const snap = await getDocs(
          query(collection(db, 'employees'), where('companyId', '==', companyId))
        );
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
          .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'));
        setEmployees(list);
      } catch (err) {
        setErrorMsg(
          tx(
            'Não foi possível carregar os funcionários desta empresa.',
            'Could not load employees for this company.'
          )
        );
        handleFirestoreError(err, OperationType.LIST, 'employees');
      } finally {
        setLoadingEmployees(false);
      }
    },
    [tx]
  );

  useEffect(() => {
    if (pickedCompanyId) {
      void loadCompanyEmployees(pickedCompanyId);
    } else {
      setEmployees([]);
    }
  }, [loadCompanyEmployees, pickedCompanyId]);

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (emp) =>
        emp.fullName.toLowerCase().includes(q) ||
        (emp.username ?? '').toLowerCase().includes(q) ||
        (emp.jobTitle ?? '').toLowerCase().includes(q)
    );
  }, [employees, searchTerm]);

  const handleOpenCompanyAdmin = async () => {
    if (!selectedCompany) return;
    setBusyKey(`admin:${selectedCompany.id}`);
    setErrorMsg(null);
    try {
      await startCompanyAdminAccess(selectedCompany);
      navigate('/admin');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tx('Não foi possível abrir o painel da empresa.', 'Could not open company panel.')
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleEnterEmployeeEnvironment = async (employee: EmployeeRecord) => {
    if (!selectedCompany) return;
    setBusyKey(`emp:${employee.id}`);
    setErrorMsg(null);
    try {
      await startEmployeePreview(selectedCompany, employee);
      navigate('/app');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tx(
              'Não foi possível entrar no ambiente do funcionário.',
              'Could not enter employee environment.'
            )
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      id="acessar-ambiente"
      aria-labelledby="acessar-ambiente-title"
      className="rounded-2xl border border-slate-200 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
        <div>
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-indigo-600" />
            <h2
              id="acessar-ambiente-title"
              className="text-sm font-bold uppercase tracking-wide text-slate-900"
            >
              {tx('ACESSAR AMBIENTE', 'ACCESS ENVIRONMENT')}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {tx(
              'Selecione uma empresa para entrar no respetivo painel administrativo ou visualizar o ambiente exato de qualquer funcionário sem palavra-passe.',
              'Select a company to open its admin panel or preview any employee environment without a password.'
            )}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          {tx('Auditoria ativa · Sem marcações reais', 'Audit active · No real entries')}
        </span>
      </div>

      <div className="space-y-4 p-6">
        {companies.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            {tx(
              'Ainda não existem empresas registadas para aceder ao ambiente.',
              'No registered companies available to access yet.'
            )}
          </div>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <div>
                <label
                  htmlFor="superadmin-env-company"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {tx('1. Selecionar empresa registada', '1. Select registered company')}
                </label>
                <div className="relative mt-1.5">
                  <Building2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <select
                    id="superadmin-env-company"
                    value={pickedCompanyId}
                    onChange={(e) => setPickedCompanyId(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500"
                  >
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {tx('NIF', 'Tax ID')} {c.nif} ({c.status})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedCompany && (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void handleOpenCompanyAdmin()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-60"
                >
                  {busyKey === `admin:${selectedCompany.id}` ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <LayoutDashboard className="h-4 w-4" />
                  )}
                  <span>{tx('Acessar painel da empresa', 'Open company panel')}</span>
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                {errorMsg}
              </div>
            )}

            {selectedCompany && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/60">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-slate-500" />
                    <span className="text-xs font-bold text-slate-800">
                      {tx(
                        '2. Funcionários de {company} ({count})',
                        '2. Employees at {company} ({count})',
                        {
                          company: selectedCompany.name,
                          count: employees.length,
                        }
                      )}
                    </span>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder={tx('Filtrar funcionário...', 'Filter employee...')}
                      className="min-h-[34px] w-full rounded-lg border border-slate-200 bg-white py-1 pr-2.5 pl-8 text-xs text-slate-800 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {loadingEmployees ? (
                  <div className="flex items-center gap-2 p-5 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                    <span>
                      {tx('A carregar funcionários da empresa...', 'Loading company employees...')}
                    </span>
                  </div>
                ) : filteredEmployees.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {employees.length === 0
                      ? tx(
                          'Esta empresa ainda não possui funcionários registados.',
                          'This company has no registered employees yet.'
                        )
                      : tx(
                          'Nenhum funcionário corresponde à pesquisa.',
                          'No employees match your search.'
                        )}
                  </div>
                ) : (
                  <ul className="max-h-72 divide-y divide-slate-200/70 overflow-y-auto bg-white">
                    {filteredEmployees.map((emp) => {
                      const isCurrentPreview =
                        impersonationSession?.employeeId === emp.id &&
                        impersonationSession?.companyId === selectedCompany.id;
                      const isPendingUid = emp.uid.startsWith('pendente-');
                      const isBusy = busyKey === `emp:${emp.id}`;

                      return (
                        <li
                          key={emp.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900">
                                {emp.fullName}
                              </span>
                              {emp.username && (
                                <span className="font-mono text-xs text-slate-500">
                                  @{emp.username}
                                </span>
                              )}
                              {isPendingUid ? (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  {tx('Acesso pendente', 'Pending access')}
                                </span>
                              ) : (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  {tx('Conta ativa', 'Active account')}
                                </span>
                              )}
                              {emp.status !== 'ATIVO' && (
                                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                  {tx('Inativo', 'Inactive')}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {emp.jobTitle?.trim() || tx('Colaborador', 'Employee')}
                              {emp.department ? ` · ${emp.department}` : ''}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleEnterEmployeeEnvironment(emp)}
                            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                              isCurrentPreview
                                ? 'bg-amber-600 text-white hover:bg-amber-700'
                                : 'bg-slate-900 text-white hover:bg-slate-800'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {isCurrentPreview
                                ? tx('Continuar visualização', 'Resume preview')
                                : tx('Visualizar ambiente', 'Preview environment')}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
