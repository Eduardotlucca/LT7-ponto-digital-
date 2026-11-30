import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MapPin, ShieldCheck, X } from 'lucide-react';
import {
  GpsPermissionState,
  buildGpsRecoveryInstructions,
  detectClientPlatform,
  isEmbeddedIframeContext,
  markInitialGpsPromptAttempted,
  requestInitialGpsPermissionOnce,
} from '../../utils/geolocation';

interface LocationPermissionModalProps {
  initialState: GpsPermissionState;
  onClose: () => void;
}

export function LocationPermissionModal({ initialState, onClose }: LocationPermissionModalProps) {
  const [step, setStep] = useState<'EXPLAIN' | 'REQUESTING' | 'GRANTED' | 'DENIED'>(
    initialState === 'denied' ? 'DENIED' : 'EXPLAIN'
  );

  const clientPlatform = useMemo(() => detectClientPlatform(), []);
  const isIframe = useMemo(() => isEmbeddedIframeContext(), []);
  const recoveryInstructions = useMemo(
    () => buildGpsRecoveryInstructions(clientPlatform, isIframe),
    [clientPlatform, isIframe]
  );

  const handleRequestPermission = async () => {
    setStep('REQUESTING');
    const result = await requestInitialGpsPermissionOnce();
    if (result === 'granted') {
      setStep('GRANTED');
      return;
    }
    if (result === 'denied') {
      setStep('DENIED');
      return;
    }
    markInitialGpsPromptAttempted();
    onClose();
  };

  const handleDismiss = () => {
    markInitialGpsPromptAttempted();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-onboarding-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-2xl sm:rounded-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                step === 'DENIED'
                  ? 'bg-rose-50 text-rose-600'
                  : step === 'GRANTED'
                    ? 'bg-emerald-50 text-emerald-600'
                    : 'bg-indigo-50 text-indigo-600'
              }`}
            >
              {step === 'DENIED' ? (
                <AlertTriangle className="h-5 w-5" />
              ) : step === 'GRANTED' ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <MapPin className="h-5 w-5" />
              )}
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                Localização GPS no registo de ponto
              </p>
              <h2
                id="location-onboarding-title"
                className="mt-0.5 text-base font-bold text-slate-900"
              >
                {step === 'DENIED'
                  ? 'Localização desativada ou recusada'
                  : step === 'GRANTED'
                    ? 'Localização autorizada'
                    : 'Porque precisamos da sua localização'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            disabled={step === 'REQUESTING'}
            onClick={handleDismiss}
            aria-label="Fechar aviso de localização"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {step === 'GRANTED' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-950">
                Permissão de localização confirmada com sucesso. A partir de agora, o GPS só será
                ativado pontualmente quando tocar num botão de ponto.
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
              >
                Continuar
              </button>
            </div>
          ) : step === 'DENIED' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
                Sem autorização de localização não será possível concluir marcações de ponto quando
                a empresa exigir validação GPS.
              </div>

              {recoveryInstructions.iframeNote && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  {recoveryInstructions.iframeNote}
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-slate-800">
                <p className="text-xs font-bold text-slate-900">{recoveryInstructions.title}</p>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs text-slate-700">
                  {recoveryInstructions.steps.map((instruction, idx) => (
                    <li key={idx}>{instruction}</li>
                  ))}
                </ol>
              </div>

              <button
                type="button"
                onClick={handleDismiss}
                className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
              >
                Entendi
              </button>
            </div>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-slate-700">
                Para comprovar a presença no local de trabalho, a app precisa da sua localização
                apenas quando registar Entrada, Intervalo, Retorno ou Saída.
              </p>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    <strong>Privacidade garantida:</strong> sem rastreamento em segundo plano e sem
                    monitorização contínua.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  <span>
                    As coordenadas não são capturadas durante a navegação normal nem guardadas fora
                    dos registos oficiais de ponto.
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={step === 'REQUESTING'}
                  onClick={handleDismiss}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Agora não
                </button>
                <button
                  type="button"
                  disabled={step === 'REQUESTING'}
                  onClick={() => void handleRequestPermission()}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                >
                  {step === 'REQUESTING' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>A solicitar...</span>
                    </>
                  ) : (
                    <span>Autorizar localização</span>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
