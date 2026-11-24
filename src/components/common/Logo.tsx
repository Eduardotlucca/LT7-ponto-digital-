import { useId } from 'react';

export function BrandSymbolSvg({ className = 'h-9 w-9' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `lt7-bg-${uid}`;
  const pinId = `lt7-pin-${uid}`;
  const swooshId = `lt7-swoosh-${uid}`;

  return (
    <svg className={className} viewBox="0 0 128 128" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={bgId} cx="72%" cy="22%" r="78%">
          <stop offset="0%" stopColor="#0B5ED7" />
          <stop offset="50%" stopColor="#06286B" />
          <stop offset="100%" stopColor="#020D2B" />
        </radialGradient>
        <linearGradient id={pinId} x1="90" y1="20" x2="90" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38E2FF" />
          <stop offset="100%" stopColor="#0095F6" />
        </linearGradient>
        <linearGradient
          id={swooshId}
          x1="20"
          y1="92"
          x2="108"
          y2="66"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#0284C7" />
          <stop offset="50%" stopColor="#00D0FF" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>

      <rect width="128" height="128" rx="28" fill={`url(#${bgId})`} />
      <rect
        x="1"
        y="1"
        width="126"
        height="126"
        rx="27"
        stroke="#38BDF8"
        strokeOpacity="0.28"
        strokeWidth="2"
      />

      {/* Arco do relógio */}
      <path
        d="M36 78 A30 30 0 1 1 86 73"
        stroke="#FFFFFF"
        strokeWidth="7.5"
        strokeLinecap="round"
      />

      {/* Marcadores */}
      <g stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.9">
        <line x1="61" y1="34" x2="61" y2="39" />
        <line x1="45" y1="39" x2="48" y2="43" />
        <line x1="35" y1="51" x2="39" y2="53" />
        <line x1="33" y1="65" x2="38" y2="65" />
      </g>

      {/* Ponteiros */}
      <path
        d="M61 48 V64 L74 71"
        stroke="#FFFFFF"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="61" cy="64" r="3.5" fill="#FFFFFF" />

      {/* Pin GPS */}
      <path
        d="M90 22 C80 22 72 30 72 40 C72 52 88 65 89.5 66.2 C90 66.6 90.6 66.6 91 66.2 C92.5 65 108 52 108 40 C108 30 100 22 90 22 Z"
        fill={`url(#${pinId})`}
      />
      <circle cx="90" cy="39" r="6.5" fill="#04194A" />

      {/* Órbita ciano */}
      <path
        d="M21 76 C16 88 34 97 66 91 C92 86 109 76 112 65 C109 78 90 91 65 96 C32 103 14 92 21 76 Z"
        fill={`url(#${swooshId})`}
      />
    </svg>
  );
}

export function BrandHeroLockup({ compact = false }: { compact?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const pinId = `hero-pin-${uid}`;
  const swooshId = `hero-swoosh-${uid}`;
  const sevenId = `hero-seven-${uid}`;

  return (
    <div className="flex flex-col items-center text-center select-none">
      <svg
        className={compact ? 'h-36 w-52 sm:h-40 sm:w-56' : 'h-44 w-60 sm:h-52 sm:w-72'}
        viewBox="0 0 360 270"
        fill="none"
        aria-label="Logotipo LT7 Ponto Digital"
      >
        <defs>
          <linearGradient
            id={pinId}
            x1="234"
            y1="22"
            x2="234"
            y2="122"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#4BE8FF" />
            <stop offset="100%" stopColor="#008BFF" />
          </linearGradient>
          <linearGradient
            id={swooshId}
            x1="48"
            y1="154"
            x2="292"
            y2="112"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#0284C7" />
            <stop offset="45%" stopColor="#00D2FF" />
            <stop offset="100%" stopColor="#38BDF8" />
          </linearGradient>
          <linearGradient
            id={sevenId}
            x1="212"
            y1="162"
            x2="262"
            y2="226"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#4CE8FF" />
            <stop offset="100%" stopColor="#008CFF" />
          </linearGradient>
        </defs>

        {/* Arco do relógio */}
        <path
          d="M96 130 A70 70 0 1 1 214 120"
          stroke="#FFFFFF"
          strokeWidth="14"
          strokeLinecap="round"
        />

        {/* Marcadores das horas */}
        <g stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" opacity="0.92">
          <line x1="154" y1="28" x2="154" y2="38" />
          <line x1="120" y1="38" x2="125" y2="46" />
          <line x1="97" y1="62" x2="105" y2="67" />
          <line x1="91" y1="94" x2="101" y2="94" />
          <line x1="99" y1="122" x2="107" y2="117" />
          <line x1="187" y1="38" x2="182" y2="46" />
        </g>

        {/* Ponteiros */}
        <path
          d="M154 58 V94 L184 110"
          stroke="#FFFFFF"
          strokeWidth="10.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="154" cy="94" r="7" fill="#FFFFFF" />

        {/* Pin GPS */}
        <path
          d="M234 22 C213 22 196 39 196 60 C196 86 228 113 232 116 C233.3 117.2 234.7 117.2 236 116 C240 113 272 86 272 60 C272 39 255 22 234 22 Z"
          fill={`url(#${pinId})`}
        />
        <circle cx="234" cy="59" r="14" fill="#04194A" />

        {/* Órbita dinâmica ciano/azul */}
        <path
          d="M60 124 C46 148 82 166 158 154 C222 143 274 118 282 94 C279 122 229 152 158 164 C78 178 40 158 60 124 Z"
          fill={`url(#${swooshId})`}
        />

        {/* Wordmark vetorial LT7 */}
        <g transform="translate(0, 2)">
          <path d="M90 166 H109 L100 214 H133 L130 230 H78 Z" fill="#FFFFFF" />
          <path d="M142 166 H201 L198 182 H177 L168 230 H149 L158 182 H139 Z" fill="#FFFFFF" />
          <path
            d="M208 166 H268 L265 181 L232 230 H211 L243 182 H205 Z"
            fill={`url(#${sevenId})`}
          />
        </g>
      </svg>

      <p className="-mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
        Ponto Digital
      </p>
    </div>
  );
}

export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <BrandSymbolSvg className="h-9 w-9 shrink-0 rounded-xl shadow-xs" />
      {!compact && (
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span
            className={`text-base font-extrabold italic tracking-tight ${
              dark ? 'text-white' : 'text-[#041845]'
            }`}
          >
            LT
            <span className={dark ? 'text-cyan-400' : 'text-sky-600'}>7</span>
          </span>
          <span
            className={`text-sm font-bold tracking-tight ${
              dark ? 'text-slate-100' : 'text-slate-900'
            }`}
          >
            Ponto Digital
          </span>
        </div>
      )}
    </div>
  );
}
