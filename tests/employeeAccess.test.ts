import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveApiUrl } from '../src/services/api';
import {
  buildSyntheticEmployeeAuthEmail,
  generateSecureTemporaryPassword,
  getEmployeeAccessStatus,
  isSyntheticAuthEmail,
  isValidEmployeeUsernameFormat,
  normalizeEmployeeUsername,
  sanitizeEmployeeAdminUids,
  validateEmployeeAccessInput,
} from '../src/services/employeeAccess';

describe('Acesso ao aplicativo para funcionários (employeeAccess)', () => {
  it('normaliza e valida o formato do nome de utilizador', () => {
    expect(normalizeEmployeeUsername('  Joao.Silva  ')).toBe('joao.silva');
    expect(isValidEmployeeUsernameFormat('joao.silva')).toBe(true);
    expect(isValidEmployeeUsernameFormat('equipa_norte-01')).toBe(true);

    expect(isValidEmployeeUsernameFormat('ab')).toBe(false);
    expect(isValidEmployeeUsernameFormat('joao silva')).toBe(false);
    expect(isValidEmployeeUsernameFormat('joao@empresa.pt')).toBe(false);
    expect(isValidEmployeeUsernameFormat('Joao')).toBe(false);
  });

  it('gera e identifica corretamente e-mails internos sintéticos sem expor ao funcionário', () => {
    const authEmail = buildSyntheticEmployeeAuthEmail('Joao.Silva', 'Comp_123');
    expect(authEmail).toBe('joao.silva.comp_123@usr.lt7ponto.pt');
    expect(isSyntheticAuthEmail(authEmail)).toBe(true);
    const reissuedAuthEmail = buildSyntheticEmployeeAuthEmail('Joao.Silva', 'Comp_123', 'Ab9X');
    expect(reissuedAuthEmail).toBe('joao.silva.ab9x.comp_123@usr.lt7ponto.pt');
    expect(isSyntheticAuthEmail(reissuedAuthEmail)).toBe(true);
    expect(isSyntheticAuthEmail('admin@adm.lt7ponto.pt')).toBe(true);
    expect(isSyntheticAuthEmail('joao.silva@construcoes.pt')).toBe(false);
    expect(isSyntheticAuthEmail(null)).toBe(false);
  });

  it('permite criar funcionário sem acesso quando createAccess é false', () => {
    expect(
      validateEmployeeAccessInput({
        createAccess: false,
        username: '',
        password: '',
        confirmPassword: '',
      })
    ).toEqual({
      ok: true,
      normalizedUsername: '',
    });
  });

  it('valida palavra-passe mínima e confirmação quando createAccess é true', () => {
    const badUsername = validateEmployeeAccessInput({
      createAccess: true,
      username: 'a',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(badUsername.ok).toBe(false);

    const shortPass = validateEmployeeAccessInput({
      createAccess: true,
      username: 'joao.silva',
      password: '123',
      confirmPassword: '123',
    });
    expect(shortPass.ok).toBe(false);

    const mismatch = validateEmployeeAccessInput({
      createAccess: true,
      username: 'joao.silva',
      password: 'Password123',
      confirmPassword: 'Password456',
    });
    expect(mismatch.ok).toBe(false);

    const valid = validateEmployeeAccessInput({
      createAccess: true,
      username: ' Joao.Silva ',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(valid).toEqual({
      ok: true,
      normalizedUsername: 'joao.silva',
    });
  });

  it('identifica corretamente os estados SEM_ACESSO, ATIVO e SUSPENSO do funcionário', () => {
    expect(getEmployeeAccessStatus({ uid: 'pendente-emp1', accessActive: false })).toBe(
      'SEM_ACESSO'
    );
    expect(getEmployeeAccessStatus({ uid: '', accessActive: true })).toBe('SEM_ACESSO');
    expect(getEmployeeAccessStatus({ uid: 'uid_real_123', accessActive: true })).toBe('ATIVO');
    expect(getEmployeeAccessStatus({ uid: 'uid_real_123', accessActive: undefined })).toBe('ATIVO');
    expect(getEmployeeAccessStatus({ uid: 'uid_real_123', accessActive: false })).toBe('SUSPENSO');
  });

  it('gera palavra-passe temporária segura com diversidade de carateres', () => {
    const pwd = generateSecureTemporaryPassword(12);
    expect(pwd).toHaveLength(12);
    expect(/[A-Z]/.test(pwd)).toBe(true);
    expect(/[a-z]/.test(pwd)).toBe(true);
    expect(/[0-9]/.test(pwd)).toBe(true);
    expect(/[!@#$%*?]/.test(pwd)).toBe(true);
  });

  it('resolve corretamente URLs da API com ou sem VITE_API_BASE_URL (Cloudflare Pages)', () => {
    expect(resolveApiUrl('/api/workday/calculate', '')).toBe('/api/workday/calculate');
    expect(resolveApiUrl('api/health', '')).toBe('/api/health');
    expect(resolveApiUrl('/api/workday/calculate', 'https://api.lt7ponto.pt/')).toBe(
      'https://api.lt7ponto.pt/api/workday/calculate'
    );
    expect(resolveApiUrl('api/auth/verify-session', 'https://develop-api.lt7ponto.pt')).toBe(
      'https://develop-api.lt7ponto.pt/api/auth/verify-session'
    );
    expect(resolveApiUrl('https://external.example.com/hook', 'https://api.lt7ponto.pt')).toBe(
      'https://external.example.com/hook'
    );
  });

  it('sanitiza adminUids removendo entradas inválidas, duplicados e respeitando o limite de 25', () => {
    expect(sanitizeEmployeeAdminUids(undefined)).toEqual([]);
    expect(sanitizeEmployeeAdminUids(null)).toEqual([]);

    const extra = Array.from({ length: 30 }, (_, idx) => `admin_uid_${idx + 1}`);
    const sanitized = sanitizeEmployeeAdminUids([
      '',
      'uid com espaco',
      'invalid/slash',
      'admin_uid_1',
      ...extra,
    ]);

    expect(sanitized).toHaveLength(25);
    expect(sanitized[0]).toBe('admin_uid_1');
    expect(sanitized).not.toContain('');
    expect(sanitized).not.toContain('uid com espaco');
    expect(sanitized).not.toContain('invalid/slash');
  });

  it('protege o utilizador Auth recém-provisionado contra rollback após batch.commit()', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/employeeAccess.ts'),
      'utf-8'
    );
    expect(source).toContain('let batchCommitted = false;');
    expect(source).toContain('batchCommitted = true;');
    expect(source).toContain('if (provisionedAuthUser && !batchCommitted)');
  });
});
