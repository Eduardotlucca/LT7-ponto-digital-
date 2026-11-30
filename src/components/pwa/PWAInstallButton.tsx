import { useState } from 'react';
import { Download, ExternalLink, Globe, Share, Smartphone, X } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { usePWAInstall } from './usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { t, tx } = useLanguage();
  const { isInstallable, isInstalled, isIOS, isDesktopSafari, isIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{compact ? tx('Instalar', 'Install') : t('pwa.install.button')}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
      >
        {isIOS ? (
          <Smartphone className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
        ) : (
          <Download className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
        )}
        <span>
          {compact
            ? tx('Instalar', 'Install')
            : isIOS
              ? tx('Instalar no iPhone', 'Install on iPhone')
              : t('pwa.install.button')}
        </span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="w-full max-w-sm rounded-t-3xl border border-slate-200 bg-white p-6 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 id="pwa-install-guide-title" className="text-base font-bold text-slate-900">
                {isIOS
                  ? tx('Instalar no iPhone / iPad', 'Install on iPhone / iPad')
                  : t('pwa.install.title')}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={tx('Fechar instruções', 'Close instructions')}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIframe && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-semibold">
                  {tx('Janela incorporada detetada', 'Embedded window detected')}
                </p>
                <p className="mt-1 leading-relaxed">
                  {tx(
                    'Os navegadores não permitem instalar aplicações a partir de janelas incorporadas. Abra este endereço diretamente num separador do navegador para concluir a instalação.',
                    'Browsers do not allow installing apps from inside embedded frames. Open this address directly in a browser tab to complete installation.'
                  )}
                </p>
                {typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 font-bold text-indigo-700 underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>{tx('Abrir num separador direto', 'Open in a direct tab')}</span>
                  </a>
                )}
              </div>
            )}

            {isIOS ? (
              <ol className="mt-4 space-y-3 text-sm text-slate-600">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-indigo-600">01.</span>
                  <span>
                    {tx('Toque no botão', 'Tap the')}{' '}
                    <strong className="inline-flex items-center gap-1 text-slate-900">
                      <Share className="h-3.5 w-3.5" /> {tx('Partilhar', 'Share')}
                    </strong>{' '}
                    {tx('na barra do Safari.', 'button in the Safari toolbar.')}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-indigo-600">02.</span>
                  <span>
                    {tx('Deslize para baixo e selecione', 'Scroll down and select')}{' '}
                    <strong className="text-slate-900">
                      {tx('Ecrã principal', 'Add to Home Screen')}
                    </strong>
                    {tx(' (Adicionar ao ecrã inicial).', '.')}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-indigo-600">03.</span>
                  <span>
                    {tx('Confirme em', 'Confirm by tapping')}{' '}
                    <strong className="text-slate-900">{tx('Adicionar', 'Add')}</strong>{' '}
                    {tx('para aceder como aplicação instalada.', 'to use it as an installed app.')}
                  </span>
                </li>
              </ol>
            ) : isDesktopSafari ? (
              <ol className="mt-4 space-y-3 text-sm text-slate-600">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-indigo-600">01.</span>
                  <span>
                    {tx('No Safari do Mac, abra o menu', 'In Mac Safari, open the')}{' '}
                    <strong className="text-slate-900">{tx('Ficheiro', 'File')}</strong>{' '}
                    {tx('ou toque no botão', 'menu or tap the')}{' '}
                    <strong className="text-slate-900">{tx('Partilhar', 'Share')}</strong>
                    {tx('.', ' button.')}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-indigo-600">02.</span>
                  <span>
                    {tx('Selecione', 'Select')}{' '}
                    <strong className="text-slate-900">
                      {tx('Adicionar à Dock…', 'Add to Dock…')}
                    </strong>{' '}
                    {tx('e confirme em', 'and confirm with')}{' '}
                    <strong className="text-slate-900">{tx('Adicionar', 'Add')}</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-3 text-sm text-slate-600">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-indigo-600">01.</span>
                  <span>
                    {tx('No Chrome ou Edge, clique no ícone', 'In Chrome or Edge, click the')}{' '}
                    <strong className="inline-flex items-center gap-1 text-slate-900">
                      <Globe className="h-3.5 w-3.5" /> {tx('Instalar', 'Install')}
                    </strong>{' '}
                    {tx(
                      'na barra de endereço (ou no menu ⋮ do navegador).',
                      'icon in the address bar (or in the browser ⋮ menu).'
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-indigo-600">02.</span>
                  <span>
                    {tx('Selecione', 'Select')}{' '}
                    <strong className="text-slate-900">
                      {tx('Instalar aplicação', 'Install app')}
                    </strong>{' '}
                    {tx('ou', 'or')}{' '}
                    <strong className="text-slate-900">
                      {tx('Adicionar ao ecrã principal', 'Add to Home Screen')}
                    </strong>
                    .
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[44px] w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              {tx('Compreendido', 'Got it')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
