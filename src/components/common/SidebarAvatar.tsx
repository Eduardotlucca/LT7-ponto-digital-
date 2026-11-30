import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { getInitials, sanitizeCompanyLogoUrl } from '../../utils/imageUpload';

interface SidebarAvatarProps {
  src?: string | null;
  alt: string;
  fallbackLabel?: string | null;
  kind: 'user' | 'company';
  size?: 'sm' | 'md' | 'lg';
  onDarkSurface?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<SidebarAvatarProps['size']>, string> = {
  sm: 'h-9 w-9 text-xs',
  md: 'h-10 w-10 text-xs',
  lg: 'h-14 w-14 text-sm',
};

export function SidebarAvatar({
  src,
  alt,
  fallbackLabel,
  kind,
  size = 'md',
  onDarkSurface = false,
}: SidebarAvatarProps) {
  const safeSrc = sanitizeCompanyLogoUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  const sizeClass = SIZE_CLASSES[size];
  const ringClass = onDarkSurface
    ? 'ring-2 ring-white/40 bg-white text-indigo-700 shadow-sm'
    : 'ring-1 ring-slate-200 bg-indigo-50 text-indigo-700';

  if (safeSrc && !failed) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden rounded-full ${sizeClass} ${
          onDarkSurface
            ? 'ring-2 ring-white/45 bg-white shadow-sm'
            : 'ring-1 ring-slate-200 bg-white'
        }`}
        title={alt}
      >
        <img
          src={safeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`h-full w-full ${kind === 'company' ? 'object-contain p-0.5' : 'object-cover'}`}
        />
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full font-bold select-none ${sizeClass} ${ringClass}`}
      title={alt}
      aria-label={alt}
    >
      {kind === 'company' && !fallbackLabel?.trim() ? (
        <Building2 className="h-4 w-4" />
      ) : (
        <span>{getInitials(fallbackLabel, kind === 'company' ? 'EM' : 'SA')}</span>
      )}
    </div>
  );
}
