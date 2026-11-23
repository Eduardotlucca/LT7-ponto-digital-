import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError } from '../config/firebase';
import { OperationType, UserRole } from '../types/domain';

interface RecordAuditParams {
  companyId: string | null;
  actorUid: string;
  actorRole: UserRole;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  adminUids?: string[];
}

export async function recordAuditEntry(params: RecordAuditParams): Promise<void> {
  const path = 'auditLogs';
  try {
    await addDoc(collection(db, path), {
      companyId: params.companyId,
      actorUid: params.actorUid,
      actorRole: params.actorRole,
      action: params.action,
      targetCollection: params.targetCollection,
      targetId: params.targetId,
      summary: params.summary,
      adminUids: params.adminUids ?? [],
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
