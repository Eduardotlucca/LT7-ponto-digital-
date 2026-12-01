import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileEdit,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { collection, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import {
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

const TimeEntryMap = lazy(() =>
  import('../../components/maps/TimeEntryMap').then((m) => ({ default: m.TimeEntryMap }))
);

export function TimeEntriesPage() {
  const { profile, company } = useAuth();
  const { language, t, tx } = useLanguage();
  const [searchParams] = useSearchParams();
  const requestedEntryId = searchParams.get('entry');
  const [entries, setEntries] = useState<TimeEntryRecord[]>([]);
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [transfers, setTransfers] = useState<WorkplaceTransferRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterEmployeeUid, setFilterEmployeeUid] = useState('ALL');
  const [filterWorkplaceId, setFilterWorkplaceId] = useState('ALL');
  const [filterType, setFilterType] = useState<'ALL' | TimeEntryType>('ALL');
  const [filterDateKey, setFilterDateKey] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(requestedEntryId);
  const [showAllFilteredOnMap, setShowAllFilteredOnMap] = useState(false);

  const [correctionTarget, setCorrectionTarget] = useState<TimeEntryRecord | null>(null);
  const [correctionNote, setCorrectionNote] = useState('');
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionFeedback, setCorrectionFeedback] = useState<string | null>(null);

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

      const [entriesSnap, workplacesSnap, transfersSnap] = await Promise.all([
        getDocs(query(collection(db, 'timeEntries'), scopeConstraint)),
        getDocs(query(collection(db, 'workplaces'), scopeConstraint)),
        getDocs(query(collection(db, 'workplaceTransfers'), scopeConstraint)),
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

      setEntries(entryList);
      setWorkplaces(wpList);
      setTransfers(transferList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadEntriesAndMapData();
  }, [loadEntriesAndMapData]);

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
      () => undefined
    );

    return () => unsubscribe();
  }, [profile?.companyId, profile?.role, profile?.uid]);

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
        tx(
          `Correção registada em auditoria para ${correctionTarget.employeeName}. O registo original permanece imutável.`,
          `Correction note logged for ${correctionTarget.employeeName}. The original entry remains immutable.`
        )
      );
      setCorrectionTarget(null);
      setCorrectionNote('');
    } finally {
      setSavingCorrection(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.admin.entries')}
        subtitle={tx(
          'Consulta imutável de marcações da empresa com coordenadas GPS, precisão em metros e visualização em mapa.',
          'Immutable view of company time entries with GPS coordinates, accuracy in meters, and map visualization.'
        )}
        actions={
          <button
            type="button"
            onClick={() => void loadEntriesAndMapData()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('app.refresh')}</span>
          </button>
        }
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <MapPin className="h-5 w-5 text-emerald-300" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {tx('Mapa de localização GPS das marcações', 'GPS location map for time entries')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {tx(
                  'Selecione uma linha da tabela abaixo para centrar a localização exata, margem de precisão GPS e perímetros da empresa.',
                  'Select a row below to center the exact location, GPS accuracy margin, and company perimeters.'
                )}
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
            <span>{tx('Mostrar todas as marcações filtradas', 'Show all filtered entries')}</span>
          </label>
        </div>

        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="filter-employee" className="block text-xs font-semibold text-slate-600">
              {tx('Funcionário', 'Employee')}
            </label>
            <select
              id="filter-employee"
              value={filterEmployeeUid}
              onChange={(e) => setFilterEmployeeUid(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="ALL">{tx('Todos os funcionários', 'All employees')}</option>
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
              {tx('Obra / Local', 'Site / Workplace')}
            </label>
            <select
              id="filter-workplace"
              value={filterWorkplaceId}
              onChange={(e) => setFilterWorkplaceId(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="ALL">{tx('Todas as obras', 'All sites')}</option>
              {workplaces.map((wp) => (
                <option key={wp.id} value={wp.id}>
                  {wp.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-type" className="block text-xs font-semibold text-slate-600">
              {tx('Tipo de marcação', 'Entry type')}
            </label>
            <select
              id="filter-type"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as 'ALL' | TimeEntryType)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="ALL">{tx('Todos os tipos', 'All types')}</option>
              <option value="ENTRADA">{t('punch.type.ENTRADA')}</option>
              <option value="PAUSA_INICIO">{t('punch.type.PAUSA_INICIO')}</option>
              <option value="PAUSA_FIM">{t('punch.type.PAUSA_FIM')}</option>
              <option value="TRANSFERENCIA_OBRA">{t('punch.type.TRANSFERENCIA_OBRA')}</option>
              <option value="SAIDA">{t('punch.type.SAIDA')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-date" className="block text-xs font-semibold text-slate-600">
              {tx('Data (Europe/Lisbon)', 'Date (Europe/Lisbon)')}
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
                  {t('app.clear')}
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
                  <span>{tx('A carregar mapa...', 'Loading map...')}</span>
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
                    {tx('Marcação selecionada', 'Selected entry')}
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {selectedEntry.employeeName}
                  </p>
                  <p className="font-semibold text-indigo-700">
                    {formatTimeEntryLabel(selectedEntry.type, language)}
                  </p>
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-500">
                    {tx('Data e hora oficial (24h)', 'Official date & time (24h)')}
                  </p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {formatDateTimePT(selectedEntry.recordedAtIso, language)}
                  </p>
                  {selectedEntry.gpsCapturedAtIso && (
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {tx('Captura GPS:', 'GPS capture:')}{' '}
                      {formatDateTimePT(selectedEntry.gpsCapturedAtIso, language)}
                    </p>
                  )}
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-500">
                    {tx('Latitude e longitude', 'Latitude & longitude')}
                  </p>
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
                      <span>{tx('Abrir no Google Maps', 'Open in Google Maps')}</span>
                    </a>
                  )}
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-500">
                    {tx('Precisão GPS e estado', 'GPS accuracy & status')}
                  </p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    ±{selectedEntry.accuracyMeters ?? '—'} m
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    {formatGpsStatusLabel(
                      selectedEntry.gpsStatus,
                      selectedEntry.workplaceName,
                      selectedEntry.distanceMeters,
                      language
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">
                {tx(
                  'Selecione uma marcação com coordenadas GPS para consultar o detalhe no mapa.',
                  'Select an entry with GPS coordinates to view details on the map.'
                )}
              </div>
            )}

            <div className="mt-4 flex items-start gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                {tx(
                  `Dados isolados exclusivamente à empresa atual (${company?.name ?? profile?.companyId}).`,
                  `Data isolated strictly to the current company (${company?.name ?? profile?.companyId}).`
                )}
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

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar registos de ponto...', 'Loading time entries...')}</span>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Clock className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem marcações encontradas', 'No entries found')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'Todos os registos de ponto são gravados de forma imutável com hash de integridade e geolocalização informativa.',
                'All time entries are stored immutably with an integrity hash and informational geolocation.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Funcionário', 'Employee')}</th>
                  <th className="px-5 py-3">{tx('Tipo de marcação', 'Entry type')}</th>
                  <th className="px-5 py-3">{tx('Data e Hora (24h)', 'Date & Time (24h)')}</th>
                  <th className="px-5 py-3">
                    {tx('Latitude e Longitude', 'Latitude & Longitude')}
                  </th>
                  <th className="px-5 py-3">{tx('Precisão GPS', 'GPS Accuracy')}</th>
                  <th className="px-5 py-3 text-right">{tx('Ações', 'Actions')}</th>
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
                          {formatTimeEntryLabel(entry.type, language)}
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
                            entry.distanceMeters,
                            language
                          )}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                        <p>{formatDateTimePT(entry.recordedAtIso, language)}</p>
                        <p className="text-[11px] text-slate-400">
                          Hash {entry.integrityHash.slice(0, 10)}…
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                        {hasCoords
                          ? formatCoordinatesPT(entry.latitude, entry.longitude)
                          : tx('Sem coordenadas', 'No coordinates')}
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
                            <span>{tx('Ver no mapa', 'View on map')}</span>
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
                            <span>{tx('Anotar correção', 'Note correction')}</span>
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

      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">
            {tx(
              `Histórico de transferências entre obras (${transfers.length})`,
              `Site transfer history (${transfers.length})`
            )}
          </h2>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          {tx(
            'Registos auditáveis e imutáveis de movimentação de colaboradores entre obras durante a jornada.',
            'Audit-safe immutable records of employee transfers between sites during shifts.'
          )}
        </p>

        {transfers.length === 0 ? (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            {tx(
              'Sem transferências entre obras registadas até ao momento.',
              'No site transfers recorded so far.'
            )}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto border-t border-slate-100 pt-2">
            <table className="w-full text-left text-xs">
              <thead className="font-semibold text-slate-500">
                <tr>
                  <th className="py-2 pr-4">{tx('Data / Hora', 'Date / Time')}</th>
                  <th className="py-2 pr-4">{tx('Funcionário', 'Employee')}</th>
                  <th className="py-2 pr-4">
                    {tx('Obra origem → Obra destino', 'From → To site')}
                  </th>
                  <th className="py-2">{tx('Precisão GPS', 'GPS Accuracy')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transfers.slice(0, 25).map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-2.5 pr-4 font-mono text-slate-600 tabular-nums">
                      {formatDateTimePT(tr.transferredAtIso, language)}
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-slate-900">{tr.employeeName}</td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {tr.fromWorkplaceName || tx('Obra anterior', 'Previous site')} →{' '}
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

      {correctionTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {tx('Registar anotação de correção', 'Record correction note')}
              </h3>
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                aria-label={t('app.close')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCorrection} className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <p className="font-bold text-slate-900">{correctionTarget.employeeName}</p>
                <p className="mt-0.5">
                  {formatTimeEntryLabel(correctionTarget.type, language)} ·{' '}
                  {formatDateTimePT(correctionTarget.recordedAtIso, language)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {tx(
                    'O registo original continuará preservado e imutável no Firestore.',
                    'The original record remains preserved and immutable in Firestore.'
                  )}
                </p>
              </div>

              <div>
                <label
                  htmlFor="correction-note"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {tx('Justificação e detalhe da correção', 'Justification and correction detail')}
                </label>
                <textarea
                  id="correction-note"
                  required
                  minLength={5}
                  maxLength={180}
                  rows={3}
                  value={correctionNote}
                  onChange={(e) => setCorrectionNote(e.target.value)}
                  placeholder={tx(
                    'Ex.: Horário ajustado no espelho mensal para 09:00 por esquecimento justificado.',
                    'e.g., Time adjusted on monthly timesheet to 09:00 due to justified omission.'
                  )}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectionTarget(null)}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {t('app.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingCorrection || correctionNote.trim().length < 5}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingCorrection && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{t('app.save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
