import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError } from '../config/firebase';
import { apiRequest } from '../services/api';
import { recordAuditEntry } from '../services/audit';
import { OperationType, PushSubscriptionRecord } from '../types/domain';

export type PushPermissionState = NotificationPermission | 'unsupported';

export interface ReminderSyncStatus {
  enabled: boolean;
  graceMinutes: number;
  scheduleName: string | null;
  startTime: string | null;
  endTime: string | null;
  workDays: string[];
  hasEntradaToday: boolean;
  hasSaidaToday: boolean;
  overdueType: 'ENTRADA' | 'SAIDA' | null;
  subscriptionCount: number;
  staleSubscriptionCount: number;
}

export interface PushTestResponse {
  sentCount: number;
  failedCount: number;
  expiredSubDocIds: string[];
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermission(): PushPermissionState {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

export function suggestPushDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Dispositivo PWA';
  const ua = navigator.userAgent;
  if (/iphone/i.test(ua)) return 'iPhone · Safari PWA';
  if (/ipad/i.test(ua)) return 'iPad · Safari PWA';
  if (/android/i.test(ua)) return 'Android · Chrome PWA';
  if (/mac/i.test(ua)) return 'Mac · Navegador';
  if (/windows/i.test(ua)) return 'Windows · Navegador';
  return 'Dispositivo PWA';
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  return uint8ArrayToBase64Url(new Uint8Array(buffer));
}

export async function computePushSubDocId(uid: string, endpoint: string): Promise<string> {
  const data = new TextEncoder().encode(`${uid}|${endpoint}`);
  const hash = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extractSubscriptionKeys(sub: PushSubscription): {
  endpoint: string;
  p256dh: string;
  auth: string;
} {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh || arrayBufferToBase64Url(sub.getKey('p256dh'));
  const auth = json.keys?.auth || arrayBufferToBase64Url(sub.getKey('auth'));
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('O navegador não devolveu chaves de encriptação Web Push válidas.');
  }
  return {
    endpoint: sub.endpoint,
    p256dh,
    auth,
  };
}

function normalizeLabel(label: string | undefined, fallback: string, max: number): string {
  const cleaned = (label ?? '').trim().slice(0, max);
  if (cleaned.length >= 2) return cleaned;
  return fallback;
}

async function upsertSubscriptionDoc(params: {
  uid: string;
  companyId: string;
  employeeName: string;
  adminUids: string[];
  deviceLabel: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  vapidPublicKey: string;
}): Promise<string> {
  const subDocId = await computePushSubDocId(params.uid, params.endpoint);
  const subRef = doc(db, 'pushSubscriptions', subDocId);
  const safeAdminUids = params.adminUids.length > 0 ? params.adminUids.slice(0, 10) : [params.uid];
  const safeName = normalizeLabel(params.employeeName, 'Colaborador', 140);
  const safeDeviceLabel = normalizeLabel(params.deviceLabel, suggestPushDeviceLabel(), 80);

  try {
    const existing = await getDoc(subRef);
    if (existing.exists()) {
      await updateDoc(subRef, {
        employeeName: safeName,
        endpoint: params.endpoint,
        p256dh: params.p256dh,
        auth: params.auth,
        vapidPublicKey: params.vapidPublicKey,
        deviceLabel: safeDeviceLabel,
        enabled: true,
        adminUids: safeAdminUids,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(subRef, {
        companyId: params.companyId,
        ownerUid: params.uid,
        employeeName: safeName,
        endpoint: params.endpoint,
        p256dh: params.p256dh,
        auth: params.auth,
        vapidPublicKey: params.vapidPublicKey,
        deviceLabel: safeDeviceLabel,
        enabled: true,
        adminUids: safeAdminUids,
        lastNotifiedAtIso: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `pushSubscriptions/${subDocId}`);
  }

  return subDocId;
}

export async function fetchVapidPublicKey(): Promise<string> {
  const data = await apiRequest<{ publicKey: string }>('/api/push/vapid-public-key');
  if (!data.publicKey) {
    throw new Error('Chave pública VAPID indisponível no servidor.');
  }
  return data.publicKey;
}

export async function listMyPushSubscriptions(
  uid: string,
  companyId: string
): Promise<PushSubscriptionRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'pushSubscriptions'), where('ownerUid', '==', uid))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as PushSubscriptionRecord)
      .filter((s) => s.companyId === companyId);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pushSubscriptions');
    return [];
  }
}

export async function syncEmployeeReminderState(companyId: string): Promise<ReminderSyncStatus> {
  return apiRequest<ReminderSyncStatus>('/api/push/sync-reminder-state', {
    method: 'POST',
    body: JSON.stringify({ companyId }),
  });
}

export async function getCurrentBrowserPushEndpoint(): Promise<string | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub?.endpoint ?? null;
  } catch {
    return null;
  }
}

export async function enableDevicePushNotifications(params: {
  uid: string;
  companyId: string;
  employeeName: string;
  adminUids: string[];
  deviceLabel?: string;
}): Promise<{ subDocId: string; endpoint: string; syncStatus: ReminderSyncStatus }> {
  if (!isPushSupported()) {
    if (isIOSDevice() && !isStandaloneMode()) {
      throw new Error(
        'No iPhone ou iPad, instale primeiro a aplicação no ecrã principal ("Partilhar → Adicionar ao ecrã principal") para ativar notificações Push.'
      );
    }
    throw new Error('Este navegador não suporta notificações Push Web.');
  }

  let permission = Notification.permission;
  if (permission !== 'granted') {
    permission = await Notification.requestPermission();
  }
  if (permission === 'denied') {
    throw new Error(
      'Permissão de notificações bloqueada no navegador. Autorize as notificações nas definições do site e tente novamente.'
    );
  }
  if (permission !== 'granted') {
    throw new Error('Autorização de notificações cancelada.');
  }

  const [reg, publicKey] = await Promise.all([
    navigator.serviceWorker.ready,
    fetchVapidPublicKey(),
  ]);

  let subscription = await reg.pushManager.getSubscription();
  if (subscription) {
    const currentAppKey = arrayBufferToBase64Url(subscription.options?.applicationServerKey ?? null);
    if (!currentAppKey || currentAppKey !== publicKey) {
      try {
        await subscription.unsubscribe();
      } catch {
        // Ignora erro caso a subscrição já tenha expirado no serviço Push
      }
      subscription = null;
    }
  }

  if (!subscription) {
    const appServerKey = urlBase64ToUint8Array(publicKey);
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey as unknown as BufferSource,
    });
  }

  const keys = extractSubscriptionKeys(subscription);
  const safeDeviceLabel = normalizeLabel(params.deviceLabel, suggestPushDeviceLabel(), 80);

  const subDocId = await upsertSubscriptionDoc({
    uid: params.uid,
    companyId: params.companyId,
    employeeName: params.employeeName,
    adminUids: params.adminUids,
    deviceLabel: safeDeviceLabel,
    endpoint: keys.endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    vapidPublicKey: publicKey,
  });

  await recordAuditEntry({
    companyId: params.companyId,
    actorUid: params.uid,
    actorRole: 'FUNCIONARIO',
    action: 'NOTIFICACOES_PUSH_ATIVADAS',
    targetCollection: 'pushSubscriptions',
    targetId: subDocId,
    summary: `Notificações Push PWA ativadas no dispositivo "${safeDeviceLabel}".`.slice(0, 290),
    adminUids: params.adminUids,
  });

  const syncStatus = await syncEmployeeReminderState(params.companyId);
  return { subDocId, endpoint: keys.endpoint, syncStatus };
}

export async function syncActivePushIfGranted(params: {
  uid: string;
  companyId: string;
  employeeName: string;
  adminUids: string[];
}): Promise<ReminderSyncStatus> {
  if (isPushSupported() && Notification.permission === 'granted') {
    try {
      const [reg, publicKey] = await Promise.all([
        navigator.serviceWorker.ready,
        fetchVapidPublicKey(),
      ]);
      let subscription = await reg.pushManager.getSubscription();
      if (subscription) {
        const currentAppKey = arrayBufferToBase64Url(
          subscription.options?.applicationServerKey ?? null
        );
        let resubscribed = false;
        if (!currentAppKey || currentAppKey !== publicKey) {
          await subscription.unsubscribe().catch(() => undefined);
          subscription = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
          });
          resubscribed = true;
        }

        const keys = extractSubscriptionKeys(subscription);
        const subDocId = await computePushSubDocId(params.uid, keys.endpoint);
        const existingSnap = await getDoc(doc(db, 'pushSubscriptions', subDocId));
        const existingData = existingSnap.exists()
          ? (existingSnap.data() as PushSubscriptionRecord)
          : null;

        if (
          resubscribed ||
          !existingData ||
          existingData.vapidPublicKey !== publicKey ||
          !existingData.enabled
        ) {
          await upsertSubscriptionDoc({
            uid: params.uid,
            companyId: params.companyId,
            employeeName: params.employeeName,
            adminUids: params.adminUids,
            deviceLabel: existingData?.deviceLabel || suggestPushDeviceLabel(),
            endpoint: keys.endpoint,
            p256dh: keys.p256dh,
            auth: keys.auth,
            vapidPublicKey: publicKey,
          });
        }
      }
    } catch {
      // Sincronização silenciosa em segundo plano não bloqueia a navegação
    }
  }

  return syncEmployeeReminderState(params.companyId);
}

export async function disableDevicePushNotifications(params: {
  uid: string;
  companyId: string;
  adminUids: string[];
  subId?: string;
  endpoint?: string;
  deviceLabel?: string;
}): Promise<ReminderSyncStatus> {
  let targetSubId = params.subId ?? null;

  if (isPushSupported()) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const browserSub = await reg.pushManager.getSubscription();
      if (browserSub && (!params.endpoint || browserSub.endpoint === params.endpoint)) {
        if (!targetSubId) {
          targetSubId = await computePushSubDocId(params.uid, browserSub.endpoint);
        }
        await browserSub.unsubscribe().catch(() => undefined);
      }
    } catch {
      // Continua para remover o registo Firestore mesmo se o browser já não tiver subscrição
    }
  }

  if (targetSubId) {
    try {
      await deleteDoc(doc(db, 'pushSubscriptions', targetSubId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `pushSubscriptions/${targetSubId}`);
    }

    await recordAuditEntry({
      companyId: params.companyId,
      actorUid: params.uid,
      actorRole: 'FUNCIONARIO',
      action: 'NOTIFICACOES_PUSH_DESATIVADAS',
      targetCollection: 'pushSubscriptions',
      targetId: targetSubId,
      summary: `Notificações Push removidas do dispositivo "${params.deviceLabel ?? 'Dispositivo PWA'}".`.slice(
        0,
        290
      ),
      adminUids: params.adminUids,
    });
  }

  return syncEmployeeReminderState(params.companyId);
}

export async function sendTestPushNotification(companyId: string): Promise<PushTestResponse> {
  const result = await apiRequest<PushTestResponse>('/api/push/test', {
    method: 'POST',
    body: JSON.stringify({ companyId }),
  });

  if (result.expiredSubDocIds.length > 0) {
    await Promise.all(
      result.expiredSubDocIds.map((id) =>
        deleteDoc(doc(db, 'pushSubscriptions', id)).catch(() => undefined)
      )
    );
  }

  return result;
}
