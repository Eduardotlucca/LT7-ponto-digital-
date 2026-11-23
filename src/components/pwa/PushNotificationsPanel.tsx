import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Loader2,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { PushSubscriptionRecord } from '../../types/domain';
import {
  ReminderSyncStatus,
  disableDevicePushNotifications,
  enableDevicePushNotifications,
  getCurrentBrowserPushEndpoint,
  getNotificationPermission,
  isIOSDevice,
  isPushSupported,
  isStandaloneMode,
  listMyPushSubscriptions,
  sendTestPushNotification,
  suggestPushDeviceLabel,
  syncActivePushIfGranted,
} from '../../utils/pushNotifications';

interface PushNotificationsPanelProps {
  onStatusChange?: (status: ReminderSyncStatus | null) => void;
}

export function PushNotificationsPanel({ onStatusChange }: PushNotificationsPanelProps) {
  const { profile, company } = useAuth();
  const [supported] = useState(() => isPushSupported());
  const [permission, setPermission] = useState(() => getNotificationPermission());
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionRecord[]>([]);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<ReminderSyncStatus | null>(null);
  const [deviceLabel, setDeviceLabel] = useState(() => suggestPushDeviceLabel());
  const [showDevices, setShowDevices] = useState(false);

  const [loading, setLoading] = useState(true);
  const [enabling, setEnabling] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPushState = useCallback(async () => {
    if (!profile?.uid || !profile.companyId || !company) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [status, subs, endpoint] = await Promise.all([
        syncActivePushIfGranted({
          uid: profile.uid,
          companyId: profile.companyId,
          employeeName: profile.fullName,
          adminUids: company.adminUids,
        }),
        listMyPushSubscriptions(profile.uid, profile.companyId),
        getCurrentBrowserPushEndpoint(),
      ]);

      setPermission(getNotificationPermission());
      setSyncStatus(status);
      setSubscriptions(subs);
      setCurrentEndpoint(endpoint);
      onStatusChange?.(status);
    } catch {
      // Estado permanece visível mesmo em falha temporária de rede
    } finally {
      setLoading(false);
    }
  }, [company, onStatusChange, profile?.companyId, profile?.fullName, profile?.uid]);

  useEffect(() => {
    void loadPushState();
  }, [loadPushState]);

  const currentDeviceSub = currentEndpoint
    ? subscriptions.find((s) => s.endpoint === currentEndpoint) ?? null
    : null;

  const handleEnable = async () => {
    if (!profile?.uid || !profile.companyId || !company) return;
    setErrorMsg(null);
    setFeedback(null);
    setEnabling(true);
    try {
      const res = await enableDevicePushNotifications({
        uid: profile.uid,
        companyId: profile.companyId,
        employeeName: profile.fullName,
        adminUids: company.adminUids,
        deviceLabel,
      });
      setPermission(getNotificationPermission());
      setCurrentEndpoint(res.endpoint);
      setSyncStatus(res.syncStatus);
      onStatusChange?.(res.syncStatus);
      const subs = await listMyPushSubscriptions(profile.uid, profile.companyId);
      setSubscriptions(subs);
      setFeedback(
        'Notificações Push ativadas neste dispositivo. Receberá alertas caso se esqueça de marcar o ponto.'
      );
    } catch (err) {
      setPermission(getNotificationPermission());
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível ativar as notificações Push.'
      );
    } finally {
      setEnabling(false);
    }
  };

  const handleDisableSub = async (sub: PushSubscriptionRecord) => {
    if (!profile?.uid || !profile.companyId || !company) return;
    setErrorMsg(null);
    setFeedback(null);
    setRemovingId(sub.id);
    try {
      const status = await disableDevicePushNotifications({
        uid: profile.uid,
        companyId: profile.companyId,
        adminUids: company.adminUids,
        subId: sub.id,
        endpoint: sub.endpoint,
        deviceLabel: sub.deviceLabel,
      });
      setSyncStatus(status);
      onStatusChange?.(status);
      if (sub.endpoint === currentEndpoint) {
        setCurrentEndpoint(null);
      }
      const subs = await listMyPushSubscriptions(profile.uid, profile.companyId);
      setSubscriptions(subs);
      setFeedback(`Notificações desativadas para "${sub.deviceLabel}".`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível remover este dispositivo.'
      );
    } finally {
      setRemovingId(null);
    }
  };

  const handleTest = async () => {
    if (!profile?.companyId || !profile?.uid) return;
    setErrorMsg(null);
    setFeedback(null);
    setTesting(true);
    try {
      const res = await sendTestPushNotification(profile.companyId);
      if (res.expiredSubDocIds.length > 0) {
        const subs = await listMyPushSubscriptions(profile.uid, profile.companyId);
        setSubscriptions(subs);
      }
      if (res.sentCount > 0) {
        setFeedback(
          `Notificação de teste enviada para ${res.sentCount} dispositivo(s) ativo(s). Verifique o centro de notificações.`
        );
      } else {
        setErrorMsg(
          'A subscrição Push deste navegador expirou ou foi revogada. Ative novamente as notificações neste dispositivo.'
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao enviar notificação Push de teste.'
      );
    } finally {
      setTesting(false);
    }
  };

  const iosInstallNeeded = isIOSDevice() && !isStandaloneMode();
  const isDeviceActive = permission === 'granted' && Boolean(currentDeviceSub);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      {loading ? (
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>A verificar estado das notificações Push da PWA...</span>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                {isDeviceActive ? (
                  <BellRing className="h-5 w-5 text-emerald-300" />
                ) : permission === 'denied' ? (
                  <BellOff className="h-5 w-5 text-rose-300" />
                ) : (
                  <Bell className="h-5 w-5 text-indigo-300" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">
                  Lembretes de ponto (Notificações Push PWA)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isDeviceActive
                    ? `Ativas neste dispositivo · ${subscriptions.length} dispositivo(s) registado(s)`
                    : permission === 'denied'
                      ? 'Notificações bloqueadas nas definições do navegador.'
                      : 'Receba lembretes automáticos caso se esqueça de registar entrada ou saída.'}
                </p>
                {syncStatus && (
                  <p className="mt-1 text-xs font-medium text-slate-600 tabular-nums">
                    {!syncStatus.enabled
                      ? 'Os lembretes automáticos estão desativados nas configurações da empresa.'
                      : syncStatus.scheduleName
                        ? `Horário associado: ${syncStatus.scheduleName} (${syncStatus.startTime} — ${syncStatus.endTime}) · Lembrete após ${syncStatus.graceMinutes} min`
                        : 'Sem horário atribuído — receberá lembretes manuais enviados pela empresa.'}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {subscriptions.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={testing || enabling}
                    onClick={() => void handleTest()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                  >
                    {testing ? (
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                    ) : (
                      <Send className="h-4 w-4 text-indigo-600" />
                    )}
                    <span>Enviar teste</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDevices((prev) => !prev)}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    {showDevices ? 'Ocultar dispositivos' : `Dispositivos (${subscriptions.length})`}
                  </button>
                </>
              )}
            </div>
          </div>

          {iosInstallNeeded && !supported && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Em dispositivos iOS (iPhone/iPad), instale primeiro a PWA através de Partilhar →
                &ldquo;Adicionar ao ecrã principal&rdquo; para desbloquear notificações Push.
              </span>
            </div>
          )}

          {!supported && !iosInstallNeeded && (
            <p className="text-xs text-slate-500">
              Este navegador não suporta a API PushManager necessária para receber notificações em
              segundo plano. Utilize Chrome, Edge, Firefox ou Safari PWA instalada.
            </p>
          )}

          {supported && !isDeviceActive && (
            <div className="border-t border-slate-100 pt-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label
                    htmlFor="push-device-label"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Nome deste dispositivo
                  </label>
                  <input
                    id="push-device-label"
                    type="text"
                    maxLength={80}
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                    placeholder="Ex.: iPhone · Safari PWA"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <button
                  type="button"
                  disabled={enabling || permission === 'denied'}
                  onClick={() => void handleEnable()}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  {enabling ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Bell className="h-4 w-4" />
                  )}
                  <span>
                    {enabling
                      ? 'A ativar notificações...'
                      : permission === 'denied'
                        ? 'Bloqueadas no navegador'
                        : 'Ativar notificações Push'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {currentDeviceSub && !showDevices && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Dispositivo atual: <strong className="text-slate-900">{currentDeviceSub.deviceLabel}</strong>
              </span>
              <button
                type="button"
                disabled={removingId === currentDeviceSub.id}
                onClick={() => void handleDisableSub(currentDeviceSub)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-60"
              >
                {removingId === currentDeviceSub.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BellOff className="h-3.5 w-3.5" />
                )}
                <span>Desativar neste dispositivo</span>
              </button>
            </div>
          )}

          {showDevices && subscriptions.length > 0 && (
            <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
              {subscriptions.map((sub) => {
                const isThisBrowser = sub.endpoint === currentEndpoint;
                return (
                  <div
                    key={sub.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {sub.deviceLabel}
                        {isThisBrowser ? ' · Este dispositivo' : ''}
                      </p>
                      <p className="truncate font-mono text-[11px] text-slate-500">
                        Subscrição Web Push ativa
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={removingId === sub.id}
                      onClick={() => void handleDisableSub(sub)}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-60"
                    >
                      {removingId === sub.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      <span>Remover</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {feedback && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{feedback}</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
