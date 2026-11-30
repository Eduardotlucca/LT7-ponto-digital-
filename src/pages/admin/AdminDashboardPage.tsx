import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  RefreshCw,
  Users,
} from 'lucide-react';
import { collection, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import {
  EmployeeRecord,
  OccurrenceRecord,
  OperationType,
  TimeEntryRecord,
  WorkplaceRecord,
} from '../../types/domain';
import {
  buildGoogleMapsUrl,
  formatCoordinatesPT,
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTimeEntryLabel,
} from '../../utils/formatters';

export function AdminDashboardPage() {
  const { profile, company } = useAuth();
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [entries, setEntries] = useState<TimeEntryRecord[]>([]);
  const [occurrences, setOccurrences] = useState<OccurrenceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    if (!profile?.companyId || !profile.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const cid = profile.companyId;
      const scopeConstraint =
        profile.role === 'SUPERADMIN'
          ? where('companyId', '==', cid)
          : where('adminUids', 'array-contains', profile.uid);

      const [empSnap, wpSnap, entriesSnap, occSnap] = await Promise.all([
        getDocs(query(collection(db, 'employees'), scopeConstraint)),
        getDocs(query(collection(db, 'workplaces'), scopeConstraint)),
        getDocs(query(collection(db, 'timeEntries'), scopeConstraint)),
        getDocs(query(collection(db, 'occurrences'), scopeConstraint)),
      ]);

      setEmployees(
        empSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
          .filter((item) => item.companyId === cid)
      );
      setWorkplaces(
        wpSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceRecord)
          .filter((item) => item.companyId === cid)
      );
      const loadedEntries = entriesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter((item) => item.companyId === cid);
      loadedEntries.sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));
      setEntries(loadedEntries);
      setOccurrences(
        occSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as OccurrenceRecord)
          .filter((item) => item.companyId === cid)
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin-dashboard');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!profile?.companyId || !profile.uid) return;
    const cid = profile.companyId;
    const scopeConstraint =
      profile.role === 'SUPERADMIN'
        ? where('companyId', '==', cid)
        : where('adminUids', 'array-contains', profile.uid);

    const unsubscribe = onSnapshot(
      query(collection(db, 'timeEntries'), scopeConstraint),
      (snapshot) => {
        const liveEntries = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
          .filter((item) => item.companyId === cid)
          .sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));
        setEntries(liveEntries);
      },
      () => {
        // O carregamento inicial por loadOverview mantém o fallback caso ocorra erro transitório
      }
    );

    return () => unsubscribe();
  }, [profile?.companyId, profile?.role, profile?.uid]);

  const activeEmployees = employees.filter((e) => e.status === 'ATIVO').length;
  const pendingOccurrences = occurrences.filter((o) => o.status === 'PENDENTE').length;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={`${company?.name ?? 'Empresa'} · Ambiente isolado multiempresa (Europe/Lisbon)`}
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <Link
              to="/admin/funcionarios"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Gerir funcionários
            </Link>
          </>
        }
      />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>A carregar indicadores da empresa...</span>
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Funcionários ativos</span>
                <Users className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {activeEmployees}
              </p>
              <p className="mt-1 text-xs text-slate-500">{employees.length} registados no total</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Obras e locais</span>
                <MapPin className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {workplaces.length}
              </p>
              <p className="mt-1 text-xs text-slate-500">Perímetros GPS configuráveis</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Registos de ponto</span>
                <Clock className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {entries.length}
              </p>
              <p className="mt-1 text-xs text-slate-500">Marcações imutáveis</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold">Ocorrências pendentes</span>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {pendingOccurrences}
              </p>
              <p className="mt-1 text-xs text-slate-500">A aguardar validação</p>
            </div>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">Últimos registos de ponto</h2>
              <Link
                to="/admin/registos"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                Ver histórico completo
              </Link>
            </div>
            {entries.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-700">
                  Ainda não existem marcações registadas nesta empresa.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  As marcações efetuadas pelos colaboradores na PWA aparecerão aqui em tempo real.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-6 py-3">Funcionário</th>
                      <th className="px-6 py-3">Tipo</th>
                      <th className="px-6 py-3">Data e Hora (24h)</th>
                      <th className="px-6 py-3">Localização GPS</th>
                      <th className="px-6 py-3 text-right">Mapa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {entries.slice(0, 6).map((entry) => {
                      const hasCoords =
                        typeof entry.latitude === 'number' && typeof entry.longitude === 'number';
                      const googleMapsUrl = buildGoogleMapsUrl(entry.latitude, entry.longitude);
                      return (
                        <tr key={entry.id}>
                          <td className="px-6 py-3.5 font-semibold text-slate-900">
                            {entry.employeeName}
                          </td>
                          <td className="px-6 py-3.5 text-slate-700">
                            {formatTimeEntryLabel(entry.type)}
                          </td>
                          <td className="px-6 py-3.5 font-mono text-xs text-slate-600 tabular-nums">
                            {formatDateTimePT(entry.recordedAtIso)}
                          </td>
                          <td className="px-6 py-3.5 text-xs text-slate-600 tabular-nums">
                            <p className="font-medium text-slate-800">
                              {formatGpsStatusLabel(
                                entry.gpsStatus,
                                entry.workplaceName,
                                entry.distanceMeters
                              )}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {hasCoords
                                ? `${formatCoordinatesPT(entry.latitude, entry.longitude)}${typeof entry.accuracyMeters === 'number' ? ` · ±${entry.accuracyMeters} m` : ''}`
                                : 'Sem coordenadas GPS'}
                            </p>
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            {hasCoords ? (
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                <Link
                                  to={`/admin/registos?entry=${encodeURIComponent(entry.id)}`}
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <MapPin className="h-3.5 w-3.5 text-indigo-600" />
                                  <span>Ver no mapa</span>
                                </Link>
                                {googleMapsUrl && (
                                  <a
                                    href={googleMapsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    <ExternalLink className="h-3 w-3 text-slate-500" />
                                    <span>Maps</span>
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Lembretes Push PWA por esquecimento de ponto
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {company?.pushRemindersEnabled === false
                  ? 'Lembretes automáticos desativados nas configurações da empresa.'
                  : `Lembretes automáticos ativos após ${company?.reminderGraceMinutes ?? 15} minutos de atraso (horário Europe/Lisbon).`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/admin/registos"
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Verificar marcações em falta
              </Link>
              <Link
                to="/admin/configuracoes"
                className="inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Configurar lembretes
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
