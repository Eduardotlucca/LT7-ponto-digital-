export type UserRole = 'SUPERADMIN' | 'ADMINISTRADOR' | 'FUNCIONARIO';

export type CompanyStatus = 'ATIVA' | 'SUSPENSA' | 'TRIAL';

export type TimeEntryType = 'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'SAIDA';

export type VerificationMethod = 'BIOMETRIA_WEBAUTHN' | 'SESSAO_PADRAO';

export type GpsStatus =
  | 'VALIDADO_PERIMETRO'
  | 'CAPTURADO'
  | 'DISPENSA_GPS'
  | 'PENDENTE_MODULO_GPS'
  | 'INDISPONIVEL';

export type GeofenceStatus = 'DENTRO_PERIMETRO' | 'FORA_PERIMETRO' | 'SEM_PERIMETRO_ATIVO';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface PlanRecord {
  id: string;
  name: string;
  monthlyPriceEur: number;
  maxEmployees: number;
  features: string[];
  active: boolean;
}

export interface GlobalSettingsRecord {
  id: string;
  defaultTimezone: string;
  defaultCurrency: string;
  auditRetentionDays: number;
  requireGpsByDefault: boolean;
  updatedByUid: string;
}

export interface CompanyRecord {
  id: string;
  name: string;
  nif: string;
  email: string;
  phone: string;
  address: string;
  postalCode: string;
  city: string;
  timezone: 'Europe/Lisbon';
  currency: 'EUR';
  planId: string;
  status: CompanyStatus;
  requireGpsOnClock: boolean;
  maxGpsAccuracyMeters?: number;
  pushRemindersEnabled?: boolean;
  reminderGraceMinutes?: number;
  toleranceMinutes: number;
  normalHourlyRateEur?: number;
  overtimeHourlyRateEur?: number;
  workplaceIds?: string[];
  adminUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfileRecord {
  uid: string;
  fullName: string;
  email: string;
  phone?: string;
  role: UserRole;
  companyId: string | null;
  jobTitle?: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InvitationRecord {
  id: string;
  email: string;
  fullName: string;
  role: 'ADMINISTRADOR' | 'FUNCIONARIO';
  companyId: string;
  jobTitle?: string;
  status: 'PENDENTE' | 'ACEITE';
  adminUids: string[];
}

export interface EmployeeRecord {
  id: string;
  companyId: string;
  uid: string;
  fullName: string;
  email?: string;
  phone?: string;
  nif?: string;
  jobTitle?: string;
  department?: string;
  scheduleId?: string | null;
  workplaceId?: string | null;
  status: 'ATIVO' | 'INATIVO';
  adminUids: string[];
}

export interface WorkplaceRecord {
  id: string;
  companyId: string;
  name: string;
  address?: string;
  postalCode?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  radiusMeters: number;
  active: boolean;
  adminUids: string[];
}

export interface ScheduleRecord {
  id: string;
  companyId: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  dailyMinutes: number;
  workDays: string[];
  active: boolean;
  adminUids: string[];
}

export interface TimeEntryRecord {
  id: string;
  companyId: string;
  employeeUid: string;
  employeeName: string;
  type: TimeEntryType;
  recordedAtIso: string;
  timezone: 'Europe/Lisbon';
  source: 'PWA' | 'PAINEL';
  gpsStatus: GpsStatus;
  gpsCapturedAtIso?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  workplaceId?: string | null;
  workplaceName?: string | null;
  distanceMeters?: number | null;
  geofenceRadiusMeters?: number | null;
  geofenceStatus?: GeofenceStatus;
  verificationMethod?: VerificationMethod;
  biometricCredentialId?: string | null;
  biometricVerifiedAtIso?: string | null;
  integrityHash: string;
  adminUids: string[];
}

export interface BiometricCredentialRecord {
  id: string;
  credentialId: string;
  companyId: string;
  ownerUid: string;
  publicKeySpki: string;
  algorithm: -7 | -257;
  deviceLabel: string;
  lastUsedAtIso: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PushSubscriptionRecord {
  id: string;
  companyId: string;
  ownerUid: string;
  employeeName: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  vapidPublicKey: string;
  deviceLabel: string;
  enabled: boolean;
  adminUids: string[];
  lastNotifiedAtIso?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OccurrenceRecord {
  id: string;
  companyId: string;
  employeeUid: string;
  employeeName: string;
  type: 'FERIAS' | 'FALTA_JUSTIFICADA' | 'ATRASO' | 'BAIXA_MEDICA' | 'OUTRO';
  dateLabel: string;
  notes: string;
  status: 'PENDENTE' | 'APROVADA' | 'REJEITADA';
  adminUids: string[];
}

export interface TimesheetRecord {
  id: string;
  companyId: string;
  employeeUid: string;
  employeeName: string;
  periodLabel: string;
  status: 'ABERTO' | 'FECHADO' | 'ASSINADO';
  adminUids: string[];
}

export interface SignatureRecord {
  id: string;
  companyId: string;
  timesheetId: string;
  employeeUid: string;
  employeeName: string;
  periodLabel: string;
  employeeSigned: boolean;
  employerSigned: boolean;
  status: 'AGUARDA_FUNCIONARIO' | 'AGUARDA_EMPRESA' | 'CONCLUIDA';
  adminUids: string[];
}

export interface ReportRecord {
  id: string;
  companyId: string;
  employeeUid?: string | null;
  title: string;
  periodLabel: string;
  format: 'PDF';
  status: 'PREPARADO' | 'GERADO';
  requestedByUid: string;
  adminUids: string[];
}

export interface AuditLogRecord {
  id: string;
  companyId?: string | null;
  actorUid: string;
  actorRole: UserRole;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  adminUids: string[];
  createdAt?: unknown;
}
