import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getCurrentLisbonDateKey, roundEur } from '../../shared/workdayEngine';
import { db } from '../config/firebase';
import { recordAuditEntry } from './audit';
import { assertActiveDeviceSession } from './sessionGuard';
import {
  CompensationChangeScope,
  CompensationRateRecord,
  EmployeeRecord,
  UserRole,
} from '../types/domain';
import { formatCurrencyEUR } from '../utils/formatters';

export interface ApplyCompensationParams {
  companyId: string;
  companyNormalRateEur?: number;
  companyOvertimeRateEur?: number;
  employees: EmployeeRecord[];
  existingRates?: CompensationRateRecord[];
  normalHourlyRateEur: number;
  overtimeHourlyRateEur: number;
  effectiveFromDate: string; // YYYY-MM-DD
  scope: CompensationChangeScope;
  scopeLabel?: string;
  reason?: string;
  adminUids: string[];
  actor: {
    uid: string;
    role: UserRole;
    fullName: string;
    username?: string;
  };
}

export async function applyCompensationRateUpdate(
  params: ApplyCompensationParams
): Promise<{ updatedCount: number }> {
  const {
    companyId,
    companyNormalRateEur = 8.5,
    companyOvertimeRateEur = 12.75,
    employees,
    normalHourlyRateEur,
    overtimeHourlyRateEur,
    effectiveFromDate,
    scope,
    scopeLabel,
    reason,
    adminUids,
    actor,
  } = params;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFromDate)) {
    throw new Error('Indique uma data de início de validade válida (AAAA-MM-DD).');
  }
  if (employees.length === 0) {
    throw new Error('Selecione pelo menos um funcionário para aplicar a alteração.');
  }

  const nextNormal = roundEur(normalHourlyRateEur);
  const nextOvertime = roundEur(overtimeHourlyRateEur);
  if (nextNormal < 0 || nextNormal > 5000 || nextOvertime < 0 || nextOvertime > 5000) {
    throw new Error('Os valores por hora devem situar-se entre 0,00 € e 5 000,00 €.');
  }

  await assertActiveDeviceSession(actor.uid);

  let existingRates = params.existingRates;
  if (!existingRates) {
    const snap = await getDocs(
      query(collection(db, 'compensationRates'), where('companyId', '==', companyId))
    );
    existingRates = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as CompensationRateRecord)
      .filter((r) => r.companyId === companyId);
  }

  const todayKey = getCurrentLisbonDateKey();
  const safeAdminUids = Array.from(
    new Set(
      (adminUids ?? []).filter(
        (uid): uid is string =>
          typeof uid === 'string' &&
          uid.length >= 1 &&
          uid.length <= 128 &&
          /^[a-zA-Z0-9_-]+$/.test(uid)
      )
    )
  ).slice(0, 25);
  const cleanReason = reason?.trim().slice(0, 300) || undefined;
  const cleanScopeLabel = scopeLabel?.trim().slice(0, 140) || undefined;

  for (const emp of employees) {
    const empHistory = existingRates.filter(
      (r) => r.employeeId === emp.id || (emp.uid && r.employeeUid === emp.uid)
    );
    const hasPriorRecordBeforeOrOnEffective = empHistory.some(
      (r) => r.effectiveFromDate <= effectiveFromDate
    );

    const prevNormal =
      typeof emp.normalHourlyRateEur === 'number' ? emp.normalHourlyRateEur : companyNormalRateEur;
    const prevOvertime =
      typeof emp.overtimeHourlyRateEur === 'number'
        ? emp.overtimeHourlyRateEur
        : companyOvertimeRateEur;

    // Preservar o valor histórico anterior num registo base se não existir histórico prévio
    // antes da data de início de validade, evitando qualquer modificação retroativa.
    if (!hasPriorRecordBeforeOrOnEffective && effectiveFromDate > '2000-01-01') {
      const baselineRef = doc(collection(db, 'compensationRates'));
      await setDoc(baselineRef, {
        companyId,
        employeeId: emp.id,
        employeeUid: emp.uid,
        employeeName: emp.fullName,
        normalHourlyRateEur: roundEur(prevNormal),
        overtimeHourlyRateEur: roundEur(prevOvertime),
        effectiveFromDate: '2000-01-01',
        previousNormalRateEur: null,
        previousOvertimeRateEur: null,
        scope: 'INDIVIDUAL',
        scopeLabel: 'Registo histórico base preservado',
        reason: 'Preservação automática da remuneração anterior à primeira alteração datada.',
        actorUid: actor.uid,
        actorName: actor.fullName.slice(0, 140),
        ...(actor.username ? { actorUsername: actor.username } : {}),
        adminUids: safeAdminUids,
        createdAt: serverTimestamp(),
      });
    }

    const rateRef = doc(collection(db, 'compensationRates'));
    await setDoc(rateRef, {
      companyId,
      employeeId: emp.id,
      employeeUid: emp.uid,
      employeeName: emp.fullName,
      normalHourlyRateEur: nextNormal,
      overtimeHourlyRateEur: nextOvertime,
      effectiveFromDate,
      previousNormalRateEur: roundEur(prevNormal),
      previousOvertimeRateEur: roundEur(prevOvertime),
      scope,
      ...(cleanScopeLabel ? { scopeLabel: cleanScopeLabel } : {}),
      ...(cleanReason ? { reason: cleanReason } : {}),
      actorUid: actor.uid,
      actorName: actor.fullName.slice(0, 140),
      ...(actor.username ? { actorUsername: actor.username } : {}),
      adminUids: safeAdminUids,
      createdAt: serverTimestamp(),
    });

    // Atualizar o espelho atual na ficha do funcionário apenas se a data já estiver em vigor
    if (effectiveFromDate <= todayKey) {
      await updateDoc(doc(db, 'employees', emp.id), {
        normalHourlyRateEur: nextNormal,
        overtimeHourlyRateEur: nextOvertime,
        rateEffectiveFrom: effectiveFromDate,
        updatedAt: serverTimestamp(),
      });
    }
  }

  const scopeSummary =
    scope === 'INDIVIDUAL'
      ? employees[0].fullName
      : `${employees.length} colaborador(es) [${scope}${cleanScopeLabel ? `: ${cleanScopeLabel}` : ''}]`;

  await recordAuditEntry({
    companyId,
    actorUid: actor.uid,
    actorRole: actor.role,
    actorName: actor.fullName,
    actorUsername: actor.username,
    action: scope === 'INDIVIDUAL' ? 'REMUNERACAO_ATUALIZADA' : 'REMUNERACAO_ATUALIZADA_LOTE',
    targetCollection: 'compensationRates',
    targetId: employees.length === 1 ? employees[0].id : companyId,
    summary:
      `Remuneração (${formatCurrencyEUR(nextNormal)}/h normal, ${formatCurrencyEUR(nextOvertime)}/h extra) aplicada a ${scopeSummary} a partir de ${effectiveFromDate}.`.slice(
        0,
        295
      ),
    adminUids: safeAdminUids,
  });

  return { updatedCount: employees.length };
}
