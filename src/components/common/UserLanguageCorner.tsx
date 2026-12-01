import { Globe } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';

interface UserLanguageCornerProps {
  displayName?: string;
}

export function UserLanguageCorner({ displayName }: UserLanguageCornerProps) {
  const { profile } = useAuth();
  const { language, setLanguage, savingLanguage, t } = useLanguage();

  const resolvedName = (displayName ?? profile?.fullName ?? '').trim();

  return (
    <div
      data-testid="user-language-corner"
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-[max(0.75rem,env(safe-area-inset-right))] z-40 flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 shadow-lg backdrop-blur-md"
    >
      {resolvedName && (
        <span className="max-w-[115px] truncate pl-1 text-[11px] font-semibold text-slate-700 sm:max-w-[180px]">
          {resolvedName}
        </span>
      )}

      <div
        role="group"
        aria-label={t('app.language.label')}
        className="inline-flex items-center gap-0.5 rounded-xl bg-slate-100 p-0.5"
      >
        <Globe className="mx-1 h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
        <button
          type="button"
          disabled={savingLanguage}
          aria-pressed={language === 'pt'}
          onClick={() => void setLanguage('pt')}
          className={`min-h-[32px] min-w-[32px] rounded-lg px-2 py-1 text-[11px] font-bold transition ${
            language === 'pt'
              ? 'bg-[#020D2B] text-white shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          PT
        </button>
        <button
          type="button"
          disabled={savingLanguage}
          aria-pressed={language === 'en'}
          onClick={() => void setLanguage('en')}
          className={`min-h-[32px] min-w-[32px] rounded-lg px-2 py-1 text-[11px] font-bold transition ${
            language === 'en'
              ? 'bg-[#020D2B] text-white shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          EN
        </button>
      </div>
    </div>
  );
}
