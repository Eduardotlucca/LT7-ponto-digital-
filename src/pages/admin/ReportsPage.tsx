import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Download, Euro, Eye, FileText, Loader2, Plus } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { PdfPreviewModal } from '../../components/reports/PdfPreviewModal';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { apiRequest } from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { EmployeeRecord, OperationType, ReportRecord, WorkplaceRecord } from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';
import {
  getCurrentLisbonMonthInputValue,
  monthInputToPeriodLabel,
  MonthlyReportData,
} from '../../utils/monthlyReport';

interface PdfPreviewState {
  title: string;
  periodLabel: string;
  filename: string;
  blobUrl: string;
  summary: MonthlyReportData;
}

export function ReportsPage() {
  const { profile, company, isModuleEnabled } = useAuth();
  const { language, tx } = useLanguage();
  const canReadEmployees = isModuleEnabled('admin_employees') || isModuleEnabled('admin_reports');
  const canReadWorkplaces = isModuleEnabled('admin_workplaces') || isModuleEnabled('admin_reports');
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentLisbonMonthInputValue);
  const [selectedEmployeeUid, setSelectedEmployeeUid] = useState<string>('ALL');
  const [selectedWorkplaceId, setSelectedWorkplaceId] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [openingReportId, setOpeningReportId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pdfPreview, setPdfPreview] = useState<PdfPreviewState | null>(null);

  const revokePreviewUrl = useCallback((url?: string | null) => {
    if (url) {
      URL.revokeObjectURL(url);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl);
      }
    };
  }, [pdfPreview?.blobUrl]);

  const loadReportsAndEmployees = useCallback(async () => {
    if (!profile?.companyId || !profile.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const scopeConstraint =
        profile.role === 'SUPERADMIN'
          ? where('companyId', '==', profile.companyId)
          : where('adminUids', 'array-contains', profile.uid);

      const [reportsSnap, employeesSnap, workplacesSnap] = await Promise.all([
        getDocs(query(collection(db, 'reports'), scopeConstraint)),
        canReadEmployees
          ? getDocs(query(collection(db, 'employees'), scopeConstraint))
          : Promise.resolve(null),
        canReadWorkplaces
          ? getDocs(query(collection(db, 'workplaces'), scopeConstraint))
          : Promise.resolve(null),
      ]);

      const reportList = reportsSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as ReportRecord)
        .filter((r) => r.companyId === profile.companyId)
        .reverse();
      setReports(reportList);

      const empList = employeesSnap
        ? employeesSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
            .filter((e) => e.companyId === profile.companyId)
            .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'))
        : [];
      setEmployees(empList);

      const wpList = workplacesSnap
        ? workplacesSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceRecord)
            .filter((w) => w.companyId === profile.companyId)
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'))
        : [];
      setWorkplaces(wpList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'reports');
    } finally {
      setLoading(false);
    }
  }, [canReadEmployees, canReadWorkplaces, profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadReportsAndEmployees();
  }, [loadReportsAndEmployees]);

  const buildPdfForPeriod = useCallback(
    async (
      title: string,
      periodLabel: string,
      filterEmployeeUid?: string | null,
      filterWorkplaceId?: string | null
    ) => {
      if (!profile?.companyId || !profile.uid || !company) {
        throw new Error(
          tx(
            'Selecione uma empresa ativa para gerar o relatório PDF.',
            'Select an active company to generate the PDF report.'
          )
        );
      }

      const summary = await apiRequest<MonthlyReportData>('/api/workday/calculate', {
        method: 'POST',
        body: JSON.stringify({
          companyId: profile.companyId,
          period: periodLabel,
          employeeUid: filterEmployeeUid ?? null,
          workplaceId: filterWorkplaceId ?? null,
        }),
      });

      const { generateMonthlyReportPdf } = await import('../../utils/pdfReportGenerator');
      const generated = generateMonthlyReportPdf(title, summary, language);
      return { generated, summary };
    },
    [company, language, profile?.companyId, profile?.uid, tx]
  );

  const handleOpenReport = async (rep: ReportRecord, downloadOnly = false) => {
    setActionError(null);
    setOpeningReportId(rep.id);
    try {
      const { generated, summary } = await buildPdfForPeriod(
        rep.title,
        rep.periodLabel,
        rep.employeeUid ?? null,
        rep.workplaceId ?? null
      );

      if (downloadOnly) {
        const anchor = document.createElement('a');
        anchor.href = generated.blobUrl;
        anchor.download = generated.filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(generated.blobUrl), 10000);
      } else {
        setPdfPreview((prev) => {
          revokePreviewUrl(prev?.blobUrl);
          return {
            title: rep.title,
            periodLabel: rep.periodLabel,
            filename: generated.filename,
            blobUrl: generated.blobUrl,
            summary,
          };
        });
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tx('Não foi possível abrir o PDF.', 'Could not open the PDF.')
      );
    } finally {
      setOpeningReportId(null);
    }
  };

  const handleGenerateMonthlyPdf = async () => {
    if (!profile?.companyId || !company) return;
    setActionError(null);
    setCreating(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      const periodLabel = monthInputToPeriodLabel(selectedMonth);
      const targetEmp =
        selectedEmployeeUid !== 'ALL'
          ? (employees.find((e) => e.uid === selectedEmployeeUid) ?? null)
          : null;
      const targetWp =
        selectedWorkplaceId !== 'ALL'
          ? (workplaces.find((w) => w.id === selectedWorkplaceId) ?? null)
          : null;
      const filterUid = targetEmp && !targetEmp.uid.startsWith('pendente-') ? targetEmp.uid : null;
      const filterWpId = targetWp ? targetWp.id : null;

      let reportTitle = tx(
        'Mapa Mensal de Assiduidade — {{period}}',
        'Monthly Attendance Report — {{period}}',
        { period: periodLabel }
      );
      if (targetEmp && targetWp) {
        reportTitle = tx(
          'Mapa Mensal — {{emp}} · {{wp}} ({{period}})',
          'Monthly Report — {{emp}} · {{wp}} ({{period}})',
          { emp: targetEmp.fullName, wp: targetWp.name, period: periodLabel }
        );
      } else if (targetEmp) {
        reportTitle = tx(
          'Mapa Mensal de Ponto — {{emp}} ({{period}})',
          'Monthly Timesheet Report — {{emp}} ({{period}})',
          { emp: targetEmp.fullName, period: periodLabel }
        );
      } else if (targetWp) {
        reportTitle = tx(
          'Mapa Mensal por Obra — {{wp}} ({{period}})',
          'Monthly Site Report — {{wp}} ({{period}})',
          { wp: targetWp.name, period: periodLabel }
        );
      }

      const prepared = await apiRequest<{
        title: string;
        periodLabel: string;
        format: 'PDF';
        status: 'PREPARADO' | 'GERADO';
      }>('/api/reports/blueprint', {
        method: 'POST',
        body: JSON.stringify({
          companyId: profile.companyId,
          title: reportTitle.slice(0, 140),
          periodLabel,
        }),
      });

      const adminUids = company.adminUids.includes(profile.uid)
        ? company.adminUids.slice(0, 25)
        : [...company.adminUids, profile.uid].slice(0, 25);

      const reportRef = doc(collection(db, 'reports'));
      await assertActiveDeviceSession(profile.uid);
      await setDoc(reportRef, {
        companyId: profile.companyId,
        employeeUid: filterUid,
        workplaceId: filterWpId,
        title: prepared.title,
        periodLabel: prepared.periodLabel,
        format: prepared.format,
        status: 'GERADO',
        requestedByUid: profile.uid,
        adminUids,
        createdAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'RELATORIO_PDF_GERADO',
        targetCollection: 'reports',
        targetId: reportRef.id,
        summary:
          `Relatório mensal PDF gerado para ${prepared.periodLabel}${targetEmp ? ` (${targetEmp.fullName})` : ''}${targetWp ? ` [Obra: ${targetWp.name}]` : ''}.`.slice(
            0,
            290
          ),
        adminUids,
      });

      const { generated, summary } = await buildPdfForPeriod(
        prepared.title,
        prepared.periodLabel,
        filterUid,
        filterWpId
      );
      setPdfPreview((prev) => {
        revokePreviewUrl(prev?.blobUrl);
        return {
          title: prepared.title,
          periodLabel: prepared.periodLabel,
          filename: generated.filename,
          blobUrl: generated.blobUrl,
          summary,
        };
      });

      await loadReportsAndEmployees();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tx('Erro ao gerar relatório mensal PDF.', 'Error generating monthly PDF report.')
      );
    } finally {
      setCreating(false);
    }
  };

  const normalRate =
    typeof company?.normalHourlyRateEur === 'number' ? company.normalHourlyRateEur : 8.5;
  const overtimeRate =
    typeof company?.overtimeHourlyRateEur === 'number' ? company.overtimeHourlyRateEur : 12.75;

  return (
    <div className="space-y-5">
      <PageHeader
        title={tx('Relatórios mensais PDF', 'Monthly PDF reports')}
        subtitle={tx(
          'Apuramento por empresa, colaborador e obra com taxas históricas preservadas e abertura imediata em PDF.',
          'Breakdown by company, employee, and site with preserved historical rates and instant PDF preview.'
        )}
        actions={
          <button
            type="button"
            disabled={creating || !company}
            onClick={() => void handleGenerateMonthlyPdf()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>
              {creating
                ? tx('A gerar PDF...', 'Generating PDF...')
                : tx('Gerar e abrir PDF mensal', 'Generate & open monthly PDF')}
            </span>
          </button>
        }
      />

      {/* Parâmetros de apuramento e taxas da empresa */}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 lg:grid-cols-4">
        <div>
          <label className="text-xs font-semibold text-slate-700">
            {tx('Mês / Ano do relatório', 'Report month / year')}
          </label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700">
            {tx('Colaborador', 'Employee')}
          </label>
          <select
            value={selectedEmployeeUid}
            onChange={(e) => setSelectedEmployeeUid(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
          >
            <option value="ALL">{tx('Todos os colaboradores', 'All employees')}</option>
            {employees
              .filter((e) => !e.uid.startsWith('pendente-'))
              .map((emp) => (
                <option key={emp.id} value={emp.uid}>
                  {emp.fullName}
                </option>
              ))}
          </select>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700">
            {tx('Obra / Local', 'Site / Workplace')}
          </label>
          <select
            value={selectedWorkplaceId}
            onChange={(e) => setSelectedWorkplaceId(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
          >
            <option value="ALL">{tx('Todas as obras', 'All sites')}</option>
            {workplaces.map((wp) => (
              <option key={wp.id} value={wp.id}>
                {wp.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-indigo-100 bg-indigo-50/50 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Euro className="h-3.5 w-3.5 text-indigo-600" />
              {tx('Remunerações', 'Compensation')}
            </span>
            <Link
              to="/admin/remuneracoes"
              className="text-[11px] font-semibold text-indigo-700 hover:underline"
            >
              {tx('Gerir taxas', 'Manage rates')}
            </Link>
          </div>
          <p className="mt-1 text-xs text-slate-600 tabular-nums">
            {tx('Base:', 'Regular:')}{' '}
            <strong className="text-slate-900">{formatCurrencyEUR(normalRate, language)}/h</strong>{' '}
            · {tx('Extra:', 'Overtime:')}{' '}
            <strong className="text-amber-700">
              {formatCurrencyEUR(overtimeRate, language)}/h
            </strong>
          </p>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {actionError}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar relatórios...', 'Loading reports...')}</span>
          </div>
        ) : reports.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <BarChart3 className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem relatórios gerados', 'No reports generated yet')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'Selecione o mês, colaborador ou obra acima e clique em “Gerar e abrir PDF mensal”.',
                'Select a month, employee, or site above and click “Generate & open monthly PDF”.'
              )}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {reports.map((rep) => {
              const isBusy = openingReportId === rep.id;
              return (
                <div
                  key={rep.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-6 py-4"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{rep.title}</p>
                      <p className="text-xs text-slate-500">
                        {tx('Período {period} · Formato {fmt}', 'Period {period} · Format {fmt}', {
                          period: rep.periodLabel,
                          fmt: rep.format,
                        })}{' '}
                        ·{' '}
                        <span className="font-semibold text-emerald-700">
                          {rep.status === 'GERADO' ? tx('GERADO', 'GENERATED') : rep.status}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenReport(rep, false)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      <span>{tx('Abrir PDF', 'Open PDF')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenReport(rep, true)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{tx('Descarregar', 'Download')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PdfPreviewModal
        isOpen={Boolean(pdfPreview)}
        title={pdfPreview?.title ?? ''}
        periodLabel={pdfPreview?.periodLabel ?? ''}
        filename={pdfPreview?.filename ?? 'relatorio.pdf'}
        blobUrl={pdfPreview?.blobUrl ?? null}
        summary={pdfPreview?.summary ?? null}
        onClose={() => {
          revokePreviewUrl(pdfPreview?.blobUrl);
          setPdfPreview(null);
        }}
      />
    </div>
  );
}
