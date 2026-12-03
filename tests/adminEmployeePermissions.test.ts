import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isFirestorePermissionDeniedError } from '../src/services/employeeAccess';

function readWorkspaceFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf-8');
}

describe('Permissões do administrador para gerir e criar funcionários', () => {
  it('regras allow list em firestore.rules não usam regex isValidId(existing().companyId) nem helpers incompatíveis com queries', () => {
    const rules = readWorkspaceFile('firestore.rules');

    const allowListBlocks = Array.from(
      rules.matchAll(/allow\s+list\s*:[\s\S]*?;/g),
      (match) => match[0]
    );
    expect(allowListBlocks.length).toBeGreaterThanOrEqual(15);

    for (const block of allowListBlocks) {
      expect(block).not.toContain('isValidId(');
      expect(block).not.toContain('.matches(');
      expect(block).not.toContain('canSuperOrAdminAccessAnyModuleWithRes(');
      expect(block).not.toContain('canReadOwnEmployeeRecord(');
      expect(block).not.toContain('isAdminOfCompany(');
    }
  });

  it('helpers de listagem em firestore.rules validam utilizador autorizado, ativo e companyId igual sem quebrar isolamento multiempresa', () => {
    const rules = readWorkspaceFile('firestore.rules');

    expect(rules).toContain('function isCompanyMemberForList(uRes, companyId)');
    expect(rules).toContain('isAuthorizedPrincipalDoc(uRes.data)');
    expect(rules).toContain('uRes.data.active == true');
    expect(rules).toContain("(!('accessDeleted' in uRes.data) || uRes.data.accessDeleted != true)");
    expect(rules).toContain('companyId == uRes.data.companyId');

    expect(rules).toContain(
      'function canSuperOrAdminListAnyModuleWithRes(uRes, companyId, adminKeys)'
    );
    expect(rules).toContain(
      'function canListCompanyMemberOrAdmin(uRes, companyId, ownerUid, adminKeys, employeeKeys)'
    );

    // Coleções críticas da gestão de funcionários usam os helpers list-safe
    expect(rules).toMatch(
      /match \/employees\/\{employeeId\}[\s\S]*?canSuperOrAdminListAnyModuleWithRes\(userResource\(\), existing\(\)\.companyId,/
    );
    expect(rules).toMatch(
      /match \/workplaces\/\{workplaceId\}[\s\S]*?canSuperOrAdminListAnyModuleWithRes\(userResource\(\), existing\(\)\.companyId,/
    );
    expect(rules).toMatch(
      /match \/schedules\/\{scheduleId\}[\s\S]*?canSuperOrAdminListAnyModuleWithRes\(userResource\(\), existing\(\)\.companyId,/
    );
    expect(rules).toMatch(
      /match \/compensationRates\/\{rateId\}[\s\S]*?canListCompanyMemberOrAdmin\(userResource\(\), existing\(\)\.companyId,/
    );
  });

  it('permite atualização de obras de funcionários por admin_workplaces ou admin_employees sem abrir acesso indevido', () => {
    const rules = readWorkspaceFile('firestore.rules');
    expect(rules).toContain(
      "incomingData.diff(existingData).affectedKeys().hasOnly(['workplaceId', 'workplaceIds', 'updatedAt']) && hasAnyAdminModuleWithResources(uRes.data, companyResource(existingData.companyId), moduleConfigResource(), ['admin_workplaces', 'admin_employees'])"
    );
  });

  it('deteta corretamente erros permission-denied do Firestore sem confundir com outros erros', () => {
    expect(isFirestorePermissionDeniedError({ code: 'permission-denied' })).toBe(true);
    expect(isFirestorePermissionDeniedError({ code: 'firestore/permission-denied' })).toBe(true);
    expect(
      isFirestorePermissionDeniedError(new Error('Missing or insufficient permissions.'))
    ).toBe(true);

    expect(isFirestorePermissionDeniedError({ code: 'auth/wrong-password' })).toBe(false);
    expect(isFirestorePermissionDeniedError(new Error('Network timeout'))).toBe(false);
    expect(isFirestorePermissionDeniedError(null)).toBe(false);
  });

  it('desacopla convites opcionais do batch atómico de criação de funcionário e evita falha em getDoc de users/invitations ausentes', () => {
    const serviceSource = readWorkspaceFile('src/services/employeeAccess.ts');
    const pageSource = readWorkspaceFile('src/pages/admin/EmployeesPage.tsx');

    // Criação de funcionário não coloca invitations dentro do batch principal
    const batchSectionMatch = serviceSource.match(
      /batch\.set\(empRef, newEmpPayload\);[\s\S]*?await batch\.commit\(\);/
    );
    expect(batchSectionMatch?.[0]).toBeTruthy();
    expect(batchSectionMatch?.[0]).not.toContain("doc(db, 'invitations'");

    // Sincronização de convite opcional corre de forma resiliente após commit / edição
    expect(serviceSource).toContain('export async function syncEmployeeEmailInvitationSafe(');
    expect(serviceSource).toContain('await syncEmployeeEmailInvitationSafe(');
    expect(pageSource).toContain('await syncEmployeeEmailInvitationSafe(');
    expect(pageSource).not.toContain("doc(db, 'invitations', effectiveEmail)");

    // Leituras de users/{uid} em gestão de acessos usam proteção contra permission-denied quando doc não existe
    expect(serviceSource).toContain('async function safeGetDoc(');
    expect(serviceSource).not.toMatch(/getDoc\(doc\(db, 'users'/);
    expect(serviceSource).not.toMatch(/getDoc\(userRef\)/);
  });
});
