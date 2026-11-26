import { useMemo, useState } from 'react';
import { Download, Eye, RefreshCw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { AuditLogRecord } from '../../types/domain';
import {
  AUDIT_CATEGORY_LABELS,
  AuditCategory,
  AuditPeriodFilter,
  AuditSeverity,
  buildAuditCsvContent,
  filterAuditLogs,
  formatActorRoleLabel,
  formatTargetCollectionLabel,
  getAuditActionMeta,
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

function getSeverityTextStyle(severity: AuditSeverity): { label: string; className: string } {
  if (severity === 'CRITICAL') {
    return {
      label: 'Ação crítica',
      className: 'text-rose-700 font-semibold',
    };
  }
  if (severity === 'CHANGE') {
    return {
      label: 'Alteração',
      className: 'text-amber-700 font-semibold',
    };
  }
  return {
    label: 'Registo',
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
      sortedLogs.filter((item) => getAuditActionMeta(item.action, item.targetCollection).sensitive)
        .length,
    [sortedLogs]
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
    const csv = buildAuditCsvContent(filteredLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const today = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `auditoria-conformidade-${today}.csv`);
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
              Registo de Auditoria e Conformidade
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {companyName ? `${companyName} · ` : ''}
            Histórico imutável append-only · {filteredLogs.length} de {sortedLogs.length} eventos
            {' · '}
            {sensitiveTotalCount} ações sensíveis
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
            <span>Exportar CSV</span>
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
              <span>Atualizar</span>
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
            aria-label="Filtrar eventos por área"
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
                  {AUDIT_CATEGORY_LABELS[cat]}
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
                {sensitiveOnly ? 'Apenas alterações sensíveis' : 'Incluir acessos de rotina'}
              </span>
            </button>

            <label className="sr-only" htmlFor="audit-period-select">
              Período de auditoria
            </label>
            <select
              id="audit-period-select"
              value={period}
              onChange={(e) => setPeriod(e.target.value as AuditPeriodFilter)}
              className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
            >
              <option value="TODAY">Hoje</option>
              <option value="7D">Últimos 7 dias</option>
              <option value="30D">Últimos 30 dias</option>
              <option value="ALL">Todo o histórico</option>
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
            placeholder="Pesquisar por responsável, utilizador, alteração de perfil/horário ou ID alvo..."
            className="min-h-[38px] w-full rounded-xl border border-slate-200 bg-white py-2 pr-9 pl-9 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-500"
          />
          {searchTerm.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Limpar pesquisa"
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
                Tentar novamente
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
            Nenhum evento de auditoria encontrado para os filtros aplicados.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Edições de perfil de funcionário, alterações de horário, remunerações e ações de
            segurança são registadas automaticamente aqui.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 inline-flex min-h-[38px] items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Limpar filtros e mostrar tudo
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
                  <th className="px-6 py-3 whitespace-nowrap">Data / Hora (24h)</th>
                  <th className="px-4 py-3 whitespace-nowrap">Responsável</th>
                  <th className="px-4 py-3 whitespace-nowrap">Área · Ação</th>
                  <th className="px-4 py-3">Detalhe da alteração</th>
                  <th className="px-6 py-3 text-right whitespace-nowrap">Inspeção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLogs.map((log) => {
                  const dt = parseAuditTimestamp(log.createdAt);
                  const meta = getAuditActionMeta(log.action, log.targetCollection);
                  const sev = getSeverityTextStyle(meta.severity);

                  return (
                    <tr key={log.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 align-top font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {dt ? formatDateTimePT(dt) : '—'}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-semibold text-slate-900">
                          {log.actorName || log.actorUid}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {formatActorRoleLabel(log.actorRole)}
                          {log.actorUsername ? ` · @${log.actorUsername}` : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-semibold text-slate-900">{meta.label}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          <span className={sev.className}>{sev.label}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{AUDIT_CATEGORY_LABELS[meta.category]}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="max-w-md text-slate-700">{log.summary}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {log.companyId && companyNamesById?.[log.companyId]
                            ? `${companyNamesById[log.companyId]} · `
                            : ''}
                          {formatTargetCollectionLabel(log.targetCollection)} · ID {log.targetId}
                        </div>
                      </td>

                      <td className="px-6 py-3.5 text-right align-top whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          <span>Inspecionar</span>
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
              A mostrar {visibleLogs.length} de {filteredLogs.length} eventos filtrados
            </span>
            <div className="flex items-center gap-2">
              {filteredLogs.length > visibleLogs.length && (
                <button
                  type="button"
                  onClick={() => setPageSize((prev) => prev + 25)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Carregar mais ({Math.min(25, filteredLogs.length - visibleLogs.length)})
                </button>
              )}
              {pageSize > initialPageSize && (
                <button
                  type="button"
                  onClick={() => setPageSize(initialPageSize)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Recolher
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 id="audit-detail-title" className="text-base font-bold text-slate-900">
                  {getAuditActionMeta(selectedLog.action, selectedLog.targetCollection).label}
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500">{selectedLog.action}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label="Fechar inspeção"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">Data e hora (Lisboa)</dt>
                <dd className="text-right font-mono text-slate-900 tabular-nums">
                  {(() => {
                    const dt = parseAuditTimestamp(selectedLog.createdAt);
                    return dt ? formatDateTimePT(dt) : '—';
                  })()}
                </dd>
              </div>

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">Responsável</dt>
                <dd className="text-right text-slate-900">
                  <div className="font-semibold">
                    {selectedLog.actorName || selectedLog.actorUid}
                  </div>
                  <div className="text-slate-500">
                    {formatActorRoleLabel(selectedLog.actorRole)}
                    {selectedLog.actorUsername ? ` · @${selectedLog.actorUsername}` : ''}
                  </div>
                </dd>
              </div>

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">UID do responsável</dt>
                <dd className="text-right font-mono text-slate-700">{selectedLog.actorUid}</dd>
              </div>

              {selectedLog.companyId && (
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="font-semibold text-slate-500">Empresa</dt>
                  <dd className="text-right text-slate-900">
                    {companyNamesById?.[selectedLog.companyId] ?? selectedLog.companyId}
                  </dd>
                </div>
              )}

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">Entidade / Alvo</dt>
                <dd className="text-right text-slate-900">
                  {formatTargetCollectionLabel(selectedLog.targetCollection)} ·{' '}
                  <span className="font-mono text-slate-600">{selectedLog.targetId}</span>
                </dd>
              </div>

              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="font-semibold text-slate-500">ID do registo de auditoria</dt>
                <dd className="text-right font-mono text-slate-700">{selectedLog.id}</dd>
              </div>

              <div className="border-b border-slate-100 pb-3">
                <dt className="font-semibold text-slate-500">Resumo registado</dt>
                <dd className="mt-1 text-slate-800">{selectedLog.summary}</dd>
              </div>

              <div>
                <dt className="font-semibold text-slate-500">Imutabilidade e controlo</dt>
                <dd className="mt-1 text-slate-600">
                  Registo protegido contra alteração ou eliminação nas regras de segurança
                  (append-only).
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="min-h-[40px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
