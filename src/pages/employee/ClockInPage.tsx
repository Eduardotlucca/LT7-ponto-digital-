import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  Clock,
  FlaskConical,
  HardHat,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  Timer,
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
import { Circular3DPunchButtons } from '../../components/punch/Circular3DPunchButtons';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  ApiError,
  apiRequest,
  getEstimatedServerNowMs,
  getServerSynchronizedTimestampIso,
  hasServerClockSync,
  syncServerClock,
} from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import { isRealMutationAllowed } from '../../services/impersonation';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import {
  GeofenceStatus,
  GpsStatus,
  OperationType,
  ScheduleRecord,
  TimeEntryRecord,
  TimeEntryType,
  WorkplaceRecord,
  getEmployeeAssignedWorkplaceIds,
} from '../../types/domain';
import { logApiRequestDiagnostics } from '../../utils/apiDiagnostics';
import {
  formatCoordinatesPT,
  formatDateTimePT,
  formatGpsStatusLabel,
  formatTime24PT,
  formatTimeEntryLabel,
} from '../../utils/formatters';
import {
  DEFAULT_GPS_TIMEOUT_MS,
  getAllowedNextEntryTypes,
  getLisbonDateKey,
  getSequenceGuidanceLabel,
  tryCaptureGpsSilently,
} from '../../utils/geolocation';
import {
  PunchScheduleCheckResult,
  evaluatePunchAgainstSchedule,
} from '../../utils/scheduleTolerance';
import { WorkdayLiveStatus, computeLiveWorkdayState } from '../../utils/workdayTimer';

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

function formatPunchSubmissionError(
  err: unknown,
  tx: (ptText: string, enText: string) => string,
  fallback: string
): string {
  if (!(err instanceof Error)) {
    return fallback;
  }
  const msg = err.message.trim();
  if (msg.startsWith('{') && msg.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(msg) as { error?: unknown; path?: unknown };
      const rawInner = typeof parsed.error === 'string' ? parsed.error : '';
      if (/missing or insufficient permissions|permission-denied/i.test(rawInner)) {
        return tx(
          'Não foi possível gravar a marcação por falta de permissão ou validação da sessão. Atualize o ecrã e tente novamente.',
          'Could not save the time entry due to missing permissions or session validation. Refresh and try again.'
        );
      }
      return tx(
        'Não foi possível gravar a marcação de ponto no servidor. Tente novamente.',
        'Could not save the time entry on the server. Please try again.'
      );
    } catch {
      return fallback;
    }
  }
  return msg || fallback;
}

function getLiveStatusTextClass(status: WorkdayLiveStatus): string {
  switch (status) {
    case 'EM_TRABALHO':
      return 'text-emerald-300';
    case 'EM_PAUSA':
      return 'text-amber-300';
    case 'ENCERRADA':
      return 'text-sky-200';
    case 'NAO_INICIADA':
      return 'text-slate-300';
  }
}

export function ClockInPage() {
  const {
    profile,
    company,
    effectiveEmployeeRecord,
    effectiveEmployeeUid,
    effectiveEmployeeName,
    isImpersonating,
  } = useAuth();
  const { language, t, tx } = useLanguage();

  const isPendingAccount = Boolean(effectiveEmployeeUid?.startsWith('pendente-'));

  const [todayEntries, setTodayEntries] = useState<TimeEntryRecord[]>([]);
  const [loadingToday, setLoadingToday] = useState(true);
  const [nowMs, setNowMs] = useState(() => getEstimatedServerNowMs());

  // Modo de simulação local (TESTE) exclusivo para visualização administrativa do Superadmin
  const [simulationMode, setSimulationMode] = useState(false);
  const [simulatedEntries, setSimulatedEntries] = useState<TimeEntryRecord[]>([]);
  const [selectedMainWorkplaceId, setSelectedMainWorkplaceId] = useState<string>('');
  const [transferSelectorOpen, setTransferSelectorOpen] = useState(false);
  const [selectedTransferTargetId, setSelectedTransferTargetId] = useState<string>('');

  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [employeeSchedule, setEmployeeSchedule] = useState<ScheduleRecord | null>(null);

  const [outOfScheduleConfirm, setOutOfScheduleConfirm] = useState<{
    type: TimeEntryType;
    explicitWorkplaceId?: string;
    check: PunchScheduleCheckResult;
  } | null>(null);

  const [submittingType, setSubmittingType] = useState<TimeEntryType | null>(null);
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
    isSimulation?: boolean;
  } | null>(null);

  const assignedWorkplaceIds = useMemo(
    () => getEmployeeAssignedWorkplaceIds(effectiveEmployeeRecord),
    [effectiveEmployeeRecord]
  );

  useEffect(() => {
    let active = true;
    void syncServerClock().then(() => {
      if (active) {
        setNowMs(getEstimatedServerNowMs());
      }
    });
    const timer = window.setInterval(() => setNowMs(getEstimatedServerNowMs()), 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    setSimulationMode(false);
    setSimulatedEntries([]);
    setOutOfScheduleConfirm(null);
    setSelectedMainWorkplaceId('');
    setTransferSelectorOpen(false);
    setSelectedTransferTargetId('');
    setErrorMessage(null);
    setLastSuccess(null);
  }, [company?.id, effectiveEmployeeUid, isImpersonating]);

  const loadTodayEntries = useCallback(async () => {
    if (!effectiveEmployeeUid || !company?.id || effectiveEmployeeUid.startsWith('pendente-')) {
      setTodayEntries([]);
      setLoadingToday(false);
      return;
    }

    setLoadingToday(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'timeEntries'), where('employeeUid', '==', effectiveEmployeeUid))
      );
      const todayKey = getLisbonDateKey();
      const entries = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as TimeEntryRecord)
        .filter(
          (item) =>
            item.companyId === company.id && getLisbonDateKey(item.recordedAtIso) === todayKey
        )
        .sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso));

      setTodayEntries(entries);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'timeEntries');
    } finally {
      setLoadingToday(false);
    }
  }, [company?.id, effectiveEmployeeUid]);

  const loadAuthorizedWorkplaces = useCallback(async () => {
    if (!company) {
      setWorkplaces([]);
      return;
    }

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
    } catch {
      setWorkplaces([]);
    }
  }, [assignedWorkplaceIds, company]);

  useEffect(() => {
    void loadTodayEntries();
  }, [loadTodayEntries]);

  useEffect(() => {
    void loadAuthorizedWorkplaces();
  }, [loadAuthorizedWorkplaces]);

  useEffect(() => {
    let active = true;
    const scheduleId = effectiveEmployeeRecord?.scheduleId;
    if (!company?.id || !scheduleId) {
      setEmployeeSchedule(null);
      return;
    }
    getDoc(doc(db, 'schedules', scheduleId))
      .then((snap) => {
        if (!active) return;
        setEmployeeSchedule(
          snap.exists() ? ({ id: snap.id, ...snap.data() } as ScheduleRecord) : null
        );
      })
      .catch(() => {
        if (active) setEmployeeSchedule(null);
      });
    return () => {
      active = false;
    };
  }, [company?.id, effectiveEmployeeRecord?.scheduleId]);

  const displayedEntries = useMemo(
    () => (isImpersonating && simulationMode ? simulatedEntries : todayEntries),
    [isImpersonating, simulatedEntries, simulationMode, todayEntries]
  );

  const lastTodayEntry =
    displayedEntries.length > 0 ? displayedEntries[displayedEntries.length - 1] : null;

  const liveWorkdayState = useMemo(
    () => computeLiveWorkdayState(displayedEntries, nowMs, language),
    [displayedEntries, language, nowMs]
  );

  const currentActiveWorkplace = useMemo(
    () => ({
      workplaceId: liveWorkdayState.activeWorkplaceId,
      workplaceName: liveWorkdayState.activeWorkplaceName,
    }),
    [liveWorkdayState.activeWorkplaceId, liveWorkdayState.activeWorkplaceName]
  );

  // Locais ativos opcionais: ausência de locais ou coordenadas NUNCA impede o ponto
  const candidateWorkplaces = useMemo(() => {
    return workplaces.filter((wp) => {
      if (!wp.active) return false;
      if (assignedWorkplaceIds.length > 0 && !assignedWorkplaceIds.includes(wp.id)) {
        return false;
      }
      return true;
    });
  }, [assignedWorkplaceIds, workplaces]);

  useEffect(() => {
    if (candidateWorkplaces.length === 1) {
      setSelectedMainWorkplaceId(candidateWorkplaces[0].id);
    } else if (
      selectedMainWorkplaceId &&
      !candidateWorkplaces.some((wp) => wp.id === selectedMainWorkplaceId)
    ) {
      setSelectedMainWorkplaceId('');
    }
  }, [candidateWorkplaces, selectedMainWorkplaceId]);

  const transferDestinationOptions = useMemo(
    () => candidateWorkplaces.filter((wp) => wp.id !== currentActiveWorkplace.workplaceId),
    [candidateWorkplaces, currentActiveWorkplace.workplaceId]
  );

  useEffect(() => {
    if (transferDestinationOptions.length > 0) {
      if (!transferDestinationOptions.some((w) => w.id === selectedTransferTargetId)) {
        setSelectedTransferTargetId(transferDestinationOptions[0].id);
      }
    } else {
      setSelectedTransferTargetId('');
    }
  }, [selectedTransferTargetId, transferDestinationOptions]);

  const allowedNextTypes = useMemo(() => {
    if ((loadingToday && !(isImpersonating && simulationMode)) || !company) return [];
    const baseAllowed = getAllowedNextEntryTypes(lastTodayEntry?.type ?? null);
    if (transferDestinationOptions.length === 0) {
      return baseAllowed.filter((item) => item !== 'TRANSFERENCIA_OBRA');
    }
    return baseAllowed;
  }, [
    company,
    isImpersonating,
    lastTodayEntry?.type,
    loadingToday,
    simulationMode,
    transferDestinationOptions.length,
  ]);

  const appendSimulatedPunch = useCallback(
    (type: TimeEntryType, explicitWorkplaceId?: string) => {
      if (!company) return;

      let chosenWorkplace: WorkplaceRecord | null = null;
      if (type === 'ENTRADA') {
        const targetId = explicitWorkplaceId || selectedMainWorkplaceId;
        chosenWorkplace =
          candidateWorkplaces.find((w) => w.id === targetId) ?? candidateWorkplaces[0] ?? null;
      } else if (type === 'TRANSFERENCIA_OBRA') {
        const targetId =
          explicitWorkplaceId ||
          selectedTransferTargetId ||
          transferDestinationOptions[0]?.id ||
          '';
        chosenWorkplace = transferDestinationOptions.find((w) => w.id === targetId) ?? null;
        if (!chosenWorkplace) {
          setErrorMessage(
            tx(
              'Selecione outra obra de destino para simular a transferência.',
              'Select another destination site to simulate the transfer.'
            )
          );
          return;
        }
      } else if (currentActiveWorkplace.workplaceId) {
        chosenWorkplace =
          workplaces.find((w) => w.id === currentActiveWorkplace.workplaceId) ?? null;
      }

      const nowIso = new Date().toISOString();
      const simEntry: TimeEntryRecord = {
        id: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        companyId: company.id,
        employeeUid: effectiveEmployeeUid || 'simulacao',
        employeeName: effectiveEmployeeName || t('employee.defaultName'),
        type,
        recordedAtIso: nowIso,
        timezone: 'Europe/Lisbon',
        source: 'PWA',
        gpsStatus: 'DISPENSA_GPS',
        workplaceId: chosenWorkplace?.id ?? currentActiveWorkplace.workplaceId ?? null,
        workplaceName: chosenWorkplace?.name ?? currentActiveWorkplace.workplaceName ?? null,
        previousWorkplaceId:
          type === 'TRANSFERENCIA_OBRA' ? currentActiveWorkplace.workplaceId : null,
        previousWorkplaceName:
          type === 'TRANSFERENCIA_OBRA' ? currentActiveWorkplace.workplaceName : null,
        verificationMethod: 'SESSAO_PADRAO',
        integrityHash: 'SIMULACAO_TESTE_LOCAL',
        adminUids: [],
      };

      setSimulatedEntries((prev) => [...prev, simEntry]);
      setTransferSelectorOpen(false);
      setErrorMessage(null);
      setLastSuccess({
        label: `${formatTimeEntryLabel(type, language)} [${tx('TESTE', 'TEST')}]`,
        recordedAtIso: nowIso,
        gpsCapturedAtIso: null,
        hash: 'SIMULACAO_TESTE_LOCAL',
        gpsStatus: 'DISPENSA_GPS',
        workplaceName: simEntry.workplaceName ?? null,
        previousWorkplaceName: simEntry.previousWorkplaceName ?? null,
        distanceMeters: null,
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        isSimulation: true,
      });
    },
    [
      candidateWorkplaces,
      company,
      currentActiveWorkplace.workplaceId,
      currentActiveWorkplace.workplaceName,
      effectiveEmployeeName,
      effectiveEmployeeUid,
      language,
      selectedMainWorkplaceId,
      selectedTransferTargetId,
      t,
      transferDestinationOptions,
      tx,
      workplaces,
    ]
  );

  const submitPunchDirectly = useCallback(
    async (type: TimeEntryType, explicitWorkplaceId?: string) => {
      if (!company) return;

      if (isImpersonating) {
        if (!simulationMode) {
          setErrorMessage(
            isRealMutationAllowed(true, language).reason ??
              tx(
                'Marcações reais bloqueadas durante acesso administrativo.',
                'Real time entries are blocked during administrative view.'
              )
          );
          return;
        }
        appendSimulatedPunch(type, explicitWorkplaceId);
        return;
      }

      if (!profile?.companyId) return;

      const mutationCheck = isRealMutationAllowed(isImpersonating, language);
      if (!mutationCheck.allowed) {
        setErrorMessage(mutationCheck.reason);
        return;
      }

      let resolvedTargetWorkplaceId = '';
      if (type === 'TRANSFERENCIA_OBRA') {
        resolvedTargetWorkplaceId =
          explicitWorkplaceId ||
          selectedTransferTargetId ||
          transferDestinationOptions[0]?.id ||
          '';
        if (!resolvedTargetWorkplaceId) {
          setErrorMessage(
            tx(
              'Selecione o local de destino para transferir.',
              'Select a destination site to transfer.'
            )
          );
          return;
        }
      } else if (type === 'ENTRADA') {
        resolvedTargetWorkplaceId =
          explicitWorkplaceId ||
          selectedMainWorkplaceId ||
          (candidateWorkplaces.length === 1 ? candidateWorkplaces[0].id : '');
      } else if (currentActiveWorkplace.workplaceId) {
        resolvedTargetWorkplaceId = currentActiveWorkplace.workplaceId;
      }

      setSubmittingType(type);
      setErrorMessage(null);

      const requestId = generateClientRequestId();

      try {
        // Captura GPS silenciosa em paralelo com sincronização do relógio do servidor (caso ainda não calibrado)
        const [gpsOutcome] = await Promise.all([
          tryCaptureGpsSilently({ timeoutMs: DEFAULT_GPS_TIMEOUT_MS }),
          hasServerClockSync() ? Promise.resolve(null) : syncServerClock(),
        ]);
        const capturedGps = gpsOutcome.gps;
        const syncedGpsTimestamps = capturedGps
          ? getServerSynchronizedTimestampIso(capturedGps.capturedAtIso, Date.now())
          : null;

        await assertActiveDeviceSession(profile.uid);

        logApiRequestDiagnostics({
          path: '/api/time-entries/prepare',
          method: 'POST',
          context: 'ClockInPage.submitPunchDirectly',
          outcome: 'attempt',
        });

        const prepared = await apiRequest<PreparedTimeEntryResponse>('/api/time-entries/prepare', {
          method: 'POST',
          body: JSON.stringify({
            companyId: profile.companyId,
            type,
            source: 'PWA',
            clientRequestId: requestId,
            targetWorkplaceId: resolvedTargetWorkplaceId || undefined,
            ...(capturedGps && syncedGpsTimestamps
              ? {
                  gps: {
                    latitude: capturedGps.latitude,
                    longitude: capturedGps.longitude,
                    accuracyMeters: capturedGps.accuracyMeters,
                    capturedAtIso: syncedGpsTimestamps.capturedAtIso,
                    clientNowIso: syncedGpsTimestamps.clientNowIso,
                  },
                }
              : {}),
          }),
        });

        logApiRequestDiagnostics({
          path: '/api/time-entries/prepare',
          method: 'POST',
          context: 'ClockInPage.submitPunchDirectly',
          outcome: 'success',
        });

        const safeEmployeeName =
          profile.fullName.trim().slice(0, 140).length >= 2
            ? profile.fullName.trim().slice(0, 140)
            : 'Colaborador';
        const safeWorkplaceName = prepared.workplaceName?.trim()
          ? prepared.workplaceName.trim().slice(0, 120)
          : null;
        const safePreviousWorkplaceName = prepared.previousWorkplaceName?.trim()
          ? prepared.previousWorkplaceName.trim().slice(0, 120)
          : null;
        const safeAdminUids = (company.adminUids ?? [])
          .filter(
            (uid): uid is string => typeof uid === 'string' && uid.length > 0 && uid.length <= 128
          )
          .slice(0, 25);

        const newEntryPayload = {
          companyId: prepared.companyId,
          employeeUid: profile.uid,
          employeeName: safeEmployeeName,
          type: prepared.type,
          recordedAtIso: prepared.recordedAtIso,
          gpsCapturedAtIso: prepared.gpsCapturedAtIso ?? capturedGps?.capturedAtIso ?? null,
          timezone: prepared.timezone,
          source: prepared.source,
          gpsStatus: prepared.gpsStatus,
          geofenceStatus: prepared.geofenceStatus,
          latitude: prepared.latitude,
          longitude: prepared.longitude,
          accuracyMeters: prepared.accuracyMeters,
          workplaceId: prepared.workplaceId,
          workplaceName: safeWorkplaceName,
          previousWorkplaceId: prepared.previousWorkplaceId ?? null,
          previousWorkplaceName: safePreviousWorkplaceName,
          distanceMeters: prepared.distanceMeters,
          geofenceRadiusMeters: prepared.geofenceRadiusMeters,
          verificationMethod: 'SESSAO_PADRAO' as const,
          biometricCredentialId: null,
          biometricVerifiedAtIso: null,
          integrityHash: prepared.integrityHash,
          adminUids: safeAdminUids,
        };

        let docId = '';
        await assertActiveDeviceSession(profile.uid);
        try {
          const ref = await addDoc(collection(db, 'timeEntries'), {
            ...newEntryPayload,
            createdAt: serverTimestamp(),
          });
          docId = ref.id;
        } catch (err) {
          await apiRequest('/api/time-entries/cancel', {
            method: 'POST',
            body: JSON.stringify({
              companyId: profile.companyId,
              clientRequestId: requestId,
              integrityHash: prepared.integrityHash,
            }),
          }).catch(() => undefined);
          handleFirestoreError(err, OperationType.CREATE, 'timeEntries');
        }

        await apiRequest('/api/time-entries/confirm', {
          method: 'POST',
          body: JSON.stringify({
            companyId: profile.companyId,
            clientRequestId: requestId,
            integrityHash: prepared.integrityHash,
            timeEntryId: docId,
          }),
        }).catch(() => undefined);

        if (prepared.type === 'TRANSFERENCIA_OBRA' && prepared.workplaceId) {
          try {
            await addDoc(collection(db, 'workplaceTransfers'), {
              companyId: prepared.companyId,
              employeeUid: profile.uid,
              employeeName: safeEmployeeName,
              dateKey: prepared.dateKey || getLisbonDateKey(prepared.recordedAtIso),
              transferredAtIso: prepared.recordedAtIso,
              fromWorkplaceId: prepared.previousWorkplaceId ?? null,
              fromWorkplaceName: safePreviousWorkplaceName,
              toWorkplaceId: prepared.workplaceId,
              toWorkplaceName: safeWorkplaceName || tx('Obra destino', 'Destination site'),
              timeEntryId: docId || requestId,
              latitude: prepared.latitude,
              longitude: prepared.longitude,
              accuracyMeters: prepared.accuracyMeters,
              actorUid: profile.uid,
              actorName: safeEmployeeName,
              adminUids: safeAdminUids,
              createdAt: serverTimestamp(),
            });
          } catch (err) {
            console.warn('[LT7 Ponto] Falha ao registar transferência complementar:', err);
          }
        }

        const gpsAuditSuffix =
          prepared.type === 'TRANSFERENCIA_OBRA'
            ? ` ${prepared.previousWorkplaceName ?? 'Origem'} → ${prepared.workplaceName ?? 'Destino'}${
                prepared.accuracyMeters !== null ? ` (±${prepared.accuracyMeters} m)` : ''
              }.`
            : prepared.gpsStatus === 'VALIDADO_PERIMETRO' && prepared.workplaceName
              ? ` Local: ${prepared.workplaceName} (${prepared.distanceMeters ?? 0} m${
                  prepared.accuracyMeters !== null ? `, ±${prepared.accuracyMeters} m` : ''
                }).`
              : typeof prepared.latitude === 'number' && typeof prepared.longitude === 'number'
                ? ` GPS: ${formatCoordinatesPT(prepared.latitude, prepared.longitude)} (±${prepared.accuracyMeters ?? 0} m).`
                : ' Sem captura GPS.';

        try {
          await recordAuditEntry({
            companyId: profile.companyId,
            actorUid: profile.uid,
            actorRole: profile.role,
            actorName: profile.fullName,
            actorUsername: profile.username,
            action:
              prepared.type === 'TRANSFERENCIA_OBRA'
                ? 'TRANSFERENCIA_OBRA_REGISTADA'
                : `PONTO_${type}`,
            targetCollection: 'timeEntries',
            targetId: docId || requestId,
            summary:
              `Marcação imutável (${formatTimeEntryLabel(type, 'pt')}) registada via PWA.${gpsAuditSuffix}`.slice(
                0,
                295
              ),
            adminUids: safeAdminUids,
          });
        } catch (auditErr) {
          console.warn('[LT7 Ponto] Falha ao registar auditoria da marcação:', auditErr);
        }

        setTodayEntries((prev) =>
          [
            ...prev,
            {
              id: docId || requestId,
              ...newEntryPayload,
            },
          ].sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso))
        );

        setTransferSelectorOpen(false);
        setLastSuccess({
          label: formatTimeEntryLabel(type, language),
          recordedAtIso: prepared.recordedAtIso,
          gpsCapturedAtIso: prepared.gpsCapturedAtIso ?? capturedGps?.capturedAtIso ?? null,
          hash: prepared.integrityHash,
          gpsStatus: prepared.gpsStatus,
          workplaceName: prepared.workplaceName,
          previousWorkplaceName: prepared.previousWorkplaceName,
          distanceMeters: prepared.distanceMeters,
          latitude: prepared.latitude,
          longitude: prepared.longitude,
          accuracyMeters: prepared.accuracyMeters,
        });

        void loadTodayEntries();
      } catch (err) {
        logApiRequestDiagnostics({
          path: '/api/time-entries/prepare',
          method: 'POST',
          context: 'ClockInPage.submitPunchDirectly',
          outcome: 'error',
          error: err,
        });
        if (err instanceof ApiError && err.code === 'INVALID_PUNCH_SEQUENCE') {
          void loadTodayEntries();
        }
        setErrorMessage(formatPunchSubmissionError(err, tx, t('punch.error.generic')));
      } finally {
        setSubmittingType(null);
      }
    },
    [
      appendSimulatedPunch,
      candidateWorkplaces,
      company,
      currentActiveWorkplace.workplaceId,
      isImpersonating,
      language,
      loadTodayEntries,
      profile,
      selectedMainWorkplaceId,
      selectedTransferTargetId,
      simulationMode,
      t,
      transferDestinationOptions,
      tx,
    ]
  );

  const handleSelectPunchAction = (type: TimeEntryType, explicitWorkplaceId?: string) => {
    if (
      !company ||
      !allowedNextTypes.includes(type) ||
      submittingType !== null ||
      outOfScheduleConfirm !== null
    ) {
      return;
    }

    setErrorMessage(null);

    if (isImpersonating && !simulationMode) {
      setErrorMessage(
        isRealMutationAllowed(true, language).reason ??
          tx(
            'Marcações reais bloqueadas durante acesso administrativo.',
            'Real time entries are blocked during administrative view.'
          )
      );
      return;
    }

    const scheduleCheck = evaluatePunchAgainstSchedule({
      type,
      schedule: employeeSchedule,
      now: new Date(nowMs),
      language,
    });

    if (scheduleCheck.isOutsideSchedule) {
      setOutOfScheduleConfirm({
        type,
        explicitWorkplaceId,
        check: scheduleCheck,
      });
      return;
    }

    void submitPunchDirectly(type, explicitWorkplaceId);
  };

  const displayName = effectiveEmployeeName || profile?.fullName || t('employee.defaultName');

  const currentWorkplaceDisplay =
    currentActiveWorkplace.workplaceName ??
    (candidateWorkplaces.length === 1
      ? candidateWorkplaces[0].name
      : (candidateWorkplaces.find((w) => w.id === selectedMainWorkplaceId)?.name ?? null));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {!company && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            {tx(
              'Nenhuma empresa selecionada no momento. Selecione uma empresa antes de visualizar ou registar marcações.',
              'No company selected right now. Select a company before viewing or recording time entries.'
            )}
          </span>
        </div>
      )}

      {isImpersonating && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {simulationMode ? (
                <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              )}
              <div>
                <p className="font-bold text-amber-950">
                  {simulationMode
                    ? tx(
                        'Modo Simulação ativo [TESTE — Não gravado]',
                        'Simulation mode active [TEST — Not saved]'
                      )
                    : tx(
                        'Marcações reais bloqueadas em acesso administrativo',
                        'Real punches blocked in administrative view'
                      )}
                </p>
                <p className="mt-0.5 text-amber-900">
                  {simulationMode
                    ? tx(
                        'As marcações testadas ficam apenas nesta sessão local para validar a sequência e o cronómetro.',
                        'Tested entries stay in this local session only to validate sequence and timer.'
                      )
                    : tx(
                        'Por segurança, o Superadministrador não pode gravar marcações reais na conta do funcionário.',
                        'For security, Superadmin cannot write real entries on an employee account.'
                      )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {simulationMode && simulatedEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSimulatedEntries([]);
                    setLastSuccess(null);
                    setErrorMessage(null);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{tx('Reiniciar teste', 'Reset test')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSimulationMode((prev) => !prev);
                  setErrorMessage(null);
                  setLastSuccess(null);
                }}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                  simulationMode
                    ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                <span>
                  {simulationMode
                    ? tx('Voltar a só leitura', 'Back to read-only')
                    : tx('Ativar simulação [TESTE]', 'Enable simulation [TEST]')}
                </span>
              </button>
            </div>
          </div>
        </section>
      )}

      {isPendingAccount && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
          <span>
            {tx(
              'Este funcionário ainda está com acesso pendente de ativação pelo administrador. O histórico real será preenchido assim que iniciar sessão.',
              'This employee access is still pending administrator activation. Real history will populate once they sign in.'
            )}
          </span>
        </div>
      )}

      {/* Cartão compacto escuro LT7 com saudação + cronómetro ao vivo */}
      <section className="rounded-3xl bg-[#020D2B] p-5 text-white shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate text-xs font-medium text-sky-200/80">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span className="truncate">{company?.name ?? t('app.name')}</span>
            </p>
            <h1 className="mt-0.5 truncate text-xl font-bold tracking-tight text-white">
              {tx('Olá, {name}', 'Hello, {name}', { name: displayName })}
            </h1>
          </div>

          <span
            className={`text-xs font-semibold ${getLiveStatusTextClass(liveWorkdayState.status)}`}
          >
            {liveWorkdayState.statusLabel}
          </span>
        </div>

        <div className="mt-5 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-4 sm:flex-row">
          <div className="text-center sm:text-left">
            <p className="flex items-center justify-center gap-1.5 text-xs font-medium text-sky-200/80 sm:justify-start">
              <Timer className="h-3.5 w-3.5 text-sky-400" />
              <span>{t('punch.workedToday')}</span>
            </p>
            <p
              data-testid="live-worked-stopwatch"
              className="mt-1 font-mono text-4xl font-bold tracking-tight text-white tabular-nums sm:text-5xl"
            >
              {liveWorkdayState.formattedWorkedHHMMSS}
            </p>
            {liveWorkdayState.pausedSeconds > 0 && (
              <p className="mt-1 text-xs text-sky-200/75 tabular-nums">
                {tx('Pausas hoje', 'Breaks today')}: {liveWorkdayState.formattedPausedHHMMSS}
              </p>
            )}
          </div>

          <div className="text-center sm:text-right">
            <p className="font-mono text-lg font-semibold text-sky-100 tabular-nums">
              {formatTime24PT(new Date(nowMs), true, language)}
            </p>
            <p className="text-xs text-sky-200/70">Europe/Lisbon</p>
            <div className="sr-only">
              <LisbonClock />
            </div>
          </div>
        </div>
      </section>

      {/* Cartão focal único de marcação — mostra apenas os botões necessários ao estado */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="text-center">
          {loadingToday && !(isImpersonating && simulationMode) ? (
            <div className="inline-flex items-center gap-2 py-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              <span>
                {tx('A carregar estado da jornada...', 'Loading current shift status...')}
              </span>
            </div>
          ) : (
            <p className="text-sm font-medium text-slate-600">
              {getSequenceGuidanceLabel(lastTodayEntry?.type ?? null, language)}
            </p>
          )}
        </div>

        {/* Seleção opcional de obra na entrada quando existem múltiplas obras configuradas */}
        {allowedNextTypes.includes('ENTRADA') &&
          !currentActiveWorkplace.workplaceId &&
          candidateWorkplaces.length > 0 && (
            <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-slate-700">
                <HardHat className="h-4 w-4 shrink-0 text-indigo-600" />
                <span className="font-semibold text-slate-800">
                  {candidateWorkplaces.length === 1
                    ? candidateWorkplaces[0].name
                    : t('punch.workplace.label')}
                </span>
              </div>
              {candidateWorkplaces.length > 1 && (
                <select
                  aria-label={t('punch.workplace.select')}
                  value={selectedMainWorkplaceId}
                  onChange={(e) => setSelectedMainWorkplaceId(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 sm:w-64"
                >
                  <option value="">
                    {tx('Sem local selecionado (opcional)', 'No site selected (optional)')}
                  </option>
                  {candidateWorkplaces.map((wp) => (
                    <option key={wp.id} value={wp.id}>
                      {wp.name}
                      {wp.city ? ` (${wp.city})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

        {/* Botões Circulares 3D apenas para as ações válidas neste estado */}
        <div className="mt-5">
          <Circular3DPunchButtons
            allowedTypes={allowedNextTypes}
            busyType={submittingType}
            disabled={
              (loadingToday && !(isImpersonating && simulationMode)) ||
              !company ||
              (isImpersonating && !simulationMode)
            }
            onSelect={(type) => handleSelectPunchAction(type)}
          />
        </div>

        {/* Transferência inline compacta apenas quando em trabalho e com outras obras */}
        {allowedNextTypes.includes('TRANSFERENCIA_OBRA') &&
          transferDestinationOptions.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <HardHat className="h-3.5 w-3.5 text-indigo-600" />
                  <span>
                    {currentWorkplaceDisplay
                      ? `${t('punch.workplace.label')}: ${currentWorkplaceDisplay}`
                      : t('punch.workplace.none')}
                  </span>
                </span>

                <button
                  type="button"
                  disabled={submittingType !== null || loadingToday}
                  onClick={() => setTransferSelectorOpen((prev) => !prev)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>{t('punch.workplace.transfer')}</span>
                </button>
              </div>

              {transferSelectorOpen && (
                <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3 sm:flex-row sm:items-center">
                  <select
                    aria-label={t('punch.workplace.select')}
                    value={selectedTransferTargetId}
                    onChange={(e) => setSelectedTransferTargetId(e.target.value)}
                    className="min-h-[40px] flex-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                  >
                    {transferDestinationOptions.map((wp) => (
                      <option key={wp.id} value={wp.id}>
                        {wp.name}
                        {wp.city ? ` (${wp.city})` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedTransferTargetId || submittingType !== null}
                    onClick={() =>
                      handleSelectPunchAction('TRANSFERENCIA_OBRA', selectedTransferTargetId)
                    }
                    className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {submittingType === 'TRANSFERENCIA_OBRA' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <span>{t('punch.workplace.transferConfirm')}</span>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

        {errorMessage && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <span className="min-w-0 flex-1 break-words">{errorMessage}</span>
          </div>
        )}

        {lastSuccess && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-950">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div className="space-y-1">
                <p className="font-bold tabular-nums">
                  {lastSuccess.label} · {formatDateTimePT(lastSuccess.recordedAtIso, language)}
                </p>
                {lastSuccess.previousWorkplaceName && lastSuccess.workplaceName && (
                  <p className="text-xs font-semibold text-indigo-800">
                    {lastSuccess.previousWorkplaceName} → {lastSuccess.workplaceName}
                  </p>
                )}
                {!lastSuccess.isSimulation && (
                  <p className="flex items-center gap-1.5 text-xs text-emerald-900 tabular-nums">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>
                      {formatGpsStatusLabel(
                        lastSuccess.gpsStatus,
                        lastSuccess.workplaceName,
                        lastSuccess.distanceMeters,
                        language
                      )}
                      {typeof lastSuccess.latitude === 'number' &&
                      typeof lastSuccess.longitude === 'number'
                        ? ` · ${formatCoordinatesPT(lastSuccess.latitude, lastSuccess.longitude)}`
                        : ''}
                    </span>
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Marcações de hoje */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-bold text-slate-900">
              {isImpersonating && simulationMode
                ? tx('Marcações simuladas [TESTE]', 'Simulated entries [TEST]')
                : t('punch.todaySummary')}
            </h2>
          </div>
          {!(isImpersonating && simulationMode) && (
            <button
              type="button"
              disabled={loadingToday}
              onClick={() => void loadTodayEntries()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingToday ? 'animate-spin' : ''}`} />
              <span>{t('app.refresh')}</span>
            </button>
          )}
        </div>

        {loadingToday && !(isImpersonating && simulationMode) ? (
          <div className="flex items-center gap-2 pt-4 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{t('app.loading')}</span>
          </div>
        ) : displayedEntries.length === 0 ? (
          <p className="pt-4 text-xs text-slate-500">{t('punch.todayEmpty')}</p>
        ) : (
          <ul className="divide-y divide-slate-100 pt-2">
            {displayedEntries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {formatTimeEntryLabel(entry.type, language)}
                    {entry.workplaceName ? ` · ${entry.workplaceName}` : ''}
                  </p>
                  <p className="truncate text-xs text-slate-500 tabular-nums">
                    {entry.integrityHash === 'SIMULACAO_TESTE_LOCAL'
                      ? tx('Simulação local (não gravada)', 'Local simulation (not saved)')
                      : formatGpsStatusLabel(
                          entry.gpsStatus,
                          entry.workplaceName,
                          entry.distanceMeters,
                          language
                        )}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-slate-800 tabular-nums">
                  {formatTime24PT(entry.recordedAtIso, true, language)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Confirmação apenas quando a batida ocorre fora do horário previsto */}
      {outOfScheduleConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="out-of-schedule-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 pb-safe-modal shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div>
                  <p className="text-sm font-semibold text-amber-700">
                    {t('punch.scheduleConfirmTitle')}
                  </p>
                  <h2 id="out-of-schedule-title" className="mt-1 text-lg font-bold text-slate-900">
                    {formatTimeEntryLabel(outOfScheduleConfirm.type, language)}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                aria-label={t('app.close')}
                onClick={() => setOutOfScheduleConfirm(null)}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              {outOfScheduleConfirm.check.message}
            </p>

            <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  const pending = outOfScheduleConfirm;
                  setOutOfScheduleConfirm(null);
                  void submitPunchDirectly(pending.type, pending.explicitWorkplaceId);
                }}
                className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700"
              >
                {t('punch.scheduleConfirmProceed')}
              </button>
              <button
                type="button"
                onClick={() => setOutOfScheduleConfirm(null)}
                className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
              >
                {t('app.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
