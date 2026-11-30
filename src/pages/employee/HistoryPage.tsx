import { useCallback, useEffect, useState } from 'react';
import { History, Loader2, RefreshCw } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { OperationType, TimeEntryRecord } from '../../types/domain';
import {
  formatCoordinatesPT,
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTimeEntryLabel,
  formatVerificationMethodLabel,
} from '../../utils/formatters';

export function HistoryPage() {
  const { company, effectiveEmployeeUid, effectiveEmployeeName } = useAuth();
  const { language, t, tx } = useLanguage();
  const [entries, setEntries] = useState<TimeEntryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const isPendingAccount = Boolean(effectiveEmployeeUid?.startsWith('pendente-'));

  const loadHistory = useCallback(async () => {
    if (!effectiveEmployeeUid || !company?.id || effectiveEmployeeUid.startsWith('pendente-')) {
      setEntries([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'timeEntries'), where('employeeUid', '==', effectiveEmployeeUid))
      );
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter((item) => item.companyId === company.id)
        .sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));
      setEntries(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoading(false);
    }
  }, [company?.id, effectiveEmployeeUid]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const employeeDisplayName = effectiveEmployeeName || t('employee.defaultName');

  return (
    <div>
      <PageHeader
        title={t('history.title')}
        subtitle={tx(
          'Registos imutáveis de {name} (formato DD/MM/AAAA · 24h).',
          'Immutable time entries for {name} (DD/MM/YYYY · 24h format).',
          { name: employeeDisplayName }
        )}
        actions={
          <button
            type="button"
            disabled={isPendingAccount}
            onClick={() => void loadHistory()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('app.refresh')}</span>
          </button>
        }
      />

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar histórico...', 'Loading history...')}</span>
          </div>
        ) : entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <History className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">{t('history.empty')}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {entries.map((entry) => {
              const hasCoords =
                typeof entry.latitude === 'number' && typeof entry.longitude === 'number';
              return (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {formatTimeEntryLabel(entry.type, language)}
                      {entry.type === 'TRANSFERENCIA_OBRA' && entry.workplaceName ? (
                        <span className="ml-2 inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                          {entry.previousWorkplaceName ? `${entry.previousWorkplaceName} → ` : ''}
                          {entry.workplaceName}
                        </span>
                      ) : entry.workplaceName ? (
                        <span className="ml-2 text-xs font-medium text-slate-500">
                          · {entry.workplaceName}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-600 tabular-nums">
                      {formatVerificationMethodLabel(entry.verificationMethod, language)} ·{' '}
                      {formatGpsStatusLabel(
                        entry.gpsStatus,
                        entry.workplaceName,
                        entry.distanceMeters,
                        language
                      )}
                    </p>
                    {hasCoords && (
                      <p className="break-all font-mono text-[11px] text-slate-500 tabular-nums">
                        GPS: {formatCoordinatesPT(entry.latitude, entry.longitude)} (±
                        {entry.accuracyMeters ?? '—'} m)
                      </p>
                    )}
                    <p className="font-mono text-[11px] text-slate-400">
                      Hash: {entry.integrityHash.slice(0, 14)}…
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    {formatDateTimePT(entry.recordedAtIso, language)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
