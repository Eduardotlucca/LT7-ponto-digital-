import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Crosshair,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { LisbonClock } from '../../components/common/LisbonClock';
import { PageHeader } from '../../components/common/PageHeader';
import { Circular3DPunchButtons } from '../../components/punch/Circular3DPunchButtons';
import { PushNotificationsPanel } from '../../components/pwa/PushNotificationsPanel';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError, apiRequest } from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import {
  GeofenceStatus,
  GpsStatus,
  OperationType,
  TimeEntryRecord,
  TimeEntryType,
  WorkplaceRecord,
} from '../../types/domain';
import {
  formatCoordinatesPT,
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTime24PT,
  formatTimeEntryLabel,
} from '../../utils/formatters';
import {
  GpsCaptureResult,
  MAX_ALLOWED_GPS_ACCURACY_METERS,
  captureCurrentGpsPosition,
  evaluateGeofenceLocally,
  getAllowedNextEntryTypes,
  getLisbonDateKey,
  getSequenceGuidanceLabel,
  isGpsAccuracyAcceptable,
} from '../../utils/geolocation';
import {
  ReminderSyncStatus,
  syncEmployeeReminderState,
} from '../../utils/pushNotifications';

interface PreparedTimeEntryResponse {
  companyId: string;
  employeeUid: string;
  type: TimeEntryType;
  source: 'PWA' | 'PAINEL';
  recordedAtIso: string;
  gpsCapturedAtIso: string | null;
  timezone: 'Europe/Lisbon';
  gpsStatus: GpsStatus;
  geofenceStatus: GeofenceStatus;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  workplaceId: string | null;
  workplaceName: string | null;
  distanceMeters: number | null;
  geofenceRadiusMeters: number | null;
  integrityHash: string;
}

function generateClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function ClockInPage() {
  const { profile, company, employeeRecord } = useAuth();

  // Estado da jornada do dia (sequência lógica e anti-duplicação)
  const [todayEntries, setTodayEntries] = useState<TimeEntryRecord[]>([]);
  const [loadingToday, setLoadingToday] = useState(true);

  // Estado dos locais autorizados (geofencing)
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [loadingWorkplaces, setLoadingWorkplaces] = useState(true);

  // Pré-verificação pontual de localização GPS na página (sem rastreamento contínuo)
  const [checkingPreviewGps, setCheckingPreviewGps] = useState(false);
  const [previewGps, setPreviewGps] = useState<GpsCaptureResult | null>(null);
  const [previewGpsError, setPreviewGpsError] = useState<string | null>(null);

  // Estado do fluxo de captura GPS + confirmação antes de enviar
  const [pendingType, setPendingType] = useState<TimeEntryType | null>(null);
  const [capturingGps, setCapturingGps] = useState(false);
  const [capturedGps, setCapturedGps] = useState<GpsCaptureResult | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);

  const [pushReminderStatus, setPushReminderStatus] = useState<ReminderSyncStatus | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [lastSuccess, setLastSuccess] = useState<{
    label: string;
    recordedAtIso: string;
    gpsCapturedAtIso: string | null;
    hash: string;
    gpsStatus: GpsStatus;
    workplaceName: string | null;
    distanceMeters: number | null;
    latitude: number | null;
    longitude: number | null;
    accuracyMeters: number | null;
  } | null>(null);

  // Exigir sempre precisão estritamente inferior a 30 metros (< 30 m)
  const maxAccuracyMeters = Math.min(
    company?.maxGpsAccuracyMeters ?? MAX_ALLOWED_GPS_ACCURACY_METERS,
    MAX_ALLOWED_GPS_ACCURACY_METERS
  );
  const geofenceRequired = Boolean(company?.requireGpsOnClock || employeeRecord?.workplaceId);

  const loadTodayEntries = useCallback(async () => {
    if (!profile?.uid || !profile.companyId) {
      setTodayEntries([]);
      setLoadingToday(false);
      return;
    }

    setLoadingToday(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'timeEntries'), where('employeeUid', '==', profile.uid))
      );
      const todayKey = getLisbonDateKey();
      const entries = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter(
          (item) =>
            item.companyId === profile.companyId &&
            getLisbonDateKey(item.recordedAtIso) === todayKey
        )
        .sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso));

      setTodayEntries(entries);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoadingToday(false);
    }
  }, [profile?.companyId, profile?.uid]);

  const loadAuthorizedWorkplaces = useCallback(async () => {
    if (!company) {
      setWorkplaces([]);
      setLoadingWorkplaces(false);
      return;
    }

    setLoadingWorkplaces(true);
    try {
      const ids = Array.from(
        new Set([
          ...(employeeRecord?.workplaceId ? [employeeRecord.workplaceId] : []),
          ...(company.workplaceIds ?? []),
        ])
      ).filter(Boolean);

      if (ids.length === 0) {
        setWorkplaces([]);
        return;
      }

      const docs = await Promise.all(
        ids.map(async (id) => {
          try {
            const snap = await getDoc(doc(db, 'workplaces', id));
            if (!snap.exists()) return null;
            return { id: snap.id, ...snap.data() } as WorkplaceRecord;
          } catch {
            return null;
          }
        })
      );

      setWorkplaces(docs.filter((item): item is WorkplaceRecord => Boolean(item)));
    } finally {
      setLoadingWorkplaces(false);
    }
  }, [company, employeeRecord?.workplaceId]);

  useEffect(() => {
    void loadTodayEntries();
  }, [loadTodayEntries]);

  useEffect(() => {
    void loadAuthorizedWorkplaces();
  }, [loadAuthorizedWorkplaces]);

  const lastTodayEntry = todayEntries.length > 0 ? todayEntries[todayEntries.length - 1] : null;
  const allowedNextTypes = useMemo(
    () => (loadingToday || !company ? [] : getAllowedNextEntryTypes(lastTodayEntry?.type ?? null)),
    [company, lastTodayEntry?.type, loadingToday]
  );

  const previewGeofenceEval = useMemo(() => {
    if (!previewGps) return null;
    return evaluateGeofenceLocally(
      previewGps,
      workplaces,
      employeeRecord?.workplaceId,
      maxAccuracyMeters
    );
  }, [employeeRecord?.workplaceId, maxAccuracyMeters, previewGps, workplaces]);

  const localGeofenceEval = useMemo(() => {
    if (!capturedGps) return null;
    return evaluateGeofenceLocally(
      capturedGps,
      workplaces,
      employeeRecord?.workplaceId,
      maxAccuracyMeters
    );
  }, [capturedGps, employeeRecord?.workplaceId, maxAccuracyMeters, workplaces]);

  const handleCheckPreviewGps = useCallback(async () => {
    setCheckingPreviewGps(true);
    setPreviewGpsError(null);
    try {
      const pos = await captureCurrentGpsPosition(15000);
      setPreviewGps(pos);
    } catch (err) {
      setPreviewGps(null);
      setPreviewGpsError(
        err instanceof Error
          ? err.message
          : 'Não foi possível obter a localização GPS do dispositivo.'
      );
    } finally {
      setCheckingPreviewGps(false);
    }
  }, []);

  const triggerGpsCapture = useCallback(async () => {
    setCapturingGps(true);
    setGpsError(null);
    setCapturedGps(null);

    try {
      const pos = await captureCurrentGpsPosition(15000);
      setCapturedGps(pos);
      setPreviewGps(pos);
      setPreviewGpsError(null);
    } catch (err) {
      setGpsError(
        err instanceof Error
          ? err.message
          : 'Não foi possível obter a localização GPS do dispositivo.'
      );
    } finally {
      setCapturingGps(false);
    }
  }, []);

  const handleSelectPunchAction = (type: TimeEntryType) => {
    if (!company || !allowedNextTypes.includes(type) || confirmingSubmit || pendingType !== null) {
      return;
    }
    setErrorMessage(null);
    setPendingType(type);
    void triggerGpsCapture();
  };

  const handleCancelConfirmation = () => {
    if (confirmingSubmit) return;
    setPendingType(null);
    setCapturedGps(null);
    setGpsError(null);
  };

  const isLowAccuracy =
    capturedGps !== null &&
    !isGpsAccuracyAcceptable(capturedGps.accuracyMeters, maxAccuracyMeters);

  const isBlockedOutsideGeofence =
    capturedGps !== null &&
    !isLowAccuracy &&
    geofenceRequired &&
    !loadingWorkplaces &&
    localGeofenceEval !== null &&
    !localGeofenceEval.authorized;

  const canConfirmAndSend =
    pendingType !== null &&
    capturedGps !== null &&
    !capturingGps &&
    !gpsError &&
    !isLowAccuracy &&
    !isBlockedOutsideGeofence &&
    !confirmingSubmit;

  const handleConfirmSend = async () => {
    if (!profile?.companyId || !company || !pendingType || !capturedGps || !canConfirmAndSend) {
      return;
    }

    setConfirmingSubmit(true);
    setErrorMessage(null);

    const requestId = generateClientRequestId();

    try {
      const prepared = await apiRequest<PreparedTimeEntryResponse>('/api/time-entries/prepare', {
        method: 'POST',
        body: JSON.stringify({
          companyId: profile.companyId,
          type: pendingType,
          source: 'PWA',
          clientRequestId: requestId,
          gps: {
            latitude: capturedGps.latitude,
            longitude: capturedGps.longitude,
            accuracyMeters: capturedGps.accuracyMeters,
            capturedAtIso: capturedGps.capturedAtIso,
          },
        }),
      });

      const newEntryPayload = {
        companyId: prepared.companyId,
        employeeUid: profile.uid,
        employeeName: profile.fullName,
        type: prepared.type,
        recordedAtIso: prepared.recordedAtIso,
        gpsCapturedAtIso: prepared.gpsCapturedAtIso ?? capturedGps.capturedAtIso,
        timezone: prepared.timezone,
        source: prepared.source,
        gpsStatus: prepared.gpsStatus,
        geofenceStatus: prepared.geofenceStatus,
        latitude: prepared.latitude,
        longitude: prepared.longitude,
        accuracyMeters: prepared.accuracyMeters,
        workplaceId: prepared.workplaceId,
        workplaceName: prepared.workplaceName,
        distanceMeters: prepared.distanceMeters,
        geofenceRadiusMeters: prepared.geofenceRadiusMeters,
        verificationMethod: 'SESSAO_PADRAO' as const,
        biometricCredentialId: null,
        biometricVerifiedAtIso: null,
        integrityHash: prepared.integrityHash,
        adminUids: company.adminUids,
      };

      let docId = '';
      try {
        const ref = await addDoc(collection(db, 'timeEntries'), {
          ...newEntryPayload,
          createdAt: serverTimestamp(),
        });
        docId = ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'timeEntries');
      }

      const gpsAuditSuffix =
        prepared.gpsStatus === 'VALIDADO_PERIMETRO' && prepared.workplaceName
          ? ` Local: ${prepared.workplaceName} (${prepared.distanceMeters ?? 0} m, ±${prepared.accuracyMeters ?? 0} m).`
          : ` GPS: ${formatCoordinatesPT(prepared.latitude, prepared.longitude)} (±${prepared.accuracyMeters ?? 0} m).`;

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: `PONTO_${pendingType}`,
        targetCollection: 'timeEntries',
        targetId: docId || requestId,
        summary: `Marcação imutável (${formatTimeEntryLabel(pendingType)}) registada via PWA.${gpsAuditSuffix}`.slice(
          0,
          295
        ),
        adminUids: company.adminUids,
      });

      setTodayEntries((prev) =>
        [
          ...prev,
          {
            id: docId || requestId,
            ...newEntryPayload,
          },
        ].sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso))
      );

      setLastSuccess({
        label: formatTimeEntryLabel(pendingType),
        recordedAtIso: prepared.recordedAtIso,
        gpsCapturedAtIso: prepared.gpsCapturedAtIso ?? capturedGps.capturedAtIso,
        hash: prepared.integrityHash,
        gpsStatus: prepared.gpsStatus,
        workplaceName: prepared.workplaceName,
        distanceMeters: prepared.distanceMeters,
        latitude: prepared.latitude,
        longitude: prepared.longitude,
        accuracyMeters: prepared.accuracyMeters,
      });

      setPendingType(null);
      setCapturedGps(null);
      setGpsError(null);

      void loadTodayEntries();
      void syncEmployeeReminderState(profile.companyId)
        .then((nextStatus) => setPushReminderStatus(nextStatus))
        .catch(() => undefined);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 403 &&
        err.code &&
        ['GPS_REQUIRED', 'GPS_LOW_ACCURACY', 'NO_GEOFENCED_WORKPLACE', 'OUT_OF_GEOFENCE'].includes(
          err.code
        )
      ) {
        void recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          action: 'PONTO_BLOQUEADO_GPS',
          targetCollection: 'timeEntries',
          targetId: profile.uid,
          summary: `Tentativa bloqueada (${formatTimeEntryLabel(pendingType)}): ${err.message}`.slice(
            0,
            295
          ),
          adminUids: company.adminUids,
        });
      }

      if (err instanceof ApiError && err.code === 'INVALID_PUNCH_SEQUENCE') {
        void loadTodayEntries();
      }

      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível registar a marcação.'
      );
    } finally {
      setConfirmingSubmit(false);
    }
  };

  const assignedWorkplace = useMemo(
    () =>
      employeeRecord?.workplaceId
        ? workplaces.find((w) => w.id === employeeRecord.workplaceId) ?? null
        : null,
    [employeeRecord?.workplaceId, workplaces]
  );

  const activeWorkplacesCount = useMemo(
    () =>
      workplaces.filter(
        (w) => w.active && typeof w.latitude === 'number' && typeof w.longitude === 'number'
      ).length,
    [workplaces]
  );

  const previewIsAcceptable =
    previewGps !== null &&
    isGpsAccuracyAcceptable(previewGps.accuracyMeters, maxAccuracyMeters);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bater ponto"
        subtitle={`Selecione a próxima ação válida da sua jornada, valide a localização GPS (precisão inferior a ${maxAccuracyMeters} m) e confirme o registo.`}
      />

      {!company && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Nenhuma empresa selecionada no momento. Selecione uma empresa no cabeçalho ou no painel de Empresas antes de registar marcações.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 shrink-0 text-indigo-600" />
          <span>
            {assignedWorkplace ? (
              <>
                Obra fixa atribuída:{' '}
                <strong className="text-slate-900">{assignedWorkplace.name}</strong> (raio{' '}
                {assignedWorkplace.radiusMeters} m)
              </>
            ) : (
              <>
                Regime:{' '}
                <strong className="text-slate-900">Sem obra fixa</strong> · autorizado em{' '}
                {activeWorkplacesCount} obra(s) ativa(s) de{' '}
                <strong className="text-slate-900">{company?.name ?? 'empresa'}</strong>
              </>
            )}
          </span>
        </div>
        {profile?.role === 'SUPERADMIN' && (
          <span className="font-semibold text-indigo-700">
            Modo de teste Superadmin
          </span>
        )}
      </div>

      {pushReminderStatus?.overdueType && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">
              Lembrete de ponto: falta registar a sua{' '}
              {pushReminderStatus.overdueType === 'ENTRADA' ? 'Entrada' : 'Saída'} de hoje
            </p>
            <p className="mt-0.5 text-xs text-amber-900 tabular-nums">
              {pushReminderStatus.scheduleName
                ? `Turno ${pushReminderStatus.scheduleName} (${pushReminderStatus.startTime} — ${pushReminderStatus.endTime}).`
                : 'Efetue a sua marcação abaixo para regularizar a jornada de hoje.'}
            </p>
          </div>
        </div>
      )}

      {/* Painel Principal: Relógio Europe/Lisbon + Botões Circulares 3D */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
        <LisbonClock large />

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-center text-xs font-medium text-slate-700">
          {loadingToday ? (
            <span className="inline-flex items-center gap-2 text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              A verificar sequência de marcações de hoje...
            </span>
          ) : (
            <span>{getSequenceGuidanceLabel(lastTodayEntry?.type ?? null)}</span>
          )}
        </div>

        <div className="mt-6">
          <Circular3DPunchButtons
            allowedTypes={allowedNextTypes}
            busyType={pendingType && confirmingSubmit ? pendingType : null}
            disabled={loadingToday || !company || pendingType !== null}
            onSelect={handleSelectPunchAction}
          />
        </div>

        {/* Cartão de verificação pontual da geolocalização antes ou entre marcações */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Crosshair className="h-4 w-4 text-indigo-600" />
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Geolocalização do dispositivo (precisão &lt; {maxAccuracyMeters} m)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Ao tocar num botão 3D é capturada uma nova leitura GPS de alta precisão para confirmação.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={checkingPreviewGps}
              onClick={() => void handleCheckPreviewGps()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
            >
              {checkingPreviewGps ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              ) : (
                <Crosshair className="h-3.5 w-3.5 text-indigo-600" />
              )}
              <span>{checkingPreviewGps ? 'A localizar...' : 'Verificar GPS atual'}</span>
            </button>
          </div>

          {previewGpsError && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{previewGpsError}</span>
            </div>
          )}

          {previewGps && (
            <div className="mt-3 grid gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Latitude</p>
                <p className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                  {previewGps.latitude.toFixed(6)}°
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Longitude</p>
                <p className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                  {previewGps.longitude.toFixed(6)}°
                </p>
              </div>
              <div
                className={`rounded-xl border px-3 py-2 ${
                  previewIsAcceptable
                    ? 'border-emerald-200 bg-emerald-50'
                    : 'border-amber-300 bg-amber-50'
                }`}
              >
                <p className="text-[10px] font-semibold uppercase text-slate-500">Precisão</p>
                <p
                  className={`font-mono text-xs font-bold tabular-nums ${
                    previewIsAcceptable ? 'text-emerald-800' : 'text-amber-900'
                  }`}
                >
                  ±{previewGps.accuracyMeters} m{' '}
                  {previewIsAcceptable ? `(< ${maxAccuracyMeters} m)` : `(≥ ${maxAccuracyMeters} m)`}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Perímetro / Obra</p>
                <p className="truncate text-xs font-semibold text-slate-800">
                  {!previewIsAcceptable
                    ? 'Precisão insuficiente'
                    : previewGeofenceEval?.reason === 'INSIDE' && previewGeofenceEval.nearestWorkplace
                      ? `${previewGeofenceEval.nearestWorkplace.name} (${previewGeofenceEval.distanceMeters} m)`
                      : previewGeofenceEval?.reason === 'OUTSIDE' && previewGeofenceEval.nearestWorkplace
                        ? `Fora (${previewGeofenceEval.distanceMeters} m)`
                        : geofenceRequired
                          ? 'Sem obra com GPS'
                          : 'GPS validado'}
                </p>
              </div>
            </div>
          )}
        </div>

        {errorMessage && !pendingType && (
          <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        {lastSuccess && (
          <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div className="space-y-1">
                <p className="font-bold">
                  {lastSuccess.label} confirmada · {formatDateTimePT(lastSuccess.recordedAtIso)}
                </p>
                <p className="text-xs font-medium text-emerald-900 tabular-nums">
                  Localização:{' '}
                  {formatGpsStatusLabel(
                    lastSuccess.gpsStatus,
                    lastSuccess.workplaceName,
                    lastSuccess.distanceMeters
                  )}
                  {typeof lastSuccess.latitude === 'number' &&
                  typeof lastSuccess.longitude === 'number'
                    ? ` · ${formatCoordinatesPT(lastSuccess.latitude, lastSuccess.longitude)} (±${lastSuccess.accuracyMeters ?? '—'} m)`
                    : ''}
                </p>
                {lastSuccess.gpsCapturedAtIso && (
                  <p className="text-xs text-emerald-800 tabular-nums">
                    GPS capturado às {formatDateTimePT(lastSuccess.gpsCapturedAtIso)}
                  </p>
                )}
                <p className="font-mono text-xs text-emerald-800 tabular-nums">
                  Integridade SHA-256: {lastSuccess.hash.slice(0, 24)}…
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 grid gap-3 border-t border-slate-100 pt-5 text-xs text-slate-500 sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Registo imutável: a sequência das marcações é validada no servidor e o funcionário não pode editar marcações após confirmação.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <span>
              Captura GPS pontual de alta precisão (&lt; {maxAccuracyMeters} m) apenas no momento da marcação, sem rastreamento contínuo.
            </span>
          </div>
        </div>
      </section>

      {/* Registos efetuados hoje */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-bold text-slate-900">Marcações de hoje</h2>
          </div>
          <button
            type="button"
            disabled={loadingToday}
            onClick={() => void loadTodayEntries()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingToday ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {loadingToday ? (
          <div className="flex items-center gap-2 pt-4 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar marcações de hoje...</span>
          </div>
        ) : todayEntries.length === 0 ? (
          <p className="pt-4 text-xs text-slate-500">
            Ainda não efetuou nenhuma marcação hoje. Clique no botão verde <strong>Entrada</strong> para iniciar a jornada.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 pt-2">
            {todayEntries.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {formatTimeEntryLabel(entry.type)}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {typeof entry.latitude === 'number' && typeof entry.longitude === 'number'
                      ? `${formatCoordinatesPT(entry.latitude, entry.longitude)} (±${entry.accuracyMeters ?? '—'} m)`
                      : formatGpsStatusLabel(entry.gpsStatus, entry.workplaceName, entry.distanceMeters)}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-slate-800 tabular-nums">
                  {formatTime24PT(entry.recordedAtIso, true)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Secção de notificações Push e lembretes de esquecimento */}
      <PushNotificationsPanel onStatusChange={setPushReminderStatus} />

      {/* Modal / Folha de Captura GPS e Confirmação Pré-Envio */}
      {pendingType && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-punch-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
                  Confirmação de marcação e localização
                </p>
                <h2 id="confirm-punch-title" className="mt-0.5 text-lg font-bold text-slate-900">
                  {formatTimeEntryLabel(pendingType)}
                </h2>
              </div>
              <button
                type="button"
                disabled={confirmingSubmit}
                onClick={handleCancelConfirmation}
                aria-label="Cancelar marcação"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {capturingGps ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 px-5 py-8 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-900">
                    A obter localização GPS de alta precisão...
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Precisão obrigatória: inferior a {maxAccuracyMeters} m. Aguarde a leitura do dispositivo.
                  </p>
                </div>
              ) : gpsError ? (
                <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-rose-950">
                        Localização GPS não validada
                      </p>
                      <p>{gpsError}</p>
                      <p className="font-medium text-rose-800">
                        O sistema não substitui coordenadas GPS por endereço IP nem permite submeter marcações sem localização válida.
                      </p>
                    </div>
                  </div>
                </div>
              ) : capturedGps ? (
                <>
                  {/* Detalhes explícitos da marcação e localização GPS para confirmação */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Tipo de marcação
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {formatTimeEntryLabel(pendingType)}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Horário da captura (24h)
                      </p>
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {formatDateTimePT(capturedGps.capturedAtIso)}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Latitude
                      </p>
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {capturedGps.latitude.toFixed(6)}°
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Longitude
                      </p>
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {capturedGps.longitude.toFixed(6)}°
                      </p>
                    </div>

                    <div
                      className={`rounded-xl border p-3.5 sm:col-span-2 ${
                        isLowAccuracy
                          ? 'border-amber-300 bg-amber-50'
                          : 'border-emerald-200 bg-emerald-50/70'
                      }`}
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                        Precisão GPS (exigido &lt; {maxAccuracyMeters} m)
                      </p>
                      <p
                        className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                          isLowAccuracy ? 'text-amber-900' : 'text-emerald-900'
                        }`}
                      >
                        ±{capturedGps.accuracyMeters} metros{' '}
                        <span className="font-sans text-xs font-semibold">
                          (
                          {isLowAccuracy
                            ? `Igual ou superior a ${maxAccuracyMeters} m — submissão bloqueada`
                            : `Inferior a ${maxAccuracyMeters} m — validada`}
                          )
                        </span>
                      </p>
                    </div>
                  </div>

                  {isLowAccuracy ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-950">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-bold">
                          Baixa precisão GPS (±{capturedGps.accuracyMeters} m) — localização não validada
                        </p>
                        <p className="mt-1">
                          Antes de submeter a marcação, a precisão deve ser inferior a {maxAccuracyMeters} metros. Desloque-se para uma área aberta e clique em &ldquo;Tentar nova captura GPS&rdquo;.
                        </p>
                      </div>
                    </div>
                  ) : geofenceRequired && loadingWorkplaces ? (
                    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                      <span>A validar perímetro dos locais de trabalho...</span>
                    </div>
                  ) : localGeofenceEval?.reason === 'INSIDE' && localGeofenceEval.nearestWorkplace ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>
                        Localização validada dentro do perímetro autorizado:{' '}
                        <strong>{localGeofenceEval.nearestWorkplace.name}</strong> (a{' '}
                        {localGeofenceEval.distanceMeters} m · raio permitido{' '}
                        {localGeofenceEval.nearestWorkplace.radiusMeters} m).
                      </span>
                    </div>
                  ) : geofenceRequired && localGeofenceEval?.reason === 'OUTSIDE' && localGeofenceEval.nearestWorkplace ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        Localização fora do perímetro autorizado: encontra-se a{' '}
                        {localGeofenceEval.distanceMeters} m de &ldquo;
                        {localGeofenceEval.nearestWorkplace.name}&rdquo; (limite:{' '}
                        {localGeofenceEval.nearestWorkplace.radiusMeters} m).
                      </span>
                    </div>
                  ) : geofenceRequired && localGeofenceEval?.reason === 'NO_WORKPLACES' ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-900">
                      <Crosshair className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        Nenhum local de trabalho autorizado possui coordenadas GPS configuradas na empresa. Contacte o administrador.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>
                        Localização GPS validada com precisão inferior a {maxAccuracyMeters} m. Confirme os detalhes acima para submeter a marcação.
                      </span>
                    </div>
                  )}
                </>
              ) : null}

              {errorMessage && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={confirmingSubmit}
                  onClick={handleCancelConfirmation}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={capturingGps || confirmingSubmit}
                  onClick={() => void triggerGpsCapture()}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${capturingGps ? 'animate-spin' : ''}`} />
                  <span>
                    {isLowAccuracy || gpsError ? 'Tentar nova captura GPS' : 'Atualizar GPS'}
                  </span>
                </button>

                {!isLowAccuracy && !gpsError && (
                  <button
                    type="button"
                    disabled={!canConfirmAndSend}
                    onClick={() => void handleConfirmSend()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {confirmingSubmit ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    )}
                    <span>{confirmingSubmit ? 'A enviar...' : 'Confirmar e enviar'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
