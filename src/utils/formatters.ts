import { SupportedLanguage, getLocaleForLanguage } from '../i18n/translations';

const LISBON_TIMEZONE = 'Europe/Lisbon';

export function formatCurrencyEUR(value: number, language: SupportedLanguage = 'pt'): string {
  return new Intl.NumberFormat(getLocaleForLanguage(language), {
    style: 'currency',
    currency: 'EUR',
  }).format(value);
}

export function formatDatePT(input: Date | string, language: SupportedLanguage = 'pt'): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(getLocaleForLanguage(language), {
    timeZone: LISBON_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatTime24PT(
  input: Date | string,
  withSeconds = false,
  language: SupportedLanguage = 'pt'
): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(getLocaleForLanguage(language), {
    timeZone: LISBON_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  }).format(date);
}

export function formatDateTimePT(input: Date | string, language: SupportedLanguage = 'pt'): string {
  return `${formatDatePT(input, language)} · ${formatTime24PT(input, true, language)}`;
}

export function formatTimeEntryLabel(
  type: 'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'TRANSFERENCIA_OBRA' | 'SAIDA',
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  switch (type) {
    case 'ENTRADA':
      return en ? 'Clock in' : 'Entrada';
    case 'PAUSA_INICIO':
      return en ? 'Break start' : 'Início do intervalo';
    case 'PAUSA_FIM':
      return en ? 'Break return' : 'Fim do intervalo';
    case 'TRANSFERENCIA_OBRA':
      return en ? 'Site transfer' : 'Transferência de obra';
    case 'SAIDA':
      return en ? 'Clock out' : 'Saída';
  }
}

export function formatRoleLabel(
  role: 'SUPERADMIN' | 'ADMINISTRADOR' | 'FUNCIONARIO',
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  switch (role) {
    case 'SUPERADMIN':
      return en ? 'Superadmin' : 'Superadministrador';
    case 'ADMINISTRADOR':
      return en ? 'Administrator' : 'Administrador';
    case 'FUNCIONARIO':
      return en ? 'Employee' : 'Funcionário';
  }
}

export function formatVerificationMethodLabel(
  method?: 'BIOMETRIA_WEBAUTHN' | 'SESSAO_PADRAO',
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  if (method === 'BIOMETRIA_WEBAUTHN') {
    return en ? 'Biometrics (Face ID / Touch ID)' : 'Biometria (Face ID / Touch ID)';
  }
  return en ? 'Authenticated session' : 'Sessão autenticada';
}

export function formatGpsStatusLabel(
  status: string,
  workplaceName?: string | null,
  distanceMeters?: number | null,
  language: SupportedLanguage = 'pt'
): string {
  const en = language === 'en';
  if (status === 'VALIDADO_PERIMETRO') {
    const place = workplaceName ? `${workplaceName}` : en ? 'Authorized site' : 'Local autorizado';
    const dist = typeof distanceMeters === 'number' ? ` (${distanceMeters} m)` : '';
    return en ? `Validated · ${place}${dist}` : `Validada · ${place}${dist}`;
  }
  if (status === 'CAPTURADO') {
    return en ? 'GPS captured (no geofence defined)' : 'GPS capturado (sem perímetro definido)';
  }
  if (status === 'DISPENSA_GPS') {
    return en ? 'No GPS capture' : 'Sem captura GPS';
  }
  if (status === 'INDISPONIVEL') {
    return en ? 'Location unavailable' : 'GPS indisponível';
  }
  return en ? 'Pending' : 'Pendente';
}

export function formatCoordinatesPT(latitude?: number | null, longitude?: number | null): string {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return '—';
  }
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

export function buildGoogleMapsUrl(
  latitude?: number | null,
  longitude?: number | null
): string | null {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return `https://www.google.com/maps?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}
