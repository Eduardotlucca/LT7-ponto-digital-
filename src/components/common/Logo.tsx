export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 ring-1 ring-slate-800">
        <svg className="h-5 w-5" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="32" cy="32" r="20" stroke="#6366F1" strokeWidth="5" />
          <path
            d="M32 20V32L41 38"
            stroke="#FFFFFF"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="32" r="3" fill="#10B981" />
        </svg>
      </div>
      {!compact && (
        <span
          className={`whitespace-nowrap text-base font-bold tracking-tight ${
            dark ? 'text-white' : 'text-slate-900'
          }`}
        >
          Ponto Digital
        </span>
      )}
    </div>
  );
}
