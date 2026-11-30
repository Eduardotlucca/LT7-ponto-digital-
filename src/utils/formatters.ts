const LISBON_TIMEZONE = 'Europe/Lisbon';

export function formatCurrencyEUR(value: number): string {
  return new Intl.NumberFormat('pt-PT', {
    style: 'currency',
    currency: 'EUR',
  }).format(value);
}

export function formatDatePT(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-PT', {
    timeZone: LISBON_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatTime24PT(input: Date | string, withSeconds = false): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-PT', {
    timeZone: LISBON_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  }).format(date);
}

export function formatDateTimePT(input: Date | string): string {
  return `${formatDatePT(input)} · ${formatTime24PT(input, true)}`;
}

export function formatTimeEntryLabel(
  type: 'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'TRANSFERENCIA_OBRA' | 'SAIDA'
): string {
  switch (type) {
    case 'ENTRADA':
      return 'Entrada';
    case 'PAUSA_INICIO':
      return 'Início do intervalo';
    case 'PAUSA_FIM':
      return 'Fim do intervalo';
    case 'TRANSFERENCIA_OBRA':
      return 'Transferência de obra';
    case 'SAIDA':
      return 'Saída';
  }
}

export function formatRoleLabel(role: 'SUPERADMIN' | 'ADMINISTRADOR' | 'FUNCIONARIO'): string {
  switch (role) {
    case 'SUPERADMIN':
      return 'Superadministrador';
    case 'ADMINISTRADOR':
      return 'Administrador';
    case 'FUNCIONARIO':
      return 'Funcionário';
  }
}

export function formatVerificationMethodLabel(
  method?: 'BIOMETRIA_WEBAUTHN' | 'SESSAO_PADRAO'
): string {
  if (method === 'BIOMETRIA_WEBAUTHN') {
    return 'Biometria (Face ID / Touch ID)';
  }
  return 'Sessão autenticada';
}

export function formatGpsStatusLabel(
  status: string,
  workplaceName?: string | null,
  distanceMeters?: number | null
): string {
  if (status === 'VALIDADO_PERIMETRO') {
    const place = workplaceName ? `${workplaceName}` : 'Local autorizado';
    const dist = typeof distanceMeters === 'number' ? ` (${distanceMeters} m)` : '';
    return `Validada · ${place}${dist}`;
  }
  if (status === 'CAPTURADO') {
    return 'GPS capturado (sem perímetro definido)';
  }
  if (status === 'DISPENSA_GPS') {
    return 'GPS dispensado pela empresa';
  }
  if (status === 'INDISPONIVEL') {
    return 'GPS indisponível';
  }
  return 'Pendente';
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
