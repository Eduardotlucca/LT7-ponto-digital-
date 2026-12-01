import { doc, getDocFromServer } from 'firebase/firestore';
import {
  SESSION_LOGGED_OUT_MARKER,
  SESSION_REPLACED_MESSAGE_PT,
  SESSION_REQUIRED_MESSAGE_PT,
  SESSION_VALIDATION_UNAVAILABLE_MESSAGE_PT,
  isValidSessionTokenFormat,
} from '../../shared/sessionControl';
import { auth, db } from '../config/firebase';
import { notifySessionReplaced } from './api';
import { getStoredDeviceSessionId } from './session';

export class SessionGuardError extends Error {
  code: 'SESSION_REPLACED' | 'SESSION_REQUIRED' | 'SESSION_VALIDATION_UNAVAILABLE';

  constructor(
    message: string,
    code: 'SESSION_REPLACED' | 'SESSION_REQUIRED' | 'SESSION_VALIDATION_UNAVAILABLE'
  ) {
    super(message);
    this.name = 'SessionGuardError';
    this.code = code;
  }
}

export async function assertActiveDeviceSession(
  expectedUid?: string | null
): Promise<{ uid: string; sessionId: string }> {
  const currentUser = auth.currentUser;
  const uid = expectedUid || currentUser?.uid || '';
  if (!currentUser || !uid || (expectedUid && currentUser.uid !== expectedUid)) {
    notifySessionReplaced(SESSION_REQUIRED_MESSAGE_PT);
    throw new SessionGuardError(SESSION_REQUIRED_MESSAGE_PT, 'SESSION_REQUIRED');
  }

  const localSessionId = getStoredDeviceSessionId(uid);
  if (!localSessionId || !isValidSessionTokenFormat(localSessionId)) {
    notifySessionReplaced(SESSION_REQUIRED_MESSAGE_PT);
    throw new SessionGuardError(SESSION_REQUIRED_MESSAGE_PT, 'SESSION_REQUIRED');
  }

  let snap;
  try {
    snap = await getDocFromServer(doc(db, 'userSessions', uid));
  } catch (err) {
    const firebaseCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (firebaseCode === 'permission-denied' || firebaseCode === 'unauthenticated') {
      notifySessionReplaced(SESSION_REQUIRED_MESSAGE_PT);
      throw new SessionGuardError(SESSION_REQUIRED_MESSAGE_PT, 'SESSION_REQUIRED');
    }
    throw new SessionGuardError(
      SESSION_VALIDATION_UNAVAILABLE_MESSAGE_PT,
      'SESSION_VALIDATION_UNAVAILABLE'
    );
  }

  if (!snap.exists()) {
    notifySessionReplaced(SESSION_REPLACED_MESSAGE_PT);
    throw new SessionGuardError(SESSION_REPLACED_MESSAGE_PT, 'SESSION_REPLACED');
  }

  const data = snap.data() as { activeSessionId?: unknown };
  const serverSessionId = typeof data?.activeSessionId === 'string' ? data.activeSessionId : '';

  if (
    !serverSessionId ||
    serverSessionId === SESSION_LOGGED_OUT_MARKER ||
    serverSessionId !== localSessionId
  ) {
    notifySessionReplaced(SESSION_REPLACED_MESSAGE_PT);
    throw new SessionGuardError(SESSION_REPLACED_MESSAGE_PT, 'SESSION_REPLACED');
  }

  return { uid, sessionId: localSessionId };
}
