import { useLanguage } from '../../contexts/LanguageContext';
import { BrandSymbolSvg } from './Logo';

export function RouteLoadingFallback({ message }: { message?: string }) {
  const { tx } = useLanguage();
  const displayMessage = message ?? tx('A carregar módulo...', 'Loading module...');

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[60dvh] w-full flex-col items-center justify-center gap-3 px-4 py-12 text-center"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#020D2B] p-1.5 shadow-sm">
        <BrandSymbolSvg className="h-9 w-9 animate-pulse" />
      </div>
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        <span
          aria-hidden="true"
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600"
        />
        <span>{displayMessage}</span>
      </div>
    </div>
  );
}
