import type {
  AdminModulePermissions,
  CompanyModulePermissions,
  EmployeeModulePermissions,
} from '../../shared/modules';

export type UserRole = 'SUPERADMIN' | 'ADMINISTRADOR' | 'FUNCIONARIO';

export type CompanyStatus = 'ATIVA' | 'SUSPENSA' | 'TRIAL';

export type TimeEntryType =
  'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'TRANSFERENCIA_OBRA' | 'SAIDA';

export type VerificationMethod = 'BIOMETRIA_WEBAUTHN' | 'SESSAO_PADRAO';

export type GpsStatus =
  'VALIDADO_PERIMETRO' | 'CAPTURADO' | 'DISPENSA_GPS' | 'PENDENTE_MODULO_GPS' | 'INDISPONIVEL';

export type GeofenceStatus = 'DENTRO_PERIMETRO' | 'FORA_PERIMETRO' | 'SEM_PERIMETRO_ATIVO';

export type CompensationChangeScope = 'INDIVIDUAL' | 'LOTE' | 'GRUPO' | 'OBRA';

export type AdminAuthMode = 'GOOGLE_OR_EMAIL' | 'USERNAME_PASSWORD';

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

export interface ModulePermissionsRecord {
  id: string;
  superadmin: Record<string, boolean>;
  administrador: Record<string, boolean>;
  funcionario: Record<string, boolean>;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface UserSessionRecord {
  uid: string;
  activeSessionId: string;
  version: number;
  deviceLabel?: string;
  issuedAtIso: string;
  updatedAt?: unknown;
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
  logoUrl?: string | null;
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
  enabledModules?: CompanyModulePermissions | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfileRecord {
  uid: string;
  fullName: string;
  email: string;
  username?: string;
  authEmail?: string;
  authMode?: AdminAuthMode;
  phone?: string;
  role: UserRole;
  companyId: string | null;
  jobTitle?: string;
  active: boolean;
  forcePasswordChange?: boolean;
  createdByUid?: string | null;
  lastLoginAtIso?: string | null;
  accessDeleted?: boolean;
  revokedAtIso?: string | null;
  preferredLanguage?: 'pt' | 'en';
  adminModules?: AdminModulePermissions | null;
  employeeModules?: EmployeeModulePermissions | null;
  mobileOnly?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminUsernameRecord {
  id: string;
  uid: string;
  username: string;
  companyId: string;
  authEmail: string;
  active: boolean;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppUsernameRecord {
  id: string;
  uid: string;
  username: string;
  role: 'ADMINISTRADOR' | 'FUNCIONARIO';
  companyId: string;
  employeeId?: string | null;
  authEmail: string;
  active: boolean;
  createdByUid: string;
  adminUids: string[];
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
  employeeGroup?: string;
  scheduleId?: string | null;
  workplaceId?: string | null;
  workplaceIds?: string[];
  normalHourlyRateEur?: number | null;
  overtimeHourlyRateEur?: number | null;
  rateEffectiveFrom?: string | null;
  username?: string | null;
  temporaryPassword?: string | null;
  accessActive?: boolean;
  forcePasswordChange?: boolean;
  accessCreatedAtIso?: string | null;
  accessSuspendedAtIso?: string | null;
  accessRevokedAtIso?: string | null;
  previousUids?: string[];
  lastLoginAtIso?: string | null;
  employeeModules?: EmployeeModulePermissions | null;
  mobileOnly?: boolean;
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
  previousWorkplaceId?: string | null;
  previousWorkplaceName?: string | null;
  distanceMeters?: number | null;
  geofenceRadiusMeters?: number | null;
  geofenceStatus?: GeofenceStatus;
  verificationMethod?: VerificationMethod;
  biometricCredentialId?: string | null;
  biometricVerifiedAtIso?: string | null;
  integrityHash: string;
  adminUids: string[];
}

export interface WorkplaceTransferRecord {
  id: string;
  companyId: string;
  employeeUid: string;
  employeeName: string;
  dateKey: string;
  transferredAtIso: string;
  fromWorkplaceId?: string | null;
  fromWorkplaceName?: string | null;
  toWorkplaceId: string;
  toWorkplaceName: string;
  timeEntryId: string;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  actorUid: string;
  actorName?: string;
  adminUids: string[];
  createdAt?: unknown;
}

export interface CompensationRateRecord {
  id: string;
  companyId: string;
  employeeId: string;
  employeeUid: string;
  employeeName: string;
  normalHourlyRateEur: number;
  overtimeHourlyRateEur: number;
  effectiveFromDate: string;
  previousNormalRateEur?: number | null;
  previousOvertimeRateEur?: number | null;
  scope: CompensationChangeScope;
  scopeLabel?: string;
  reason?: string;
  actorUid: string;
  actorName?: string;
  actorUsername?: string;
  adminUids: string[];
  createdAt?: unknown;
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
  dailyReminderEnabled?: boolean;
  useAssignedSchedule?: boolean;
  reminderEntradaTime?: string | null;
  reminderSaidaTime?: string | null;
  reminderDays?: string[];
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
  daysWorked?: number;
  normalMinutes?: number;
  overtimeMinutes?: number;
  pausedMinutes?: number;
  totalWorkedMinutes?: number;
  expectedMinutes?: number;
  normalHourlyRateEur?: number;
  overtimeHourlyRateEur?: number;
  normalPayEur?: number;
  overtimePayEur?: number;
  totalPayEur?: number;
  incompleteDaysCount?: number;
  verifiedEntriesCount?: number;
  totalEntriesCount?: number;
  integrityValid?: boolean;
  calculationHash?: string | null;
  calculatedAtIso?: string | null;
  calculatedByUid?: string | null;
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
  workplaceId?: string | null;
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
  actorName?: string;
  actorUsername?: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  adminUids: string[];
  createdAt?: unknown;
}

export function getEmployeeAssignedWorkplaceIds(
  employee?: Pick<EmployeeRecord, 'workplaceId' | 'workplaceIds'> | null
): string[] {
  if (!employee) return [];
  const raw = [
    ...(Array.isArray(employee.workplaceIds) ? employee.workplaceIds : []),
    ...(employee.workplaceId ? [employee.workplaceId] : []),
  ];
  return Array.from(
    new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))
  );
}
