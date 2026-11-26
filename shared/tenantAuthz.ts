export interface AuthzCallerProfile {
  uid: string;
  role: string;
  companyId: string | null;
  active: boolean;
  accessDeleted?: boolean;
}

export interface AuthzCompanyState {
  id: string;
  status: string;
}

export type TenantAccessRequirement = 'ANY_ACTIVE_MEMBER' | 'ADMIN_OR_SUPERADMIN' | 'SELF_OR_ADMIN';

export type TenantAccessReasonCode =
  | 'OK'
  | 'PROFILE_INACTIVE'
  | 'PROFILE_DELETED'
  | 'COMPANY_NOT_FOUND'
  | 'COMPANY_SUSPENDED'
  | 'CROSS_TENANT_DENIED'
  | 'ROLE_FORBIDDEN'
  | 'CROSS_EMPLOYEE_DENIED';

export interface TenantAccessDecision {
  allowed: boolean;
  statusCode: 200 | 403 | 404;
  code: TenantAccessReasonCode;
  error?: string;
  effectiveEmployeeUid?: string | null;
}

export function evaluateTenantEndpointAccess(params: {
  callerProfile: AuthzCallerProfile | null;
  targetCompanyId: string;
  company: AuthzCompanyState | null;
  requirement: TenantAccessRequirement;
  requestedEmployeeUid?: string | null;
}): TenantAccessDecision {
  const {
    callerProfile,
    targetCompanyId,
    company,
    requirement,
    requestedEmployeeUid = null,
  } = params;

  if (!callerProfile) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'PROFILE_INACTIVE',
      error: 'Conta sem perfil ativo autorizado.',
    };
  }

  if (callerProfile.accessDeleted) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'PROFILE_DELETED',
      error: 'O seu acesso ao aplicativo foi excluído pelo administrador.',
    };
  }

  if (!callerProfile.active) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'PROFILE_INACTIVE',
      error: 'O seu acesso encontra-se suspenso ou desativado.',
    };
  }

  const isSuperadmin = callerProfile.role === 'SUPERADMIN';
  const isCompanyAdmin =
    callerProfile.role === 'ADMINISTRADOR' && callerProfile.companyId === targetCompanyId;
  const isCompanyEmployee =
    callerProfile.role === 'FUNCIONARIO' && callerProfile.companyId === targetCompanyId;

  if (!isSuperadmin && callerProfile.companyId !== targetCompanyId) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'CROSS_TENANT_DENIED',
      error: 'Sem permissão para aceder a dados de outra empresa.',
    };
  }

  if (requirement === 'ADMIN_OR_SUPERADMIN' && !isSuperadmin && !isCompanyAdmin) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ROLE_FORBIDDEN',
      error:
        'Apenas administradores ativos da empresa ou superadministradores podem executar esta operação.',
    };
  }

  if (!isSuperadmin && !isCompanyAdmin && !isCompanyEmployee) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ROLE_FORBIDDEN',
      error: 'Perfil sem permissão para aceder a esta empresa.',
    };
  }

  if (!company || company.id !== targetCompanyId) {
    return {
      allowed: false,
      statusCode: 404,
      code: 'COMPANY_NOT_FOUND',
      error: 'Empresa não encontrada ou sem permissão de acesso.',
    };
  }

  if (company.status === 'SUSPENSA') {
    return {
      allowed: false,
      statusCode: 403,
      code: 'COMPANY_SUSPENDED',
      error: 'A conta desta empresa encontra-se temporariamente suspensa.',
    };
  }

  if (requirement === 'SELF_OR_ADMIN' && isCompanyEmployee) {
    if (requestedEmployeeUid && requestedEmployeeUid !== callerProfile.uid) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'CROSS_EMPLOYEE_DENIED',
        error: 'Colaboradores só podem consultar os seus próprios registos.',
      };
    }

    return {
      allowed: true,
      statusCode: 200,
      code: 'OK',
      effectiveEmployeeUid: callerProfile.uid,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    code: 'OK',
    effectiveEmployeeUid: requestedEmployeeUid,
  };
}

export function evaluatePunchSubmissionAuthority(params: {
  callerProfile: AuthzCallerProfile | null;
  targetCompanyId: string;
  company: AuthzCompanyState | null;
  isImpersonating?: boolean;
  impersonatedEmployeeUid?: string | null;
}): TenantAccessDecision {
  const {
    callerProfile,
    targetCompanyId,
    company,
    isImpersonating = false,
    impersonatedEmployeeUid = null,
  } = params;

  const baseDecision = evaluateTenantEndpointAccess({
    callerProfile,
    targetCompanyId,
    company,
    requirement: 'ANY_ACTIVE_MEMBER',
  });

  if (!baseDecision.allowed) {
    return baseDecision;
  }

  if (
    isImpersonating ||
    (impersonatedEmployeeUid && impersonatedEmployeeUid !== callerProfile?.uid)
  ) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ROLE_FORBIDDEN',
      error:
        'O acesso administrativo permite apenas visualização e teste; marcações reais exigem autenticação do próprio funcionário.',
    };
  }

  return baseDecision;
}
