import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError } from '../config/firebase';
import { OperationType, UserRole } from '../types/domain';

interface RecordAuditParams {
  companyId: string | null;
  actorUid: string;
  actorRole: UserRole;
  actorName?: string | null;
  actorUsername?: string | null;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  adminUids?: string[];
}

export async function recordAuditEntry(params: RecordAuditParams): Promise<void> {
  const path = 'auditLogs';
  const normalizedUsername = params.actorUsername?.trim().toLowerCase().slice(0, 40) ?? '';
  const validUsername = /^[a-z0-9._-]{3,40}$/.test(normalizedUsername) ? normalizedUsername : '';
  const safeAdminUids = (params.adminUids ?? [])
    .filter((uid): uid is string => typeof uid === 'string' && uid.length > 0 && uid.length <= 128)
    .slice(0, 25);
  const trimmedSummary = params.summary.trim().slice(0, 300);
  const safeSummary = trimmedSummary.length >= 3 ? trimmedSummary : 'Registo de auditoria';

  try {
    await addDoc(collection(db, path), {
      companyId: params.companyId,
      actorUid: params.actorUid,
      actorRole: params.actorRole,
      ...(params.actorName?.trim() ? { actorName: params.actorName.trim().slice(0, 140) } : {}),
      ...(validUsername ? { actorUsername: validUsername } : {}),
      action: params.action.trim().slice(0, 80),
      targetCollection: params.targetCollection.trim().slice(0, 60),
      targetId: params.targetId.trim().slice(0, 128),
      summary: safeSummary,
      adminUids: safeAdminUids,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
