import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Fingerprint, Loader2 } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { LisbonClock } from '../../components/common/LisbonClock';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { OperationType, TimeEntryRecord } from '../../types/domain';
import {
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTimeEntryLabel,
} from '../../utils/formatters';

export function EmployeeHomePage() {
  const { profile, company } = useAuth();
  const [recentEntries, setRecentEntries] = useState<TimeEntryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadRecent = useCallback(async () => {
    if (!profile?.uid) return;
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'timeEntries'), where('employeeUid', '==', profile.uid))
      );
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord);
      list.sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));
      setRecentEntries(list.slice(0, 5));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoading(false);
    }
  }, [profile?.uid]);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
        <p className="text-xs font-semibold text-indigo-600">
          {company?.name ?? 'Portal do Funcionário'} · Europe/Lisbon
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
          Olá, {profile?.fullName}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Registe as suas entradas, pausas e saídas de forma rápida e auditável.
        </p>

        <div className="my-6 rounded-2xl border border-slate-100 bg-slate-50/70 py-6">
          <LisbonClock large />
        </div>

        <Link
          to="/app/bater-ponto"
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
        >
          <Fingerprint className="h-5 w-5" />
          <span>Ir para Bater ponto</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">Últimas marcações</h2>
          <Link
            to="/app/historico"
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            Ver histórico
          </Link>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar marcações...</span>
          </div>
        ) : recentEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <Clock className="h-7 w-7 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              Ainda não efetuou nenhuma marcação.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {recentEntries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {formatTimeEntryLabel(entry.type)}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {entry.source} ·{' '}
                    {formatGpsStatusLabel(
                      entry.gpsStatus,
                      entry.workplaceName,
                      entry.distanceMeters
                    )}
                  </p>
                </div>
                <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                  {formatDateTimePT(entry.recordedAtIso)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
