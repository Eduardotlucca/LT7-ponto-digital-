import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileEdit,
  Loader2,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { collection, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';

const TimeEntryMap = lazy(() =>
  import('../../components/maps/TimeEntryMap').then((m) => ({ default: m.TimeEntryMap }))
);
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import {
  AuditLogRecord,
  OperationType,
  TimeEntryRecord,
  TimeEntryType,
  WorkplaceRecord,
  WorkplaceTransferRecord,
} from '../../types/domain';
import {
  buildGoogleMapsUrl,
  formatCoordinatesPT,
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTimeEntryLabel,
} from '../../utils/formatters';
import { getLisbonDateKey } from '../../utils/geolocation';
import { markNotifiedAndCleanupSubscriptions } from '../../utils/pushNotifications';

interface OverdueReminderItem {
  employeeUid: string;
  employeeName: string;
  scheduleName: string | null;
  startTime: string | null;
  endTime: string | null;
  missingType: 'ENTRADA' | 'SAIDA';
  subscriptionCount: number;
  alreadyNotifiedToday: boolean;
}

interface DispatchRemindersResponse {
  companyPushEnabled: boolean;
  vapidConfigured?: boolean;
  vapidKeySource?: 'env' | 'local';
  activeDeviceCount?: number;
  graceMinutes: number;
  lisbonTimeHHMM: string;
  lisbonDatePT: string;
  items: OverdueReminderItem[];
  employeesNotified: number;
  sentCount: number;
  failedCount: number;
  notifiedSubDocIds?: string[];
  expiredSubDocIds: string[];
}

export function TimeEntriesPage() {
  const { profile, company } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedEntryId = searchParams.get('entry');
  const [entries, setEntries] = useState<TimeEntryRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [transfers, setTransfers] = useState<WorkplaceTransferRecord[]>([]);
  const [correctionLogs, setCorrectionLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Filtros e seleção do mapa
  const [filterEmployeeUid, setFilterEmployeeUid] = useState('ALL');
  const [filterWorkplaceId, setFilterWorkplaceId] = useState('ALL');
  const [filterType, setFilterType] = useState<'ALL' | TimeEntryType>('ALL');
  const [filterDateKey, setFilterDateKey] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(requestedEntryId);
  const [showAllFilteredOnMap, setShowAllFilteredOnMap] = useState(false);

  // Modal de registo de correção em histórico de auditoria (mantendo registo original imutável)
  const [correctionTarget, setCorrectionTarget] = useState<TimeEntryRecord | null>(null);
  const [correctionNote, setCorrectionNote] = useState('');
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionFeedback, setCorrectionFeedback] = useState<string | null>(null);

  // Estado dos lembretes Push
  const [reminderOverview, setReminderOverview] = useState<DispatchRemindersResponse | null>(null);
  const [checkingReminders, setCheckingReminders] = useState(false);
  const [dispatchingAll, setDispatchingAll] = useState(false);
  const [dispatchingUid, setDispatchingUid] = useState<string | null>(null);
  const [reminderFeedback, setReminderFeedback] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);

  const loadOverdueReminders = useCallback(async () => {
    if (!profile?.companyId) return;
    setCheckingReminders(true);
    setReminderError(null);
    try {
      const data = await apiRequest<DispatchRemindersResponse>(
        '/api/push/dispatch-company-reminders',
        {
          method: 'POST',
          body: JSON.stringify({ companyId: profile.companyId, dryRun: true }),
        }
      );
      setReminderOverview(data);
    } catch (err) {
      setReminderError(
        err instanceof Error ? err.message : 'Não foi possível verificar marcações em falta.'
      );
    } finally {
      setCheckingReminders(false);
    }
  }, [profile?.companyId]);

  const loadEntriesAndMapData = useCallback(async () => {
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

      const [entriesSnap, workplacesSnap, transfersSnap, auditSnap] = await Promise.all([
        getDocs(query(collection(db, 'timeEntries'), scopeConstraint)),
        getDocs(query(collection(db, 'workplaces'), scopeConstraint)),
        getDocs(query(collection(db, 'workplaceTransfers'), scopeConstraint)),
        getDocs(query(collection(db, 'auditLogs'), scopeConstraint)),
      ]);

      const entryList = entriesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter((item) => item.companyId === profile.companyId)
        .sort((a, b) => b.recordedAtIso.localeCompare(a.recordedAtIso));

      const wpList = workplacesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceRecord)
        .filter((item) => item.companyId === profile.companyId)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));

      const transferList = transfersSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceTransferRecord)
        .filter((item) => item.companyId === profile.companyId)
        .sort((a, b) => b.transferredAtIso.localeCompare(a.transferredAtIso));

      const correctionList = auditSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as AuditLogRecord)
        .filter(
          (log) =>
            log.companyId === profile.companyId &&
            log.targetCollection === 'timeEntries' &&
            log.action === 'CORRECAO_PONTO_REGISTADA'
        )
        .reverse();

      setEntries(entryList);
      setWorkplaces(wpList);
      setTransfers(transferList);
      setCorrectionLogs(correctionList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadEntriesAndMapData();
    void loadOverdueReminders();
  }, [loadEntriesAndMapData, loadOverdueReminders]);

  useEffect(() => {
    if (requestedEntryId) {
      setSelectedEntryId(requestedEntryId);
    }
  }, [requestedEntryId]);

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
        // Mantém os dados carregados por getDocs caso o stream encontre erro transitório
      }
    );

    return () => unsubscribe();
  }, [profile?.companyId, profile?.role, profile?.uid]);

  const employeeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of entries) {
      if (!map.has(entry.employeeUid)) {
        map.set(entry.employeeUid, entry.employeeName);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'pt-PT'));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (filterEmployeeUid !== 'ALL' && entry.employeeUid !== filterEmployeeUid) return false;
      if (
        filterWorkplaceId !== 'ALL' &&
        entry.workplaceId !== filterWorkplaceId &&
        entry.previousWorkplaceId !== filterWorkplaceId
      ) {
        return false;
      }
      if (filterType !== 'ALL' && entry.type !== filterType) return false;
      if (filterDateKey && getLisbonDateKey(entry.recordedAtIso) !== filterDateKey) return false;
      return true;
    });
  }, [entries, filterDateKey, filterEmployeeUid, filterType, filterWorkplaceId]);

  const selectedEntry = useMemo(() => {
    const withCoords = filteredEntries.filter(
      (e) => typeof e.latitude === 'number' && typeof e.longitude === 'number'
    );
    return withCoords.find((e) => e.id === selectedEntryId) ?? withCoords[0] ?? null;
  }, [filteredEntries, selectedEntryId]);

  const handleDispatchAll = async () => {
    if (!profile?.companyId || !company) return;
    setDispatchingAll(true);
    setReminderFeedback(null);
    setReminderError(null);
    try {
      const res = await apiRequest<DispatchRemindersResponse>(
        '/api/push/dispatch-company-reminders',
        {
          method: 'POST',
          body: JSON.stringify({ companyId: profile.companyId, dryRun: false }),
        }
      );
      setReminderOverview(res);
      await markNotifiedAndCleanupSubscriptions(
        res.notifiedSubDocIds ?? [],
        res.expiredSubDocIds ?? []
      );
      if (res.sentCount > 0) {
        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          action: 'LEMBRETES_PUSH_ENVIADOS',
          targetCollection: 'pushSubscriptions',
          targetId: profile.companyId,
          summary:
            `Enviados ${res.sentCount} lembrete(s) Push para ${res.employeesNotified} colaborador(es) com marcação em falta.`.slice(
              0,
              290
            ),
          adminUids: company.adminUids,
        });
        setReminderFeedback(
          `Lembretes enviados: ${res.sentCount} notificação(ões) entregue(s) a ${res.employeesNotified} colaborador(es).`
        );
      } else {
        setReminderFeedback(
          'Nenhum novo lembrete enviado (os colaboradores em falta já foram notificados hoje ou ainda não ativaram Push na PWA).'
        );
      }
      await loadOverdueReminders();
    } catch (err) {
      setReminderError(err instanceof Error ? err.message : 'Erro ao enviar lembretes Push.');
    } finally {
      setDispatchingAll(false);
    }
  };

  const handleDispatchEmployee = async (item: OverdueReminderItem) => {
    if (!profile?.companyId || !company) return;
    setDispatchingUid(item.employeeUid);
    setReminderFeedback(null);
    setReminderError(null);
    try {
      const res = await apiRequest<DispatchRemindersResponse>(
        '/api/push/dispatch-company-reminders',
        {
          method: 'POST',
          body: JSON.stringify({
            companyId: profile.companyId,
            dryRun: false,
            targetEmployeeUid: item.employeeUid,
            reminderType: item.missingType,
          }),
        }
      );
      await markNotifiedAndCleanupSubscriptions(
        res.notifiedSubDocIds ?? [],
        res.expiredSubDocIds ?? []
      );
      if (res.sentCount > 0) {
        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          action: 'LEMBRETE_PUSH_INDIVIDUAL',
          targetCollection: 'pushSubscriptions',
          targetId: item.employeeUid,
          summary:
            `Lembrete Push de ${item.missingType === 'ENTRADA' ? 'Entrada' : 'Saída'} enviado para ${item.employeeName}.`.slice(
              0,
              290
            ),
          adminUids: company.adminUids,
        });
        setReminderFeedback(
          `Lembrete de ${item.missingType === 'ENTRADA' ? 'Entrada' : 'Saída'} enviado para ${item.employeeName} (${res.sentCount} dispositivo(s)).`
        );
      } else {
        setReminderError(
          `${item.employeeName} ainda não tem dispositivos com notificações Push ativas na PWA.`
        );
      }
      await loadOverdueReminders();
    } catch (err) {
      setReminderError(
        err instanceof Error ? err.message : 'Erro ao enviar lembrete ao colaborador.'
      );
    } finally {
      setDispatchingUid(null);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company || !correctionTarget) return;
    const cleanNote = correctionNote.trim();
    if (cleanNote.length < 5) return;

    setSavingCorrection(true);
    setCorrectionFeedback(null);
    try {
      const summary =
        `Correção anotada em ${formatTimeEntryLabel(correctionTarget.type)} de ${correctionTarget.employeeName} (${formatDateTimePT(correctionTarget.recordedAtIso)}): ${cleanNote}`.slice(
          0,
          295
        );
      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'CORRECAO_PONTO_REGISTADA',
        targetCollection: 'timeEntries',
        targetId: correctionTarget.id,
        summary,
        adminUids: company.adminUids.slice(0, 25),
      });

      setCorrectionFeedback(
        `Correção registada no histórico de auditoria para ${correctionTarget.employeeName}. O registo original permanece imutável.`
      );
      setCorrectionTarget(null);
      setCorrectionNote('');
      await loadEntriesAndMapData();
    } finally {
      setSavingCorrection(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Registos de ponto"
        subtitle="Consulta imutável de marcações da empresa com coordenadas GPS, precisão em metros e visualização em mapa."
        actions={
          <button
            type="button"
            onClick={() => {
              void loadEntriesAndMapData();
              void loadOverdueReminders();
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading || checkingReminders ? 'animate-spin' : ''}`}
            />
            <span>Atualizar</span>
          </button>
        }
      />

      {/* Painel de Lembretes Push — Marcações em falta hoje */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <BellRing className="h-5 w-5 text-indigo-300" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Lembretes Push — Marcações em falta hoje
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {reminderOverview
                  ? `${reminderOverview.lisbonDatePT} às ${reminderOverview.lisbonTimeHHMM} (Europe/Lisbon) · Tolerância: ${reminderOverview.graceMinutes} min · Web Push VAPID ${reminderOverview.vapidConfigured ? 'ativo' : 'indisponível'} (${reminderOverview.activeDeviceCount ?? 0} dispositivo(s) na empresa)`
                  : 'Verificação automática de entradas e saídas em atraso segundo o horário ou lembretes diários de cada colaborador.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checkingReminders || dispatchingAll}
              onClick={() => void loadOverdueReminders()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {checkingReminders ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Verificar em falta</span>
            </button>

            <button
              type="button"
              disabled={
                dispatchingAll ||
                checkingReminders ||
                !reminderOverview ||
                reminderOverview.items.length === 0
              }
              onClick={() => void handleDispatchAll()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {dispatchingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Enviar lembretes em falta</span>
            </button>
          </div>
        </div>

        {reminderOverview && !reminderOverview.companyPushEnabled && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Os lembretes Push automáticos estão desativados nas Configurações da empresa, mas pode
            ainda enviar lembretes manuais abaixo.
          </div>
        )}

        {reminderFeedback && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{reminderFeedback}</span>
          </div>
        )}

        {reminderError && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{reminderError}</span>
          </div>
        )}

        {checkingReminders && !reminderOverview ? (
          <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A verificar turnos e marcações de hoje...</span>
          </div>
        ) : reminderOverview && reminderOverview.items.length === 0 ? (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            Nenhum colaborador ativo com horário atribuído apresenta marcação em atraso neste
            momento.
          </p>
        ) : reminderOverview && reminderOverview.items.length > 0 ? (
          <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-semibold">Colaborador</th>
                  <th className="py-2 pr-4 font-semibold">Horário</th>
                  <th className="py-2 pr-4 font-semibold">Em falta</th>
                  <th className="py-2 pr-4 font-semibold">Dispositivos Push</th>
                  <th className="py-2 text-right font-semibold">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reminderOverview.items.map((item) => (
                  <tr key={`${item.employeeUid}-${item.missingType}`}>
                    <td className="py-2.5 pr-4 font-semibold text-slate-900">
                      {item.employeeName}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 tabular-nums">
                      {item.scheduleName
                        ? `${item.scheduleName} (${item.startTime}–${item.endTime})`
                        : '—'}
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-amber-700">
                      {item.missingType === 'ENTRADA'
                        ? 'Entrada não registada'
                        : 'Saída não registada'}
                      {item.alreadyNotifiedToday ? ' · Notificado hoje' : ''}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-700 tabular-nums">
                      {item.subscriptionCount > 0
                        ? `${item.subscriptionCount} ativo(s)`
                        : 'Sem PWA ativada'}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        disabled={
                          item.subscriptionCount === 0 ||
                          dispatchingUid === item.employeeUid ||
                          dispatchingAll
                        }
                        onClick={() => void handleDispatchEmployee(item)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {dispatchingUid === item.employeeUid ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5 text-indigo-600" />
                        )}
                        <span>Enviar lembrete</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* Filtros + Mapa GPS das marcações */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <MapPin className="h-5 w-5 text-emerald-300" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Mapa de localização GPS das marcações
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Selecione uma linha da tabela abaixo para centrar a localização exata, margem de
                precisão GPS e perímetros da empresa.
              </p>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <input
              type="checkbox"
              checked={showAllFilteredOnMap}
              onChange={(e) => setShowAllFilteredOnMap(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span>Mostrar todas as marcações filtradas</span>
          </label>
        </div>

        {/* Barra de filtros */}
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="filter-employee" className="block text-xs font-semibold text-slate-600">
              Funcionário
            </label>
            <select
              id="filter-employee"
              value={filterEmployeeUid}
              onChange={(e) => setFilterEmployeeUid(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="ALL">Todos os funcionários</option>
              {employeeOptions.map(([uid, name]) => (
                <option key={uid} value={uid}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-workplace"
              className="block text-xs font-semibold text-slate-600"
            >
              Obra / Local
            </label>
            <select
              id="filter-workplace"
              value={filterWorkplaceId}
              onChange={(e) => setFilterWorkplaceId(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="ALL">Todas as obras</option>
              {workplaces.map((wp) => (
                <option key={wp.id} value={wp.id}>
                  {wp.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-type" className="block text-xs font-semibold text-slate-600">
              Tipo de marcação
            </label>
            <select
              id="filter-type"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as 'ALL' | TimeEntryType)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="ALL">Todos os tipos</option>
              <option value="ENTRADA">Entrada</option>
              <option value="PAUSA_INICIO">Início do intervalo</option>
              <option value="PAUSA_FIM">Fim do intervalo</option>
              <option value="TRANSFERENCIA_OBRA">Transferência de obra</option>
              <option value="SAIDA">Saída</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-date" className="block text-xs font-semibold text-slate-600">
              Data (Europe/Lisbon)
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id="filter-date"
                type="date"
                value={filterDateKey}
                onChange={(e) => setFilterDateKey(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 tabular-nums outline-none focus:border-indigo-500"
              />
              {filterDateKey && (
                <button
                  type="button"
                  onClick={() => setFilterDateKey('')}
                  className="inline-flex min-h-[42px] shrink-0 items-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Limpar
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Suspense
              fallback={
                <div className="flex h-[320px] items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
                  <span>A carregar mapa...</span>
                </div>
              }
            >
              <TimeEntryMap
                entries={filteredEntries}
                selectedEntryId={selectedEntry?.id ?? null}
                workplaces={workplaces}
                showAllFiltered={showAllFilteredOnMap}
                onSelectEntry={(id) => setSelectedEntryId(id)}
              />
            </Suspense>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            {selectedEntry ? (
              <div className="space-y-3 text-xs">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Marcação selecionada
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {selectedEntry.employeeName}
                  </p>
                  <p className="font-semibold text-indigo-700">
                    {formatTimeEntryLabel(selectedEntry.type)}
                  </p>
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-500">Data e hora oficial (24h)</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {formatDateTimePT(selectedEntry.recordedAtIso)}
                  </p>
                  {selectedEntry.gpsCapturedAtIso && (
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      Captura GPS: {formatDateTimePT(selectedEntry.gpsCapturedAtIso)}
                    </p>
                  )}
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-500">Latitude e longitude</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {formatCoordinatesPT(selectedEntry.latitude, selectedEntry.longitude)}
                  </p>
                  {buildGoogleMapsUrl(selectedEntry.latitude, selectedEntry.longitude) && (
                    <a
                      href={
                        buildGoogleMapsUrl(selectedEntry.latitude, selectedEntry.longitude) ?? '#'
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Abrir no Google Maps</span>
                    </a>
                  )}
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-500">Precisão GPS e estado</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    ±{selectedEntry.accuracyMeters ?? '—'} m
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    {formatGpsStatusLabel(
                      selectedEntry.gpsStatus,
                      selectedEntry.workplaceName,
                      selectedEntry.distanceMeters
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">
                Selecione uma marcação com coordenadas GPS para consultar o detalhe no mapa.
              </div>
            )}

            <div className="mt-4 flex items-start gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                Dados isolados exclusivamente à empresa atual ({company?.name ?? profile?.companyId}
                ).
              </span>
            </div>
          </div>
        </div>
      </section>

      {correctionFeedback && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{correctionFeedback}</span>
        </div>
      )}

      {/* Tabela de registos imutáveis */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar registos de ponto...</span>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Clock className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">Sem marcações encontradas</p>
            <p className="mt-1 text-xs text-slate-500">
              Todos os registos de ponto são gravados de forma imutável com coordenadas GPS e hash
              de integridade.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Funcionário</th>
                  <th className="px-5 py-3">Tipo de marcação</th>
                  <th className="px-5 py-3">Data e Hora (24h)</th>
                  <th className="px-5 py-3">Latitude e Longitude</th>
                  <th className="px-5 py-3">Precisão GPS</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((entry) => {
                  const hasCoords =
                    typeof entry.latitude === 'number' && typeof entry.longitude === 'number';
                  const isSelected = selectedEntry?.id === entry.id;
                  return (
                    <tr
                      key={entry.id}
                      className={isSelected ? 'bg-indigo-50/50' : 'hover:bg-slate-50/60'}
                    >
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {entry.employeeName}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">
                        <p className="font-medium">
                          {formatTimeEntryLabel(entry.type)}
                          {entry.type === 'TRANSFERENCIA_OBRA' && entry.workplaceName ? (
                            <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                              {entry.previousWorkplaceName
                                ? `${entry.previousWorkplaceName} → `
                                : ''}
                              {entry.workplaceName}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatGpsStatusLabel(
                            entry.gpsStatus,
                            entry.workplaceName,
                            entry.distanceMeters
                          )}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                        <p>{formatDateTimePT(entry.recordedAtIso)}</p>
                        <p className="text-[11px] text-slate-400">
                          Hash {entry.integrityHash.slice(0, 10)}…
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                        {hasCoords
                          ? formatCoordinatesPT(entry.latitude, entry.longitude)
                          : 'Sem coordenadas'}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-800 tabular-nums">
                        {typeof entry.accuracyMeters === 'number'
                          ? `±${entry.accuracyMeters} m`
                          : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            disabled={!hasCoords}
                            onClick={() => setSelectedEntryId(entry.id)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <MapPin className="h-3.5 w-3.5 text-indigo-600" />
                            <span>Ver no mapa</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setCorrectionTarget(entry);
                              setCorrectionNote('');
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <FileEdit className="h-3.5 w-3.5 text-slate-600" />
                            <span>Registar correção</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Histórico de transferências entre obras */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">
            Histórico de transferências entre obras ({transfers.length})
          </h2>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          Registos auditáveis e imutáveis de movimentação de colaboradores entre obras durante a
          jornada.
        </p>

        {transfers.length === 0 ? (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            Sem transferências entre obras registadas até ao momento.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto border-t border-slate-100 pt-2">
            <table className="w-full text-left text-xs">
              <thead className="font-semibold text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Data / Hora</th>
                  <th className="py-2 pr-4">Funcionário</th>
                  <th className="py-2 pr-4">Obra origem → Obra destino</th>
                  <th className="py-2">Precisão GPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transfers.slice(0, 25).map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-2.5 pr-4 font-mono text-slate-600 tabular-nums">
                      {formatDateTimePT(tr.transferredAtIso)}
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-slate-900">{tr.employeeName}</td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {tr.fromWorkplaceName || 'Obra anterior'} →{' '}
                      <strong className="text-indigo-700">{tr.toWorkplaceName}</strong>
                    </td>
                    <td className="py-2.5 font-mono text-slate-600 tabular-nums">
                      {typeof tr.accuracyMeters === 'number' ? `±${tr.accuracyMeters} m` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Histórico de correções registadas em auditoria (sem alterar o registo original) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-sm font-bold text-slate-900">
          Histórico de correções administrativas (Auditoria imutável)
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          As marcações originais permanecem inalteradas. Qualquer retificação administrativa é
          registada em trilha de auditoria.
        </p>

        {correctionLogs.length === 0 ? (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            Sem correções registadas até ao momento.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
            {correctionLogs.slice(0, 10).map((log) => (
              <li key={log.id} className="py-3 text-xs text-slate-700">
                <p className="font-medium text-slate-900">{log.summary}</p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                  Registo original: {log.targetId}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Modal de registo de correção em histórico de auditoria */}
      {correctionTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Registar correção em auditoria</h3>
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                aria-label="Fechar"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCorrection} className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <p className="font-bold text-slate-900">{correctionTarget.employeeName}</p>
                <p className="mt-0.5">
                  {formatTimeEntryLabel(correctionTarget.type)} ·{' '}
                  {formatDateTimePT(correctionTarget.recordedAtIso)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  O registo original continuará preservado e imutável no Firestore.
                </p>
              </div>

              <div>
                <label
                  htmlFor="correction-note"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Justificação e detalhe da correção
                </label>
                <textarea
                  id="correction-note"
                  required
                  minLength={5}
                  maxLength={180}
                  rows={3}
                  value={correctionNote}
                  onChange={(e) => setCorrectionNote(e.target.value)}
                  placeholder="Ex.: Horário ajustado no espelho mensal para 09:00 por esquecimento justificado."
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectionTarget(null)}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCorrection || correctionNote.trim().length < 5}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingCorrection && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Guardar em auditoria</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
