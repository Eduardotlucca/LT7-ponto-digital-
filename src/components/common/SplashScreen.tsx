import { useLanguage } from '../../contexts/LanguageContext';
import { BrandHeroLockup } from './Logo';

interface SplashScreenProps {
  message?: string;
  fadingOut?: boolean;
  overlay?: boolean;
}

export function SplashScreen({
  message,
  fadingOut = false,
  overlay = false,
}: SplashScreenProps) {
  const { t, tx } = useLanguage();
  const resolvedMessage = message ?? t('app.loading');

  return (
    <div
      role="status"
      aria-live="polite"
      className={`${
        overlay ? 'fixed inset-0 z-50' : 'relative min-h-dvh'
      } flex flex-col items-center justify-between overflow-hidden bg-[#020D2B] px-6 py-10 pt-safe pb-safe text-white transition-opacity duration-300 ${
        fadingOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Gradientes atmosféricos em azul-marinho, azul e ciano */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 75% 18%, rgba(11, 94, 215, 0.45) 0%, rgba(6, 40, 107, 0.35) 38%, rgba(2, 13, 43, 0.96) 78%), radial-gradient(circle at 22% 80%, rgba(0, 180, 255, 0.22) 0%, transparent 55%)',
        }}
      />

      {/* Onda discreta inferior azul e ciano em CSS/SVG */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        className="pointer-events-none absolute bottom-0 left-0 h-44 w-full opacity-55 sm:h-52"
      >
        <defs>
          <linearGradient id="splash-wave-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0284C7" stopOpacity="0.25" />
            <stop offset="50%" stopColor="#00C8FF" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#0B5ED7" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <path fill="url(#splash-wave-grad)" d="M0,192 C320,96 720,80 1440,192 L1440,320 L0,320 Z" />
      </svg>

      {/* Espaçador superior */}
      <div className="relative z-10 h-6" />

      {/* Logotipo centralizado */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="animate-lt7-pulse">
          <BrandHeroLockup />
        </div>
        <p className="mt-4 max-w-xs text-sm font-medium leading-relaxed text-sky-100/85">
          {tx(
            'Registe o seu ponto com segurança e precisão',
            'Clock in safely and accurately every shift'
          )}
        </p>

        {/* Animação discreta de carregamento */}
        <div className="mt-10 flex items-center gap-3">
          <span
            aria-hidden="true"
            className="animate-lt7-spin inline-block h-6 w-6 rounded-full border-2 border-cyan-400/25 border-t-cyan-300 border-r-white"
          />
          <span className="text-sm font-medium tracking-wide text-slate-100">
            {resolvedMessage}
          </span>
        </div>
      </div>

      {/* Rodapé discreto da marca */}
      <div className="relative z-10 flex w-full max-w-xs items-center gap-3 text-[10px] font-semibold tracking-[0.22em] text-sky-200/70">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-cyan-400/60" />
        <span className="whitespace-nowrap">
          {tx('TRABALHO MAIS ORGANIZADO', 'BETTER ORGANIZED WORK')}
        </span>
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-cyan-400/60" />
      </div>
    </div>
  );
}
