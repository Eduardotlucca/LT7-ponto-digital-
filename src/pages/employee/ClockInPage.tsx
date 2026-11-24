import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  Clock,
  Crosshair,
  HardHat,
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
  getEmployeeAssignedWorkplaceIds,
} from '../../types/domain';
import {
  formatCoordinatesPT,
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTime24PT,
  formatTimeEntryLabel,
} from '../../utils/formatters';
import {
  DEFAULT_GPS_TIMEOUT_MS,
  GpsCaptureError,
  GpsCaptureResult,
  GpsErrorCode,
  GpsPermissionState,
  GpsUiState,
  MAX_ALLOWED_GPS_ACCURACY_METERS,
  buildGpsRecoveryInstructions,
  captureCurrentGpsPosition,
  captureRefinedGpsPosition,
  detectClientPlatform,
  evaluateGeofenceLocally,
  formatGpsUiStateLabel,
  getAllowedNextEntryTypes,
  getLisbonDateKey,
  getSequenceGuidanceLabel,
  isEmbeddedIframeContext,
  isGeolocationSupported,
  isGpsAccuracyAcceptable,
  isSecureGeolocationContext,
  queryGpsPermissionState,
} from '../../utils/geolocation';
import { ReminderSyncStatus, syncEmployeeReminderState } from '../../utils/pushNotifications';

interface PreparedTimeEntryResponse {
  companyId: string;
  employeeUid: string;
  type: TimeEntryType;
  source: 'PWA' | 'PAINEL';
  recordedAtIso: string;
  dateKey?: string;
  gpsCapturedAtIso: string | null;
  timezone: 'Europe/Lisbon';
  gpsStatus: GpsStatus;
  geofenceStatus: GeofenceStatus;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  workplaceId: string | null;
  workplaceName: string | null;
  previousWorkplaceId?: string | null;
  previousWorkplaceName?: string | null;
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

function getGpsStateBadgeClass(state: GpsUiState): string {
  switch (state) {
    case 'LOCATION_OBTAINED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'LOW_ACCURACY':
      return 'border-amber-300 bg-amber-50 text-amber-900';
    case 'PERMISSION_DENIED':
    case 'LOCATION_ERROR':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    case 'REQUESTING_PERMISSION':
    case 'CAPTURING_GPS':
      return 'border-indigo-200 bg-indigo-50 text-indigo-800';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-700';
  }
}

export function ClockInPage() {
  const { profile, company, employeeRecord } = useAuth();

  // Estado da jornada do dia (sequência lógica e anti-duplicação)
  const [todayEntries, setTodayEntries] = useState<TimeEntryRecord[]>([]);
  const [loadingToday, setLoadingToday] = useState(true);

  // Estado dos locais autorizados (geofencing e múltiplas obras)
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [loadingWorkplaces, setLoadingWorkplaces] = useState(true);

  // Estado detalhado de permissão e captura GPS (7 estados explícitos)
  const [permissionState, setPermissionState] = useState<GpsPermissionState>('prompt');
  const [gpsUiState, setGpsUiState] = useState<GpsUiState>('AWAITING_PERMISSION');
  const [gpsErrorCode, setGpsErrorCode] = useState<GpsErrorCode | null>(null);
  const clientPlatform = useMemo(() => detectClientPlatform(), []);
  const isIframeContext = useMemo(() => isEmbeddedIframeContext(), []);
  const geolocationSupported = useMemo(() => isGeolocationSupported(), []);
  const secureContext = useMemo(() => isSecureGeolocationContext(), []);

  // Pré-verificação pontual de localização GPS na página (sem rastreamento contínuo)
  const [checkingPreviewGps, setCheckingPreviewGps] = useState(false);
  const [previewGps, setPreviewGps] = useState<GpsCaptureResult | null>(null);
  const [previewGpsError, setPreviewGpsError] = useState<string | null>(null);

  // Estado do fluxo de captura GPS + seleção opcional/obrigatória de obra + confirmação
  const [pendingType, setPendingType] = useState<TimeEntryType | null>(null);
  const [selectedTargetWorkplaceId, setSelectedTargetWorkplaceId] = useState<string>('');
  const [capturingGps, setCapturingGps] = useState(false);
  const [refiningGps, setRefiningGps] = useState(false);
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
    previousWorkplaceName?: string | null;
    distanceMeters: number | null;
    latitude: number | null;
    longitude: number | null;
    accuracyMeters: number | null;
  } | null>(null);

  const assignedWorkplaceIds = useMemo(
    () => getEmployeeAssignedWorkplaceIds(employeeRecord),
    [employeeRecord]
  );

  // Limite de precisão configurável na empresa (padrão oficial: 30 metros)
  const maxAccuracyMeters =
    typeof company?.maxGpsAccuracyMeters === 'number' && company.maxGpsAccuracyMeters > 0
      ? company.maxGpsAccuracyMeters
      : MAX_ALLOWED_GPS_ACCURACY_METERS;
  const geofenceRequired = Boolean(company?.requireGpsOnClock || assignedWorkplaceIds.length > 0);

  // Monitorizar Permissions API + regresso à aba/app para nunca ficar preso em 'PERMISSION_DENIED'
  const syncPermissionStatus = useCallback(async () => {
    if (!geolocationSupported) {
      setPermissionState('unsupported');
      setGpsUiState('LOCATION_ERROR');
      return;
    }
    if (!secureContext) {
      setPermissionState('denied');
      setGpsUiState('LOCATION_ERROR');
      return;
    }

    const { state } = await queryGpsPermissionState();
    setPermissionState(state);

    setGpsUiState((current) => {
      if (state === 'denied') {
        return current === 'LOCATION_OBTAINED' || current === 'LOW_ACCURACY'
          ? current
          : 'PERMISSION_DENIED';
      }
      if (state === 'granted' || state === 'prompt') {
        if (current === 'PERMISSION_DENIED') {
          setGpsError(null);
          setPreviewGpsError(null);
          setGpsErrorCode(null);
          return 'AWAITING_PERMISSION';
        }
      }
      return current;
    });
  }, [geolocationSupported, secureContext]);

  useEffect(() => {
    let active = true;
    let statusObj: PermissionStatus | null = null;

    const init = async () => {
      await syncPermissionStatus();
      const { status } = await queryGpsPermissionState();
      if (!active || !status) return;
      statusObj = status;
      statusObj.onchange = () => {
        if (!active) return;
        void syncPermissionStatus();
      };
    };

    void init();

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void syncPermissionStatus();
      }
    };
    const handleFocus = () => {
      void syncPermissionStatus();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      active = false;
      if (statusObj) {
        statusObj.onchange = null;
      }
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [syncPermissionStatus]);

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
        new Set([...assignedWorkplaceIds, ...(company.workplaceIds ?? [])])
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
  }, [assignedWorkplaceIds, company]);

  useEffect(() => {
    void loadTodayEntries();
  }, [loadTodayEntries]);

  useEffect(() => {
    void loadAuthorizedWorkplaces();
  }, [loadAuthorizedWorkplaces]);

  const lastTodayEntry = todayEntries.length > 0 ? todayEntries[todayEntries.length - 1] : null;

  // Identificar a obra atualmente em curso no turno aberto (se houver)
  const currentActiveWorkplace = useMemo(() => {
    let currentId: string | null = null;
    let currentName: string | null = null;
    for (const entry of todayEntries) {
      if (entry.type === 'SAIDA') {
        currentId = null;
        currentName = null;
      } else if (
        entry.type === 'ENTRADA' ||
        entry.type === 'TRANSFERENCIA_OBRA' ||
        entry.type === 'PAUSA_FIM'
      ) {
        if (entry.workplaceId) currentId = entry.workplaceId;
        if (entry.workplaceName) currentName = entry.workplaceName;
      }
    }
    return { workplaceId: currentId, workplaceName: currentName };
  }, [todayEntries]);

  const candidateWorkplaces = useMemo(() => {
    return workplaces.filter((wp) => {
      if (!wp.active) return false;
      if (
        geofenceRequired &&
        (typeof wp.latitude !== 'number' || typeof wp.longitude !== 'number')
      ) {
        return false;
      }
      if (assignedWorkplaceIds.length > 0 && !assignedWorkplaceIds.includes(wp.id)) {
        return false;
      }
      return true;
    });
  }, [assignedWorkplaceIds, geofenceRequired, workplaces]);

  const transferDestinationOptions = useMemo(
    () => candidateWorkplaces.filter((wp) => wp.id !== currentActiveWorkplace.workplaceId),
    [candidateWorkplaces, currentActiveWorkplace.workplaceId]
  );

  const allowedNextTypes = useMemo(() => {
    if (loadingToday || !company) return [];
    const baseAllowed = getAllowedNextEntryTypes(lastTodayEntry?.type ?? null);
    if (transferDestinationOptions.length === 0) {
      return baseAllowed.filter((t) => t !== 'TRANSFERENCIA_OBRA');
    }
    return baseAllowed;
  }, [company, lastTodayEntry?.type, loadingToday, transferDestinationOptions.length]);

  const previewGeofenceEval = useMemo(() => {
    if (!previewGps) return null;
    return evaluateGeofenceLocally(previewGps, workplaces, assignedWorkplaceIds, maxAccuracyMeters);
  }, [assignedWorkplaceIds, maxAccuracyMeters, previewGps, workplaces]);

  const localGeofenceEval = useMemo(() => {
    if (!capturedGps) return null;
    const effectiveTarget =
      selectedTargetWorkplaceId ||
      (pendingType === 'TRANSFERENCIA_OBRA' ? (transferDestinationOptions[0]?.id ?? null) : null);
    return evaluateGeofenceLocally(
      capturedGps,
      workplaces,
      assignedWorkplaceIds,
      maxAccuracyMeters,
      effectiveTarget
    );
  }, [
    assignedWorkplaceIds,
    capturedGps,
    maxAccuracyMeters,
    pendingType,
    selectedTargetWorkplaceId,
    transferDestinationOptions,
    workplaces,
  ]);

  const handleCheckPreviewGps = useCallback(async () => {
    setCheckingPreviewGps(true);
    setPreviewGpsError(null);
    setGpsErrorCode(null);

    try {
      const pos = await captureCurrentGpsPosition({
        timeoutMs: DEFAULT_GPS_TIMEOUT_MS,
        onPermissionChecked: (state) => setPermissionState(state),
        onStateChange: (state) => setGpsUiState(state),
      });
      setPreviewGps(pos);
      setPermissionState('granted');
      setGpsUiState(
        isGpsAccuracyAcceptable(pos.accuracyMeters, maxAccuracyMeters)
          ? 'LOCATION_OBTAINED'
          : 'LOW_ACCURACY'
      );
    } catch (err) {
      setPreviewGps(null);
      if (err instanceof GpsCaptureError) {
        setGpsErrorCode(err.code);
        if (err.permissionState) setPermissionState(err.permissionState);
        setGpsUiState(err.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'LOCATION_ERROR');
        setPreviewGpsError(err.message);
      } else {
        setGpsErrorCode('POSITION_UNAVAILABLE');
        setGpsUiState('LOCATION_ERROR');
        setPreviewGpsError('Não foi possível obter a localização GPS do dispositivo.');
      }
    } finally {
      setCheckingPreviewGps(false);
    }
  }, [maxAccuracyMeters]);

  const triggerGpsCapture = useCallback(async () => {
    setCapturingGps(true);
    setRefiningGps(false);
    setGpsError(null);
    setGpsErrorCode(null);
    setCapturedGps(null);

    try {
      const pos = await captureCurrentGpsPosition({
        timeoutMs: DEFAULT_GPS_TIMEOUT_MS,
        onPermissionChecked: (state) => setPermissionState(state),
        onStateChange: (state) => setGpsUiState(state),
      });
      setCapturedGps(pos);
      setPreviewGps(pos);
      setPreviewGpsError(null);
      setPermissionState('granted');
      setGpsUiState(
        isGpsAccuracyAcceptable(pos.accuracyMeters, maxAccuracyMeters)
          ? 'LOCATION_OBTAINED'
          : 'LOW_ACCURACY'
      );
    } catch (err) {
      if (err instanceof GpsCaptureError) {
        setGpsErrorCode(err.code);
        if (err.permissionState) setPermissionState(err.permissionState);
        setGpsUiState(err.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'LOCATION_ERROR');
        setGpsError(err.message);
      } else {
        setGpsErrorCode('POSITION_UNAVAILABLE');
        setGpsUiState('LOCATION_ERROR');
        setGpsError('Não foi possível obter a localização GPS do dispositivo.');
      }
    } finally {
      setCapturingGps(false);
    }
  }, [maxAccuracyMeters]);

  const triggerRefinedGpsCapture = useCallback(async () => {
    setCapturingGps(true);
    setRefiningGps(true);
    setGpsError(null);
    setGpsErrorCode(null);

    try {
      const pos = await captureRefinedGpsPosition({
        targetAccuracyMeters: maxAccuracyMeters,
        timeoutMs: DEFAULT_GPS_TIMEOUT_MS,
        onStateChange: (state) => setGpsUiState(state),
        onIntermediateReading: (intermediate) => {
          setCapturedGps(intermediate);
          setPreviewGps(intermediate);
        },
      });
      setCapturedGps(pos);
      setPreviewGps(pos);
      setPreviewGpsError(null);
      setPermissionState('granted');
      setGpsUiState(
        isGpsAccuracyAcceptable(pos.accuracyMeters, maxAccuracyMeters)
          ? 'LOCATION_OBTAINED'
          : 'LOW_ACCURACY'
      );
    } catch (err) {
      if (err instanceof GpsCaptureError) {
        setGpsErrorCode(err.code);
        if (err.permissionState) setPermissionState(err.permissionState);
        setGpsUiState(err.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'LOCATION_ERROR');
        setGpsError(err.message);
      } else {
        setGpsErrorCode('POSITION_UNAVAILABLE');
        setGpsUiState('LOCATION_ERROR');
        setGpsError('Não foi possível melhorar a leitura GPS do dispositivo.');
      }
    } finally {
      setCapturingGps(false);
      setRefiningGps(false);
    }
  }, [maxAccuracyMeters]);

  const handleSelectPunchAction = (type: TimeEntryType) => {
    if (!company || !allowedNextTypes.includes(type) || confirmingSubmit || pendingType !== null) {
      return;
    }
    setErrorMessage(null);
    setPendingType(type);
    if (type === 'TRANSFERENCIA_OBRA') {
      setSelectedTargetWorkplaceId(transferDestinationOptions[0]?.id ?? '');
    } else {
      setSelectedTargetWorkplaceId('');
    }
    void triggerGpsCapture();
  };

  // Auto-selecionar obra de destino mais próxima após capturar GPS numa transferência
  useEffect(() => {
    if (
      pendingType === 'TRANSFERENCIA_OBRA' &&
      capturedGps &&
      transferDestinationOptions.length > 0
    ) {
      const evalNearest = evaluateGeofenceLocally(
        capturedGps,
        transferDestinationOptions,
        assignedWorkplaceIds,
        maxAccuracyMeters
      );
      if (evalNearest.nearestWorkplace) {
        setSelectedTargetWorkplaceId(evalNearest.nearestWorkplace.id);
      }
    }
  }, [
    assignedWorkplaceIds,
    capturedGps,
    maxAccuracyMeters,
    pendingType,
    transferDestinationOptions,
  ]);

  const handleCancelConfirmation = () => {
    if (confirmingSubmit) return;
    setPendingType(null);
    setSelectedTargetWorkplaceId('');
    setCapturedGps(null);
    setGpsError(null);
    setGpsErrorCode(null);
  };

  const isLowAccuracy =
    capturedGps !== null && !isGpsAccuracyAcceptable(capturedGps.accuracyMeters, maxAccuracyMeters);

  const isTransferMissingTarget =
    pendingType === 'TRANSFERENCIA_OBRA' &&
    (!selectedTargetWorkplaceId ||
      selectedTargetWorkplaceId === currentActiveWorkplace.workplaceId);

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
    !isTransferMissingTarget &&
    !isBlockedOutsideGeofence &&
    !confirmingSubmit;

  const recoveryInstructions = useMemo(
    () => buildGpsRecoveryInstructions(clientPlatform, isIframeContext),
    [clientPlatform, isIframeContext]
  );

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
          targetWorkplaceId: selectedTargetWorkplaceId || undefined,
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
        previousWorkplaceId: prepared.previousWorkplaceId ?? null,
        previousWorkplaceName: prepared.previousWorkplaceName ?? null,
        distanceMeters: prepared.distanceMeters,
        geofenceRadiusMeters: prepared.geofenceRadiusMeters,
        verificationMethod: 'SESSAO_PADRAO' as const,
        biometricCredentialId: null,
        biometricVerifiedAtIso: null,
        integrityHash: prepared.integrityHash,
        adminUids: company.adminUids.slice(0, 25),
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

      if (prepared.type === 'TRANSFERENCIA_OBRA' && prepared.workplaceId) {
        try {
          await addDoc(collection(db, 'workplaceTransfers'), {
            companyId: prepared.companyId,
            employeeUid: profile.uid,
            employeeName: profile.fullName,
            dateKey: prepared.dateKey || getLisbonDateKey(prepared.recordedAtIso),
            transferredAtIso: prepared.recordedAtIso,
            fromWorkplaceId: prepared.previousWorkplaceId ?? null,
            fromWorkplaceName: prepared.previousWorkplaceName ?? null,
            toWorkplaceId: prepared.workplaceId,
            toWorkplaceName: prepared.workplaceName || 'Obra destino',
            timeEntryId: docId || requestId,
            latitude: prepared.latitude,
            longitude: prepared.longitude,
            accuracyMeters: prepared.accuracyMeters,
            actorUid: profile.uid,
            actorName: profile.fullName.slice(0, 140),
            adminUids: company.adminUids.slice(0, 25),
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'workplaceTransfers');
        }
      }

      const gpsAuditSuffix =
        prepared.type === 'TRANSFERENCIA_OBRA'
          ? ` ${prepared.previousWorkplaceName ?? 'Obra anterior'} → ${prepared.workplaceName ?? 'Obra destino'} (±${prepared.accuracyMeters ?? 0} m).`
          : prepared.gpsStatus === 'VALIDADO_PERIMETRO' && prepared.workplaceName
            ? ` Local: ${prepared.workplaceName} (${prepared.distanceMeters ?? 0} m, ±${prepared.accuracyMeters ?? 0} m).`
            : ` GPS: ${formatCoordinatesPT(prepared.latitude, prepared.longitude)} (±${prepared.accuracyMeters ?? 0} m).`;

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action:
          prepared.type === 'TRANSFERENCIA_OBRA'
            ? 'TRANSFERENCIA_OBRA_REGISTADA'
            : `PONTO_${pendingType}`,
        targetCollection: 'timeEntries',
        targetId: docId || requestId,
        summary:
          `Marcação imutável (${formatTimeEntryLabel(pendingType)}) registada via PWA.${gpsAuditSuffix}`.slice(
            0,
            295
          ),
        adminUids: company.adminUids.slice(0, 25),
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
        previousWorkplaceName: prepared.previousWorkplaceName,
        distanceMeters: prepared.distanceMeters,
        latitude: prepared.latitude,
        longitude: prepared.longitude,
        accuracyMeters: prepared.accuracyMeters,
      });

      setPendingType(null);
      setSelectedTargetWorkplaceId('');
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
          actorName: profile.fullName,
          actorUsername: profile.username,
          action: 'PONTO_BLOQUEADO_GPS',
          targetCollection: 'timeEntries',
          targetId: profile.uid,
          summary:
            `Tentativa bloqueada (${formatTimeEntryLabel(pendingType)}): ${err.message}`.slice(
              0,
              295
            ),
          adminUids: company.adminUids.slice(0, 25),
        });
      }

      if (err instanceof ApiError && err.code === 'INVALID_PUNCH_SEQUENCE') {
        void loadTodayEntries();
      }

      setErrorMessage(err instanceof Error ? err.message : 'Não foi possível registar a marcação.');
    } finally {
      setConfirmingSubmit(false);
    }
  };

  const assignedWorkplacesList = useMemo(
    () =>
      assignedWorkplaceIds
        .map((id) => workplaces.find((w) => w.id === id))
        .filter((w): w is WorkplaceRecord => Boolean(w)),
    [assignedWorkplaceIds, workplaces]
  );

  const activeWorkplacesCount = candidateWorkplaces.length;

  const previewIsAcceptable =
    previewGps !== null && isGpsAccuracyAcceptable(previewGps.accuracyMeters, maxAccuracyMeters);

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
            Nenhuma empresa selecionada no momento. Selecione uma empresa no cabeçalho ou no painel
            de Empresas antes de registar marcações.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-2">
          <MapPin className="h-4 w-4 shrink-0 text-indigo-600" />
          <span>
            {assignedWorkplacesList.length === 1 ? (
              <>
                Obra atribuída:{' '}
                <strong className="text-slate-900">{assignedWorkplacesList[0].name}</strong> (raio{' '}
                {assignedWorkplacesList[0].radiusMeters} m)
              </>
            ) : assignedWorkplacesList.length > 1 ? (
              <>
                Obras autorizadas ({assignedWorkplacesList.length}):{' '}
                <strong className="text-slate-900">
                  {assignedWorkplacesList.map((w) => w.name).join(', ')}
                </strong>
              </>
            ) : (
              <>
                Regime: <strong className="text-slate-900">Sem obra fixa</strong> · autorizado em{' '}
                {activeWorkplacesCount} obra(s) ativa(s) de{' '}
                <strong className="text-slate-900">{company?.name ?? 'empresa'}</strong>
              </>
            )}
          </span>
          {currentActiveWorkplace.workplaceName && (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
              <HardHat className="h-3 w-3" />
              Em curso: {currentActiveWorkplace.workplaceName}
            </span>
          )}
        </div>
        {profile?.role === 'SUPERADMIN' && (
          <span className="font-semibold text-indigo-700">Modo de teste Superadmin</span>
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
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />A verificar sequência
              de marcações de hoje...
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
            <div className="flex items-start gap-2.5">
              <Crosshair className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Geolocalização do dispositivo (precisão &lt; {maxAccuracyMeters} m)
                  </h2>
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getGpsStateBadgeClass(gpsUiState)}`}
                  >
                    {formatGpsUiStateLabel(gpsUiState)}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Permissão navegador:{' '}
                  <strong className="text-slate-700">
                    {permissionState === 'granted'
                      ? 'Permitida'
                      : permissionState === 'denied'
                        ? 'Recusada / bloqueada'
                        : permissionState === 'prompt'
                          ? 'A aguardar autorização'
                          : 'Não disponível via API de permissões'}
                  </strong>
                  {' · '}Ao tocar num botão 3D é capturada uma nova leitura GPS real de alta
                  precisão.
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
              <span>
                {checkingPreviewGps
                  ? formatGpsUiStateLabel(gpsUiState)
                  : gpsUiState === 'PERMISSION_DENIED'
                    ? 'Tentar novamente'
                    : 'Verificar GPS atual'}
              </span>
            </button>
          </div>

          {!secureContext && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>
                Contexto não seguro detetado. Os navegadores exigem ligação HTTPS oficial para
                aceder ao GPS do dispositivo.
              </span>
            </div>
          )}

          {isIframeContext && (gpsUiState === 'PERMISSION_DENIED' || previewGpsError) && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-semibold">Atenção: janela incorporada detetada</p>
              <p className="mt-0.5">{recoveryInstructions.iframeNote}</p>
            </div>
          )}

          {previewGpsError && (
            <div className="mt-3 space-y-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{previewGpsError}</span>
              </div>
              {(gpsErrorCode === 'PERMISSION_DENIED' || gpsUiState === 'PERMISSION_DENIED') && (
                <div className="rounded-lg border border-rose-200 bg-white p-3 text-slate-800">
                  <p className="font-bold text-slate-900">{recoveryInstructions.title}</p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[11px] text-slate-700">
                    {recoveryInstructions.steps.map((step, index) => (
                      <li key={index}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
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
                <p className="text-[10px] font-semibold uppercase text-slate-500">Margem de erro</p>
                <p
                  className={`font-mono text-xs font-bold tabular-nums ${
                    previewIsAcceptable ? 'text-emerald-800' : 'text-amber-900'
                  }`}
                >
                  ±{previewGps.accuracyMeters} m{' '}
                  {previewIsAcceptable
                    ? `(< ${maxAccuracyMeters} m)`
                    : `(≥ ${maxAccuracyMeters} m)`}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-400">
                  Perímetro / Obra
                </p>
                <p className="truncate text-xs font-semibold text-slate-800">
                  {!previewIsAcceptable
                    ? 'Precisão insuficiente'
                    : previewGeofenceEval?.reason === 'INSIDE' &&
                        previewGeofenceEval.nearestWorkplace
                      ? `${previewGeofenceEval.nearestWorkplace.name} (${previewGeofenceEval.distanceMeters} m)`
                      : previewGeofenceEval?.reason === 'OUTSIDE' &&
                          previewGeofenceEval.nearestWorkplace
                        ? `Fora (${previewGeofenceEval.distanceMeters} m)`
                        : geofenceRequired
                          ? 'Sem obra com GPS'
                          : 'Localização obtida'}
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
                {lastSuccess.previousWorkplaceName && lastSuccess.workplaceName && (
                  <p className="text-xs font-semibold text-indigo-800">
                    Transferência registada: {lastSuccess.previousWorkplaceName} →{' '}
                    {lastSuccess.workplaceName}
                  </p>
                )}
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
              Registo imutável: transferências entre obras preservam todas as marcações anteriores e
              registam um novo segmento de trabalho.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <span>
              Captura GPS pontual de alta precisão (&lt; {maxAccuracyMeters} m) apenas no momento da
              marcação, sem rastreamento contínuo.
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
            Ainda não efetuou nenhuma marcação hoje. Clique no botão verde <strong>Entrada</strong>{' '}
            para iniciar a jornada.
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
                    {entry.type === 'TRANSFERENCIA_OBRA' && entry.workplaceName ? (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        <ArrowRightLeft className="h-3 w-3" />
                        {entry.previousWorkplaceName ? `${entry.previousWorkplaceName} → ` : ''}
                        {entry.workplaceName}
                      </span>
                    ) : entry.workplaceName ? (
                      <span className="ml-2 text-xs font-medium text-slate-500">
                        · {entry.workplaceName}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {typeof entry.latitude === 'number' && typeof entry.longitude === 'number'
                      ? `${formatCoordinatesPT(entry.latitude, entry.longitude)} (±${entry.accuracyMeters ?? '—'} m)`
                      : formatGpsStatusLabel(
                          entry.gpsStatus,
                          entry.workplaceName,
                          entry.distanceMeters
                        )}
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
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:rounded-2xl">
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
              {/* Seleção explícita de obra de destino na transferência ou opção quando múltiplas obras */}
              {pendingType === 'TRANSFERENCIA_OBRA' && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5">
                  <label
                    htmlFor="transfer-target-workplace"
                    className="block text-xs font-bold text-indigo-950"
                  >
                    Obra de destino da transferência <span className="text-rose-600">*</span>
                  </label>
                  {currentActiveWorkplace.workplaceName && (
                    <p className="mt-0.5 text-[11px] text-indigo-800">
                      Obra atual: <strong>{currentActiveWorkplace.workplaceName}</strong>
                    </p>
                  )}
                  <select
                    id="transfer-target-workplace"
                    value={selectedTargetWorkplaceId}
                    onChange={(e) => setSelectedTargetWorkplaceId(e.target.value)}
                    className="mt-2 min-h-[40px] w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                  >
                    {transferDestinationOptions.length === 0 ? (
                      <option value="">Sem outra obra ativa disponível</option>
                    ) : (
                      transferDestinationOptions.map((wp) => (
                        <option key={wp.id} value={wp.id}>
                          {wp.name}
                          {wp.city ? ` (${wp.city})` : ''} · Raio {wp.radiusMeters} m
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {pendingType === 'ENTRADA' && candidateWorkplaces.length > 1 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <label
                    htmlFor="entry-target-workplace"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Obra de entrada (opcional)
                  </label>
                  <select
                    id="entry-target-workplace"
                    value={selectedTargetWorkplaceId}
                    onChange={(e) => setSelectedTargetWorkplaceId(e.target.value)}
                    className="mt-1.5 min-h-[38px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
                  >
                    <option value="">Deteção automática pela localização GPS</option>
                    {candidateWorkplaces.map((wp) => (
                      <option key={wp.id} value={wp.id}>
                        {wp.name}
                        {wp.city ? ` (${wp.city})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
                <span className="font-medium text-slate-600">Estado da localização GPS</span>
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getGpsStateBadgeClass(gpsUiState)}`}
                >
                  {formatGpsUiStateLabel(gpsUiState)}
                </span>
              </div>

              {capturingGps ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 px-5 py-8 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-900">
                    {refiningGps
                      ? 'A aguardar leitura GPS com melhor precisão...'
                      : gpsUiState === 'REQUESTING_PERMISSION'
                        ? 'A solicitar permissão de localização ao navegador...'
                        : 'A capturar localização GPS de alta precisão...'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Precisão obrigatória: margem de erro inferior a {maxAccuracyMeters} m (tempo
                    limite de 30 s).
                    {capturedGps ? ` Melhor leitura atual: ±${capturedGps.accuracyMeters} m.` : ''}
                  </p>
                </div>
              ) : gpsError ? (
                <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-rose-950">
                        {gpsErrorCode === 'PERMISSION_DENIED'
                          ? 'Permissão de localização recusada ou bloqueada'
                          : 'Localização GPS não validada'}
                      </p>
                      <p>{gpsError}</p>
                      <p className="font-medium text-rose-800">
                        O sistema não utiliza localização simulada, coordenadas fixas nem endereço
                        IP.
                      </p>
                    </div>
                  </div>

                  {recoveryInstructions.iframeNote && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
                      {recoveryInstructions.iframeNote}
                    </div>
                  )}

                  {(gpsErrorCode === 'PERMISSION_DENIED' || gpsUiState === 'PERMISSION_DENIED') && (
                    <div className="rounded-xl border border-rose-200 bg-white p-3 text-slate-800">
                      <p className="font-bold text-slate-900">{recoveryInstructions.title}</p>
                      <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[11px] text-slate-700">
                        {recoveryInstructions.steps.map((step, index) => (
                          <li key={index}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  )}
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
                        Precisão GPS / margem de erro (limite &lt; {maxAccuracyMeters} m)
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
                            ? `Igual ou superior a ${maxAccuracyMeters} m — precisão insuficiente`
                            : `Inferior a ${maxAccuracyMeters} m — margem de erro dentro do limite`}
                          )
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        A posição GPS apresenta sempre uma margem de erro estimada pelo recetor do
                        dispositivo (±{capturedGps.accuracyMeters} m).
                      </p>
                    </div>
                  </div>

                  {isLowAccuracy ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-950">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-bold">
                          Precisão insuficiente (±{capturedGps.accuracyMeters} m) — submissão
                          bloqueada
                        </p>
                        <p className="mt-1">
                          Para registar o ponto, a margem de erro deve ser inferior a{' '}
                          {maxAccuracyMeters} metros. Aproxime-se do exterior e utilize
                          &ldquo;Aguardar leitura mais precisa&rdquo; ou &ldquo;Tentar
                          novamente&rdquo;.
                        </p>
                      </div>
                    </div>
                  ) : geofenceRequired && loadingWorkplaces ? (
                    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                      <span>A validar perímetro dos locais de trabalho...</span>
                    </div>
                  ) : localGeofenceEval?.reason === 'INSIDE' &&
                    localGeofenceEval.nearestWorkplace ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>
                        Localização obtida dentro do perímetro autorizado:{' '}
                        <strong>{localGeofenceEval.nearestWorkplace.name}</strong> (a{' '}
                        {localGeofenceEval.distanceMeters} m · raio permitido{' '}
                        {localGeofenceEval.nearestWorkplace.radiusMeters} m · erro ±
                        {capturedGps.accuracyMeters} m).
                      </span>
                    </div>
                  ) : geofenceRequired &&
                    localGeofenceEval?.reason === 'OUTSIDE' &&
                    localGeofenceEval.nearestWorkplace ? (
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
                        Nenhum local de trabalho autorizado possui coordenadas GPS configuradas na
                        empresa. Contacte o administrador.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>
                        Localização obtida com margem de erro inferior a {maxAccuracyMeters} m.
                        Confirme os detalhes acima para submeter a marcação.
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

              <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:flex-wrap sm:justify-end">
                <button
                  type="button"
                  disabled={confirmingSubmit}
                  onClick={handleCancelConfirmation}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancelar
                </button>

                {isLowAccuracy && !capturingGps && (
                  <button
                    type="button"
                    disabled={confirmingSubmit}
                    onClick={() => void triggerRefinedGpsCapture()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Crosshair className="h-4 w-4" />
                    <span>Aguardar leitura mais precisa</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={capturingGps || confirmingSubmit}
                  onClick={() => void triggerGpsCapture()}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${capturingGps ? 'animate-spin' : ''}`} />
                  <span>{isLowAccuracy || gpsError ? 'Tentar novamente' : 'Atualizar GPS'}</span>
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
