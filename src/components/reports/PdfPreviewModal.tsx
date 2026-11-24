import { useRef } from 'react';
import { Download, FileText, Printer, X } from 'lucide-react';
import { formatCurrencyEUR } from '../../utils/formatters';
import { formatMinutesAsHoursPT, MonthlyReportData } from '../../utils/monthlyReport';

interface PdfPreviewModalProps {
  isOpen: boolean;
  title: string;
  periodLabel: string;
  filename: string;
  blobUrl: string | null;
  summary: MonthlyReportData | null;
  onClose: () => void;
}

export function PdfPreviewModal({
  isOpen,
  title,
  periodLabel,
  filename,
  blobUrl,
  summary,
  onClose,
}: PdfPreviewModalProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  if (!isOpen || !blobUrl) return null;

  const handlePrint = () => {
    try {
      iframeRef.current?.contentWindow?.focus();
      iframeRef.current?.contentWindow?.print();
    } catch {
      // Ignorar se o visualizador do navegador bloquear acesso programático à impressão no iframe
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900">{title}</h2>
              <p className="text-xs text-slate-500">
                Período {periodLabel} · Ficheiro {filename}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Imprimir</span>
            </button>
            <a
              href={blobUrl}
              download={filename}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Descarregar PDF</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar pré-visualização PDF"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {summary && (
          <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Horas normais</p>
                <p className="text-sm font-bold text-slate-900 tabular-nums">
                  {formatMinutesAsHoursPT(summary.totalNormalMinutes)} ·{' '}
                  {formatCurrencyEUR(summary.totalNormalPayEur)}
                </p>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  Taxa: {formatCurrencyEUR(summary.normalHourlyRateEur)}/h
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">Horas extras</p>
                <p className="text-sm font-bold text-amber-700 tabular-nums">
                  {formatMinutesAsHoursPT(summary.totalOvertimeMinutes)} ·{' '}
                  {formatCurrencyEUR(summary.totalOvertimePayEur)}
                </p>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  Taxa: {formatCurrencyEUR(summary.overtimeHourlyRateEur)}/h
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">Jornada e pausas</p>
                <p className="text-sm font-bold text-slate-900 tabular-nums">
                  {formatMinutesAsHoursPT(summary.totalWorkedMinutes)} ({summary.totalDaysCount}{' '}
                  dia(s))
                </p>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  Pausas: {formatMinutesAsHoursPT(summary.totalPausedMinutes ?? 0)} ·{' '}
                  {summary.employeeSummaries.length} colab. · {summary.workplaceSummaries.length}{' '}
                  obra(s)
                  {summary.totalTransfersCount > 0
                    ? ` · ${summary.totalTransfersCount} transf.`
                    : ''}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">Total apurado</p>
                <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                  {formatCurrencyEUR(summary.totalPayEur)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {summary.validation?.validatedByServer
                    ? 'Validado no servidor (registos imutáveis)'
                    : 'Apuramento Europe/Lisbon'}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-hidden bg-slate-100 p-3 sm:p-4">
          <iframe
            ref={iframeRef}
            src={blobUrl}
            title={title}
            className="h-[58vh] w-full rounded-xl border border-slate-200 bg-white sm:h-[62vh]"
          />
          <p className="mt-2 text-center text-[11px] text-slate-500">
            Se o seu navegador ou telemóvel não exibir PDFs embutidos, clique em &ldquo;Descarregar
            PDF&rdquo; para abrir o documento diretamente.
          </p>
        </div>
      </div>
    </div>
  );
}
