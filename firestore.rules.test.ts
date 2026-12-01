// Testes de referência para validação das regras de segurança do Ponto Digital
// Verifica que os 12 payloads adversariais (Dirty Dozen) em security_spec.md são rejeitados.

export interface SecurityTestCase {
  id: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  rationale: string;
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    collection: 'companies',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Shadow field rejeitado por keys().hasOnly()',
  },
  {
    id: 'DD-02',
    collection: 'companies',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'email_verified == false bloqueado por isVerifiedUser()',
  },
  {
    id: 'DD-03',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'PII isolado ao próprio utilizador, admin da empresa ou superadmin',
  },
  {
    id: 'DD-04',
    collection: 'employees',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'Listagem exige uid em adminUids ou uid próprio',
  },
  {
    id: 'DD-05',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Auto-escalada de role bloqueada',
  },
  {
    id: 'DD-06',
    collection: 'timeEntries',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Registo de ponto estritamente imutável',
  },
  {
    id: 'DD-07',
    collection: 'timeEntries',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'employeeUid deve corresponder a request.auth.uid',
  },
  {
    id: 'DD-08',
    collection: 'workplaces',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'ID poisoning bloqueado por isValidId()',
  },
  {
    id: 'DD-09',
    collection: 'timeEntries',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'createdAt deve corresponder a request.time',
  },
  {
    id: 'DD-10',
    collection: 'employees',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'companyId inexistente rejeitado por exists()',
  },
  {
    id: 'DD-11',
    collection: 'auditLogs',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    rationale: 'Auditoria append-only proíbe delete',
  },
  {
    id: 'DD-12',
    collection: 'employees',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'adminUids limitado a 25 elementos string',
  },
  {
    id: 'DD-13',
    collection: 'biometricCredentials',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'publicKeySpki, credentialId e ownerUid imutáveis após registo',
  },
  {
    id: 'DD-14',
    collection: 'timeEntries',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale:
      'Exige coordenadas GPS válidas, local ativo da empresa e distância dentro de radiusMeters quando requireGpsOnClock está ativo',
  },
  {
    id: 'DD-15',
    collection: 'pushSubscriptions',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale:
      'Subscrição Push exige ownerUid == request.auth.uid, endpoint HTTPS válido e pertença à empresa',
  },
  {
    id: 'DD-16',
    collection: 'timeEntries',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale:
      'Precisão GPS deve respeitar maxGpsAccuracyMeters (30 m por omissão) e gpsCapturedAtIso válido',
  },
  {
    id: 'DD-17',
    collection: 'workplaceTransfers',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Histórico de transferências entre obras é estritamente imutável',
  },
  {
    id: 'DD-18',
    collection: 'workplaceTransfers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Transferência exige companyId da empresa e employeeUid == request.auth.uid',
  },
  {
    id: 'DD-19',
    collection: 'compensationRates',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Histórico de remuneração horária é append-only sem mutação retroativa',
  },
  {
    id: 'DD-20',
    collection: 'adminUsernames',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'Listagem global de usernames de administradores é bloqueada',
  },
  {
    id: 'DD-21',
    collection: 'adminUsernames',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Apenas admin ativo da própria empresa ou Superadmin pode registar adminUsername',
  },
  {
    id: 'DD-22',
    collection: 'employees',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Administrador com active == false perde imediatamente permissões na empresa',
  },
  {
    id: 'DD-23',
    collection: 'modulePermissions',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale:
      'Apenas Superadmin pode alterar modulePermissions/default e superadmin_modules é imutável como true',
  },
  {
    id: 'DD-24',
    collection: 'userSessions',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale:
      'Versão da sessão deve incrementar monotonicamente (+1) apenas pelo próprio utilizador autenticado',
  },
  {
    id: 'DD-25',
    collection: 'userSessions',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Identificador de sessão ativa isolado ao próprio utilizador ou Superadmin',
  },
  {
    id: 'DD-26',
    collection: 'timeEntries',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale:
      'Bloqueia marcação de ponto no Firestore quando o módulo employee_clock_in está desativado para FUNCIONARIO',
  },
];
