import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { AuditLog } from '../../components/admin/AuditLog';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useLanguage } from '../../contexts/LanguageContext';
import { AuditLogRecord, CompanyRecord, OperationType } from '../../types/domain';

export function SuperadminReportsPage() {
  const { t, tx } = useLanguage();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [companyFilter, setCompanyFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [companiesSnap, auditSnap] = await Promise.all([
        getDocs(collection(db, 'companies')),
        getDocs(collection(db, 'auditLogs')),
      ]);

      setCompanies(companiesSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as CompanyRecord));
      setAuditLogs(auditSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogRecord));
    } catch (err) {
      setError(
        tx(
          'Não foi possível carregar os registos de auditoria. Verifique as permissões ou tente novamente.',
          'Could not load audit logs. Please check permissions or try again.'
        )
      );
      handleFirestoreError(err, OperationType.LIST, 'auditLogs');
    } finally {
      setLoading(false);
    }
  }, [tx]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const companyNamesById = useMemo(
    () => Object.fromEntries(companies.map((c) => [c.id, c.name])),
    [companies]
  );

  const filteredAuditLogs = useMemo(() => {
    if (companyFilter === 'ALL') return auditLogs;
    return auditLogs.filter((log) => log.companyId === companyFilter);
  }, [companyFilter, auditLogs]);

  const selectedCompanyName =
    companyFilter === 'ALL'
      ? t('superadmin.reports.allCompanies')
      : (companyNamesById[companyFilter] ?? tx('Empresa selecionada', 'Selected company'));

  return (
    <div>
      <PageHeader
        title={t('superadmin.reports.title')}
        subtitle={t('superadmin.reports.subtitle')}
        actions={
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('app.refresh')}</span>
          </button>
        }
      />

      <div className="space-y-4">
        <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold text-slate-900">
              {tx(
                'Âmbito da auditoria (Exclusivo Superadministrador)',
                'Audit scope (Superadmin exclusive)'
              )}
            </p>
            <p className="text-[11px] text-slate-500">
              {tx(
                'Filtre os registos de conformidade e segurança por empresa ou consulte toda a plataforma.',
                'Filter compliance and security logs by company or inspect the entire platform.'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor="superadmin-reports-company-filter"
              className="text-xs font-semibold text-slate-600"
            >
              {t('superadmin.reports.companyFilter')}:
            </label>
            <select
              id="superadmin-reports-company-filter"
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500"
            >
              <option value="ALL">{t('superadmin.reports.allCompanies')}</option>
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
          error={error}
          companyName={selectedCompanyName}
          companyNamesById={companyNamesById}
          onRefresh={() => void loadData()}
          initialPageSize={20}
        />
      </div>
    </div>
  );
}
