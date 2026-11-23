import { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { OperationType, TimesheetRecord } from '../../types/domain';

export function TimesheetsPage() {
  const { profile } = useAuth();
  const [timesheets, setTimesheets] = useState<TimesheetRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadTimesheets = useCallback(async () => {
    if (!profile?.companyId) return;
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'timesheets'), where('companyId', '==', profile.companyId))
      );
      setTimesheets(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as TimesheetRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timesheets');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId]);

  useEffect(() => {
    void loadTimesheets();
  }, [loadTimesheets]);

  return (
    <div>
      <PageHeader
        title="Espelhos de ponto"
        subtitle="Estrutura mensal preparada para consolidação de horas, fecho de período e assinatura."
      />

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar espelhos de ponto...</span>
          </div>
        ) : timesheets.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <FileSpreadsheet className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Estrutura de espelhos de ponto preparada
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Os cálculos definitivos de jornada mensal e geração de espelhos fechados serão
              ativados no módulo seguinte sobre os registos imutáveis em <code className="font-mono">timeEntries</code>.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Funcionário</th>
                  <th className="px-5 py-3">Período</th>
                  <th className="px-5 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {timesheets.map((ts) => (
                  <tr key={ts.id}>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">
                      {ts.employeeName}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{ts.periodLabel}</td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-indigo-700">
                      {ts.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
