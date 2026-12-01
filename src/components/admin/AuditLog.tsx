import { useMemo, useState } from 'react';
import { Download, Eye, RefreshCw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { AuditLogRecord } from '../../types/domain';
import {
  AuditCategory,
  AuditPeriodFilter,
  AuditSeverity,
  buildAuditCsvContent,
  filterAuditLogs,
  formatActorRoleLabel,
  formatTargetCollectionLabel,
  getAuditActionMeta,
  getAuditCategoryLabels,
  parseAuditTimestamp,
} from '../../utils/auditLog';
import { formatDateTimePT } from '../../utils/formatters';

interface AuditLogProps {
  logs: AuditLogRecord[];
  loading?: boolean;
  error?: string | null;
  companyName?: string;
  companyNamesById?: Record<string, string>;
  onRefresh?: () => void;
  initialPageSize?: number;
}

const CATEGORY_ORDER: Array<'ALL' | AuditCategory> = [
  'ALL',
  'EMPLOYEES',
  'SCHEDULES',
  'COMPENSATION',
  'SECURITY',
  'COMPLIANCE',
];

function getSeverityTextStyle(
  severity: AuditSeverity,
  tx: (pt: string, en: string) => string
): { label: string; className: string } {
  if (severity === 'CRITICAL') {
    return {
      label: tx('Ação crítica', 'Critical action'),
      className: 'text-rose-700 font-semibold',
    };
  }
  if (severity === 'CHANGE') {
    return {
      label: tx('Alteração', 'Change'),
      className: 'text-amber-700 font-semibold',
    };
  }
  return {
    label: tx('Registo', 'Record'),
    className: 'text-slate-500 font-medium',
  };
}

export function AuditLog({
  logs,
  loading = false,
  error = null,
  companyName,
  companyNamesById,
  onRefresh,
  initialPageSize = 10,
}: AuditLogProps) {
  const { language, t, tx } = useLanguage();
  const categoryLabels = useMemo(() => getAuditCategoryLabels(language), [language]);

  const [category, setCategory] = useState<'ALL' | AuditCategory>('ALL');
  const [sensitiveOnly, setSensitiveOnly] = useState(true);
  const [period, setPeriod] = useState<AuditPeriodFilter>('30D');
  const [searchTerm, setSearchTerm] = useState('');
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [selectedLog, setSelectedLog] = useState<AuditLogRecord | null>(null);

  const sortedLogs = useMemo(() => {
    return [...logs].sort((a, b) => {
      const ta = parseAuditTimestamp(a.createdAt)?.getTime() ?? 0;
      const tb = parseAuditTimestamp(b.createdAt)?.getTime() ?? 0;
      return tb - ta;
    });
  }, [logs]);

  const filteredLogs = useMemo(() => {
    return filterAuditLogs({
      logs: sortedLogs,
      category,
      sensitiveOnly,
      period,
      searchTerm,
    });
  }, [sortedLogs, category, sensitiveOnly, period, searchTerm]);

  const sensitiveTotalCount = useMemo(
    () =>
      sortedLogs.filter(
        (item) => getAuditActionMeta(item.action, item.targetCollection, language).sensitive
      ).length,
    [language, sortedLogs]
  );

  const visibleLogs = useMemo(() => filteredLogs.slice(0, pageSize), [filteredLogs, pageSize]);

  const hasActiveFilters =
    category !== 'ALL' || sensitiveOnly || period !== 'ALL' || searchTerm.trim().length > 0;

  const handleResetFilters = () => {
    setCategory('ALL');
    setSensitiveOnly(false);
    setPeriod('ALL');
    setSearchTerm('');
  };

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) return;
    const csv = buildAuditCsvContent(filteredLogs, language);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const today = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      language === 'en' ? `audit-compliance-${today}.csv` : `auditoria-conformidade-${today}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-labelledby="audit-log-heading"
      className="rounded-2xl border border-slate-200 bg-white"
    >
      {/* Cabeçalho principal do módulo de auditoria */}
      <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-slate-700" aria-hidden="true" />
            <h2 id="audit-log-heading" className="text-sm font-bold text-slate-900">
              {tx('Registo de Auditoria e Conformidade', 'Audit & Compliance Log')}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {companyName ? `${companyName} · ` : ''}
            {tx(
              `Histórico imutável append-only · ${filteredLogs.length} de ${sortedLogs.length} eventos · ${sensitiveTotalCount} ações sensíveis`,
              `Immutable append-only history · ${filteredLogs.length} of ${sortedLogs.length} events · ${sensitiveTotalCount} sensitive actions`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredLogs.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{tx('Exportar CSV', 'Export CSV')}</span>
          </button>

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{t('app.refresh')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Barra de pesquisa e filtros */}
      <div className="space-y-3 border-b border-slate-100 bg-slate-50/50 px-6 py-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Segmentos de categoria */}
          <div
            role="tablist"
            aria-label={tx('Filtrar eventos por área', 'Filter events by area')}
            className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
          >
            {CATEGORY_ORDER.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(cat)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {categoryLabels[cat]}
                </button>
              );
            })}
          </div>

          {/* Filtro de sensibilidade e período */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={sensitiveOnly}
              onClick={() => setSensitiveOnly((prev) => !prev)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                sensitiveOnly
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {sensitiveOnly
                  ? tx('Apenas alterações sensíveis', 'Sensitive changes only')
                  : tx('Incluir acessos de rotina', 'Include routine access')}
              </span>
            </button>

            <label className="sr-only" htmlFor="audit-period-select">
              {tx('Período de auditoria', 'Audit period')}
            </label>
            <select
              id="audit-period-select"
              value={period}
              onChange={(e) => setPeriod(e.target.value as AuditPeriodFilter)}
              className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
            >
              <option value="TODAY">{tx('Hoje', 'Today')}</option>
              <option value="7D">{tx('Últimos 7 dias', 'Last 7 days')}</option>
              <option value="30D">{tx('Últimos 30 dias', 'Last 30 days')}</option>
              <option value="ALL">{tx('Todo o histórico', 'All history')}</option>
            </select>
          </div>
        </div>

        {/* Pesquisa livre */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={tx(
              'Pesquisar por responsável, utilizador, alteração de perfil/horário ou ID alvo...',
              'Search by actor, username, profile/schedule change, or target ID...'
            )}
            className="min-h-[38px] w-full rounded-xl border border-slate-200 bg-white py-2 pr-9 pl-9 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-500"
          />
          {searchTerm.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label={tx('Limpar pesquisa', 'Clear search')}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Estado de erro */}
      {error && (
        <div className="border-b border-rose-100 bg-rose-50/70 px-6 py-4 text-xs text-rose-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{error}</span>
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="rounded-lg border border-rose-200 bg-white px-3 py-1 font-semibold text-rose-700 hover:bg-rose-50"
              >
                {tx('Tentar novamente', 'Try again')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Estado de carregamento */}
      {loading ? (
        <div className="divide-y divide-slate-100 px-6 py-2" aria-busy="true">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="grid grid-cols-12 items-center gap-4 py-3.5">
              <div className="col-span-2 h-3.5 animate-pulse rounded bg-slate-100" />
              <div className="col-span-2 h-3.5 animate-pulse rounded bg-slate-100" />
              <div className="col-span-3 h-3.5 animate-pulse rounded bg-slate-100" />
              <div className="col-span-4 h-3.5 animate-pulse rounded bg-slate-100" />
              <div className="col-span-1 h-3.5 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : filteredLogs.length === 0 ? (
        /* Estado vazio */
        <div className="px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            {tx(
              'Nenhum evento de auditoria encontrado para os filtros aplicados.',
              'No audit events found for the applied filters.'
            )}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {tx(
              'Edições de perfil de funcionário, alterações de horário, remunerações e ações de segurança são registadas automaticamente aqui.',
              'Employee profile edits, schedule changes, compensation updates, and security actions are logged automatically here.'
            )}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 inline-flex min-h-[38px] items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tx('Limpar filtros e mostrar tudo', 'Clear filters and show all')}
            </button>
          )}
        </div>
      ) : (
        /* Tabela densa com tipografia tabular */
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-6 py-3 whitespace-nowrap">
                    {tx('Data / Hora (24h)', 'Date / Time (24h)')}
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">{tx('Responsável', 'Actor')}</th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    {tx('Área · Ação', 'Area · Action')}
                  </th>
                  <th className="px-4 py-3">{tx('Detalhe da alteração', 'Change detail')}</th>
                  <th className="px-6 py-3 text-right whitespace-nowrap">
                    {tx('Inspeção', 'Inspect')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLogs.map((log) => {
                  const dt = parseAuditTimestamp(log.createdAt);
                  const meta = getAuditActionMeta(log.action, log.targetCollection, language);
                  const sev = getSeverityTextStyle(meta.severity, tx);

                  return (
                    <tr key={log.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 align-top font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {dt ? formatDateTimePT(dt, language) : '—'}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-semibold text-slate-900">
                          {log.actorName || log.actorUid}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {formatActorRoleLabel(log.actorRole, language)}
                          {log.actorUsername ? ` · @${log.actorUsername}` : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-semibold text-slate-900">{meta.label}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          <span className={sev.className}>{sev.label}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{categoryLabels[meta.category]}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="max-w-md text-slate-700">{log.summary}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {log.companyId && companyNamesById?.[log.companyId]
                            ? `${companyNamesById[log.companyId]} · `
                            : ''}
                          {formatTargetCollectionLabel(log.targetCollection, language)} · ID{' '}
                          {log.targetId}
                        </div>
                      </td>

                      <td className="px-6 py-3.5 text-right align-top whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          <span>{tx('Inspecionar', 'Inspect')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Rodapé de paginação */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-6 py-3 text-xs text-slate-500">
            <span className="tabular-nums">
              {tx(
                `A mostrar ${visibleLogs.length} de ${filteredLogs.length} eventos filtrados`,
                `Showing ${visibleLogs.length} of ${filteredLogs.length} filtered events`
              )}
            </span>
            <div className="flex items-center gap-2">
              {filteredLogs.length > visibleLogs.length && (
                <button
                  type="button"
                  onClick={() => setPageSize((prev) => prev + 25)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {tx(
                    `Carregar mais (${Math.min(25, filteredLogs.length - visibleLogs.length)})`,
                    `Load more (${Math.min(25, filteredLogs.length - visibleLogs.length)})`
                  )}
                </button>
              )}
              {pageSize > initialPageSize && (
                <button
                  type="button"
                  onClick={() => setPageSize(initialPageSize)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {tx('Recolher', 'Collapse')}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* Modal de inspeção de conformidade */}
      {selectedLog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-detail-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 id="audit-detail-title" className="text-base font-bold text-slate-900">
                  {
                    getAuditActionMeta(selectedLog.action, selectedLog.targetCollection, language)
                      .label
                  }
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500">{selectedLog.action}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label={tx('Fechar inspeção', 'Close inspection')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">
                  {tx('Data e hora (Lisboa)', 'Date and time (Lisbon)')}
                </dt>
                <dd className="text-right font-mono text-slate-900 tabular-nums">
                  {(() => {
                    const dt = parseAuditTimestamp(selectedLog.createdAt);
                    return dt ? formatDateTimePT(dt, language) : '—';
                  })()}
                </dd>
              </div>

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">{tx('Responsável', 'Actor')}</dt>
                <dd className="text-right text-slate-900">
                  <div className="font-semibold">
                    {selectedLog.actorName || selectedLog.actorUid}
                  </div>
                  <div className="text-slate-500">
                    {formatActorRoleLabel(selectedLog.actorRole, language)}
                    {selectedLog.actorUsername ? ` · @${selectedLog.actorUsername}` : ''}
                  </div>
                </dd>
              </div>

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">
                  {tx('UID do responsável', 'Actor UID')}
                </dt>
                <dd className="text-right font-mono text-slate-700">{selectedLog.actorUid}</dd>
              </div>

              {selectedLog.companyId && (
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="font-semibold text-slate-500">{tx('Empresa', 'Company')}</dt>
                  <dd className="text-right text-slate-900">
                    {companyNamesById?.[selectedLog.companyId] ?? selectedLog.companyId}
                  </dd>
                </div>
              )}

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">
                  {tx('Entidade / Alvo', 'Entity / Target')}
                </dt>
                <dd className="text-right text-slate-900">
                  {formatTargetCollectionLabel(selectedLog.targetCollection, language)} ·{' '}
                  <span className="font-mono text-slate-600">{selectedLog.targetId}</span>
                </dd>
              </div>

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">
                  {tx('ID do registo de auditoria', 'Audit record ID')}
                </dt>
                <dd className="text-right font-mono text-slate-700">{selectedLog.id}</dd>
              </div>

              <div className="border-b border-slate-100 pb-3">
                <dt className="font-semibold text-slate-500">
                  {tx('Resumo registado', 'Recorded summary')}
                </dt>
                <dd className="mt-1 text-slate-800">{selectedLog.summary}</dd>
              </div>

              <div>
                <dt className="font-semibold text-slate-500">
                  {tx('Imutabilidade e controlo', 'Immutability & control')}
                </dt>
                <dd className="mt-1 text-slate-600">
                  {tx(
                    'Registo protegido contra alteração ou eliminação nas regras de segurança (append-only).',
                    'Record protected against modification or deletion in security rules (append-only).'
                  )}
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="min-h-[40px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {t('app.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
