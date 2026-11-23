import { useCallback, useEffect, useState } from 'react';
import { Download, Eye, FileText, Loader2, Plus } from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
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
import { apiRequest } from '../../services/api';
import {
  EmployeeRecord,
  OperationType,
  ReportRecord,
  ScheduleRecord,
  TimeEntryRecord,
  WorkplaceRecord,
} from '../../types/domain';
import {
  buildMonthlyReportData,
  getCurrentLisbonMonthInputValue,
  monthInputToPeriodLabel,
  MonthlyReportData,
} from '../../utils/monthlyReport';
import { generateMonthlyReportPdf } from '../../utils/pdfReportGenerator';

interface PdfPreviewState {
  title: string;
  periodLabel: string;
  filename: string;
  blobUrl: string;
  summary: MonthlyReportData;
}

export function MyReportsPage() {
  const { profile, company } = useAuth();
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentLisbonMonthInputValue);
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

  const loadReports = useCallback(async () => {
    if (!profile?.uid || !profile.companyId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'reports'), where('employeeUid', '==', profile.uid))
      );
      setReports(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as ReportRecord)
          .filter((r) => r.companyId === profile.companyId)
          .reverse()
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'reports');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.uid]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const buildPersonalPdf = useCallback(
    async (title: string, periodLabel: string) => {
      if (!profile?.uid || !profile.companyId || !company) {
        throw new Error('Sessão de empresa não carregada para gerar o extrato PDF.');
      }

      const [entriesSnap, empSnap] = await Promise.all([
        getDocs(query(collection(db, 'timeEntries'), where('employeeUid', '==', profile.uid))),
        getDocs(query(collection(db, 'employees'), where('uid', '==', profile.uid))),
      ]);

      const entries = entriesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter((e) => e.companyId === profile.companyId);

      const empRecords = empSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
        .filter((e) => e.companyId === profile.companyId);

      const currentEmp = empRecords[0];
      const schedules: ScheduleRecord[] = [];
      const workplaces: WorkplaceRecord[] = [];

      if (currentEmp?.scheduleId) {
        const schedDoc = await getDoc(doc(db, 'schedules', currentEmp.scheduleId));
        if (schedDoc.exists()) {
          schedules.push({ id: schedDoc.id, ...schedDoc.data() } as ScheduleRecord);
        }
      }
      if (currentEmp?.workplaceId) {
        const wpDoc = await getDoc(doc(db, 'workplaces', currentEmp.workplaceId));
        if (wpDoc.exists()) {
          workplaces.push({ id: wpDoc.id, ...wpDoc.data() } as WorkplaceRecord);
        }
      }

      const fallbackEmployees: EmployeeRecord[] =
        empRecords.length > 0
          ? empRecords
          : [
              {
                id: profile.uid,
                companyId: profile.companyId,
                uid: profile.uid,
                fullName: profile.fullName,
                email: profile.email,
                jobTitle: profile.jobTitle ?? '',
                status: 'ATIVO',
                adminUids: company.adminUids,
              },
            ];

      const summary = buildMonthlyReportData({
        company,
        periodLabel,
        entries,
        employees: fallbackEmployees,
        schedules,
        workplaces,
        filterEmployeeUid: profile.uid,
      });

      const generated = generateMonthlyReportPdf(title, summary);
      return { generated, summary };
    },
    [company, profile]
  );

  const handleOpenReport = async (rep: ReportRecord, downloadOnly = false) => {
    setActionError(null);
    setOpeningReportId(rep.id);
    try {
      const { generated, summary } = await buildPersonalPdf(rep.title, rep.periodLabel);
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
      setActionError(err instanceof Error ? err.message : 'Não foi possível abrir o PDF.');
    } finally {
      setOpeningReportId(null);
    }
  };

  const handleGeneratePersonalPdf = async () => {
    if (!profile?.companyId || !company) return;
    setActionError(null);
    setCreating(true);
    try {
      const periodLabel = monthInputToPeriodLabel(selectedMonth);
      const prepared = await apiRequest<{
        title: string;
        periodLabel: string;
        format: 'PDF';
        status: 'PREPARADO' | 'GERADO';
      }>('/api/reports/blueprint', {
        method: 'POST',
        body: JSON.stringify({
          companyId: profile.companyId,
          title: `Extrato Individual de Ponto — ${periodLabel}`,
          periodLabel,
        }),
      });

      const ref = doc(collection(db, 'reports'));
      await setDoc(ref, {
        companyId: profile.companyId,
        employeeUid: profile.uid,
        title: prepared.title,
        periodLabel: prepared.periodLabel,
        format: prepared.format,
        status: 'GERADO',
        requestedByUid: profile.uid,
        adminUids: company.adminUids,
        createdAt: serverTimestamp(),
      });

      const { generated, summary } = await buildPersonalPdf(
        prepared.title,
        prepared.periodLabel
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

      await loadReports();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao gerar extrato mensal PDF.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Meus relatórios"
        subtitle="Extratos mensais individuais em PDF com horas normais, horas extras e valorização em EUR."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              aria-label="Mês do extrato"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={creating || !company}
              onClick={() => void handleGeneratePersonalPdf()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span>{creating ? 'A gerar...' : 'Gerar e abrir PDF'}</span>
            </button>
          </div>
        }
      />

      {actionError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {actionError}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar relatórios...</span>
          </div>
        ) : reports.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <FileText className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">Sem relatórios individuais</p>
            <p className="mt-1 text-xs text-slate-500">
              Escolha o mês acima e clique em &ldquo;Gerar e abrir PDF&rdquo; para visualizar e descarregar o seu extrato mensal.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {reports.map((rep) => {
              const isBusy = openingReportId === rep.id;
              return (
                <div
                  key={rep.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{rep.title}</p>
                    <p className="text-xs text-slate-500">
                      Período {rep.periodLabel} · {rep.format} ·{' '}
                      <span className="font-semibold text-emerald-700">{rep.status}</span>
                    </p>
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
                      <span>Abrir PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenReport(rep, true)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Descarregar</span>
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
        filename={pdfPreview?.filename ?? 'extrato-ponto.pdf'}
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
