import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Save,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { PushSubscriptionRecord } from '../../types/domain';
import {
  DEFAULT_REMINDER_DAYS,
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
  updatePushReminderPreferences,
} from '../../utils/pushNotifications';

interface PushNotificationsPanelProps {
  onStatusChange?: (status: ReminderSyncStatus | null) => void;
}

const WEEKDAY_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'SEG', label: 'Seg' },
  { code: 'TER', label: 'Ter' },
  { code: 'QUA', label: 'Qua' },
  { code: 'QUI', label: 'Qui' },
  { code: 'SEX', label: 'Sex' },
  { code: 'SAB', label: 'Sáb' },
  { code: 'DOM', label: 'Dom' },
];

export function PushNotificationsPanel({ onStatusChange }: PushNotificationsPanelProps) {
  const { profile, company } = useAuth();
  const [supported] = useState(() => isPushSupported());
  const [permission, setPermission] = useState(() => getNotificationPermission());
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionRecord[]>([]);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<ReminderSyncStatus | null>(null);
  const [deviceLabel, setDeviceLabel] = useState(() => suggestPushDeviceLabel());
  const [showDevices, setShowDevices] = useState(false);

  // Preferências de lembretes diários
  const [dailyReminderEnabled, setDailyReminderEnabled] = useState(true);
  const [useAssignedSchedule, setUseAssignedSchedule] = useState(true);
  const [reminderEntradaTime, setReminderEntradaTime] = useState('09:00');
  const [reminderSaidaTime, setReminderSaidaTime] = useState('18:00');
  const [reminderDays, setReminderDays] = useState<string[]>(DEFAULT_REMINDER_DAYS);

  const [loading, setLoading] = useState(true);
  const [enabling, setEnabling] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hydratePreferenceFields = useCallback(
    (subs: PushSubscriptionRecord[], endpoint: string | null, status: ReminderSyncStatus) => {
      const targetSub =
        (endpoint ? subs.find((s) => s.endpoint === endpoint) : null) ?? subs[0] ?? null;

      if (targetSub) {
        setDailyReminderEnabled(targetSub.dailyReminderEnabled ?? true);
        setUseAssignedSchedule(targetSub.useAssignedSchedule ?? true);
        setReminderEntradaTime(targetSub.reminderEntradaTime || status.startTime || '09:00');
        setReminderSaidaTime(targetSub.reminderSaidaTime || status.endTime || '18:00');
        setReminderDays(
          targetSub.reminderDays && targetSub.reminderDays.length > 0
            ? targetSub.reminderDays
            : status.workDays.length > 0
              ? status.workDays
              : DEFAULT_REMINDER_DAYS
        );
      } else {
        setDailyReminderEnabled(status.dailyReminderEnabled ?? true);
        setUseAssignedSchedule(status.hasAssignedSchedule);
        setReminderEntradaTime(status.startTime || '09:00');
        setReminderSaidaTime(status.endTime || '18:00');
        setReminderDays(status.workDays.length > 0 ? status.workDays : DEFAULT_REMINDER_DAYS);
      }
    },
    []
  );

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
      hydratePreferenceFields(subs, endpoint, status);
      onStatusChange?.(status);
    } catch {
      // Estado permanece visível mesmo em falha temporária de rede
    } finally {
      setLoading(false);
    }
  }, [
    company,
    hydratePreferenceFields,
    onStatusChange,
    profile?.companyId,
    profile?.fullName,
    profile?.uid,
  ]);

  useEffect(() => {
    void loadPushState();
  }, [loadPushState]);

  const currentDeviceSub = currentEndpoint
    ? (subscriptions.find((s) => s.endpoint === currentEndpoint) ?? null)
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
        preferences: {
          dailyReminderEnabled,
          useAssignedSchedule,
          reminderEntradaTime,
          reminderSaidaTime,
          reminderDays,
        },
      });
      setPermission(getNotificationPermission());
      setCurrentEndpoint(res.endpoint);
      setSyncStatus(res.syncStatus);
      onStatusChange?.(res.syncStatus);
      const subs = await listMyPushSubscriptions(profile.uid, profile.companyId);
      setSubscriptions(subs);
      hydratePreferenceFields(subs, res.endpoint, res.syncStatus);
      setFeedback(
        'Notificações Push Web ativadas com sucesso. Receberá lembretes diários para bater o ponto.'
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

  const handleToggleDay = (code: string) => {
    setReminderDays((prev) => {
      if (prev.includes(code)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== code);
      }
      return [...prev, code];
    });
  };

  const handleSaveReminderPreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.uid || !profile.companyId || subscriptions.length === 0) return;

    setErrorMsg(null);
    setFeedback(null);
    setSavingPrefs(true);
    try {
      const updatedStatus = await updatePushReminderPreferences({
        uid: profile.uid,
        companyId: profile.companyId,
        subscriptions,
        preferences: {
          dailyReminderEnabled,
          useAssignedSchedule: syncStatus?.hasAssignedSchedule ? useAssignedSchedule : false,
          reminderEntradaTime,
          reminderSaidaTime,
          reminderDays,
        },
      });
      setSyncStatus(updatedStatus);
      onStatusChange?.(updatedStatus);
      const subs = await listMyPushSubscriptions(profile.uid, profile.companyId);
      setSubscriptions(subs);
      setFeedback(
        dailyReminderEnabled
          ? `Lembretes diários guardados (${updatedStatus.startTime ?? reminderEntradaTime} / ${updatedStatus.endTime ?? reminderSaidaTime} · Europe/Lisbon).`
          : 'Lembretes diários automáticos pausados para os seus dispositivos.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível guardar a configuração de lembretes diários.'
      );
    } finally {
      setSavingPrefs(false);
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
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar notificação Push de teste.');
    } finally {
      setTesting(false);
    }
  };

  const iosInstallNeeded = isIOSDevice() && !isStandaloneMode();
  const isDeviceActive = permission === 'granted' && Boolean(currentDeviceSub);
  const showCustomTimes = !syncStatus?.hasAssignedSchedule || !useAssignedSchedule;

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
                  Lembretes diários de ponto (Web Push VAPID)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isDeviceActive
                    ? `Ativas neste dispositivo · ${subscriptions.length} dispositivo(s) registado(s)`
                    : permission === 'denied'
                      ? 'Notificações bloqueadas nas definições do navegador.'
                      : 'Ative para receber lembretes diários automáticos de Entrada e Saída.'}
                </p>
                {syncStatus && (
                  <p className="mt-1 text-xs font-medium text-slate-600 tabular-nums">
                    {!syncStatus.vapidConfigured
                      ? 'Serviço Web Push VAPID temporariamente indisponível no servidor.'
                      : !syncStatus.enabled
                        ? 'Os lembretes automáticos estão desativados nas configurações da empresa.'
                        : !syncStatus.dailyReminderEnabled
                          ? 'Lembretes diários pausados nas suas preferências pessoais.'
                          : syncStatus.reminderMode === 'SHIFT_SCHEDULE' && syncStatus.scheduleName
                            ? `Turno associado: ${syncStatus.scheduleName} (${syncStatus.startTime} — ${syncStatus.endTime}) · Lembrete após ${syncStatus.graceMinutes} min`
                            : `Lembretes diários configurados: Entrada às ${syncStatus.startTime ?? '09:00'} · Saída às ${syncStatus.endTime ?? '18:00'} (${syncStatus.workDays.join(', ')})`}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {subscriptions.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={testing || enabling || !syncStatus?.vapidConfigured}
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
                    {showDevices
                      ? 'Ocultar dispositivos'
                      : `Dispositivos (${subscriptions.length})`}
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

          {/* Configuração de horário dos lembretes diários */}
          {subscriptions.length > 0 && (
            <form
              onSubmit={handleSaveReminderPreferences}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Horário dos lembretes diários (Europe/Lisbon)
                  </h3>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={dailyReminderEnabled}
                    onChange={(e) => setDailyReminderEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>Receber lembretes diários</span>
                </label>
              </div>

              {dailyReminderEnabled && (
                <>
                  {syncStatus?.hasAssignedSchedule && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                        <input
                          type="radio"
                          name="reminder-mode"
                          checked={useAssignedSchedule}
                          onChange={() => setUseAssignedSchedule(true)}
                          className="mt-0.5 text-indigo-600"
                        />
                        <span>
                          <strong className="block text-slate-900">
                            Seguir horário do turno ({syncStatus.scheduleName})
                          </strong>
                          <span className="text-slate-500">
                            Avisa após {syncStatus.graceMinutes} min de atraso em relação ao turno.
                          </span>
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                        <input
                          type="radio"
                          name="reminder-mode"
                          checked={!useAssignedSchedule}
                          onChange={() => setUseAssignedSchedule(false)}
                          className="mt-0.5 text-indigo-600"
                        />
                        <span>
                          <strong className="block text-slate-900">
                            Horário diário personalizado
                          </strong>
                          <span className="text-slate-500">
                            Define horas exatas de aviso para Entrada e Saída.
                          </span>
                        </span>
                      </label>
                    </div>
                  )}

                  {showCustomTimes && (
                    <div className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="reminder-entrada-time"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Hora diária do lembrete de Entrada
                          </label>
                          <input
                            id="reminder-entrada-time"
                            type="time"
                            required
                            value={reminderEntradaTime}
                            onChange={(e) => setReminderEntradaTime(e.target.value)}
                            className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="reminder-saida-time"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Hora diária do lembrete de Saída
                          </label>
                          <input
                            id="reminder-saida-time"
                            type="time"
                            required
                            value={reminderSaidaTime}
                            onChange={(e) => setReminderSaidaTime(e.target.value)}
                            className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums outline-none focus:border-indigo-500"
                          />
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-slate-700">Dias da semana</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {WEEKDAY_OPTIONS.map((day) => {
                            const active = reminderDays.includes(day.code);
                            return (
                              <button
                                key={day.code}
                                type="button"
                                onClick={() => handleToggleDay(day.code)}
                                className={`min-h-[36px] rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                                  active
                                    ? 'border-indigo-600 bg-indigo-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {day.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingPrefs}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingPrefs ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Guardar lembrete diário</span>
                </button>
              </div>
            </form>
          )}

          {currentDeviceSub && !showDevices && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Dispositivo atual:{' '}
                <strong className="text-slate-900">{currentDeviceSub.deviceLabel}</strong>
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
                        Subscrição Web Push ativa (VAPID)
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
