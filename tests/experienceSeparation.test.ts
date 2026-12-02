import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getHomePathForRole } from '../src/components/routing/ProtectedRoute';
import { evaluateTenantEndpointAccess } from '../shared/tenantAuthz';
import {
  buildCanonicalWebAdminUrl,
  clearWebExperienceOverride,
  enableWebExperienceOverride,
  hasWebExperienceOverride,
  isDesktopPcUserAgent,
  isEmployeeMobileDeviceAllowed,
  isHandheldPhoneUserAgent,
  isMobileExperienceDevice,
  isMobileOrTabletUserAgent,
  shouldShowAdminMobileNotice,
} from '../src/utils/experienceMode';

function createSessionStorageWindowStub(initialWidth = 1280) {
  const store = new Map<string, string>();
  return {
    innerWidth: initialWidth,
    location: { origin: 'https://lt7ponto.web.app' },
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
}

describe('Separação de experiências Web (Gestão) e Mobile (Funcionários)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('identifica dispositivos móveis vs computadores com precisão', () => {
    const androidPhoneUa =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36';
    const iphoneUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
    const desktopUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';

    expect(isHandheldPhoneUserAgent(androidPhoneUa)).toBe(true);
    expect(isHandheldPhoneUserAgent(iphoneUa)).toBe(true);
    expect(isHandheldPhoneUserAgent(desktopUa)).toBe(false);

    // Smartphones em retrato ou paisagem (< 900px) são tratados como experiência Mobile
    expect(isMobileExperienceDevice(390, iphoneUa)).toBe(true);
    expect(isMobileExperienceDevice(844, iphoneUa)).toBe(true);
    expect(isMobileExperienceDevice(412, androidPhoneUa)).toBe(true);

    // Computadores permanecem na experiência Web completa
    expect(isMobileExperienceDevice(1280, desktopUa)).toBe(false);
    expect(isMobileExperienceDevice(1024, desktopUa)).toBe(false);

    // Janela muito estreita (< 768px) ativa experiência Mobile
    expect(isMobileExperienceDevice(640, desktopUa)).toBe(true);
  });

  it('mostra o aviso de acesso Web ao administrador apenas no telemóvel e preserva permissões após aceder à versão Web', () => {
    vi.stubGlobal('window', createSessionStorageWindowStub(390));

    // Administrador no telemóvel vê o aviso antes do override
    expect(
      shouldShowAdminMobileNotice({
        role: 'ADMINISTRADOR',
        widthPx: 390,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile',
      })
    ).toBe(true);

    // Ao clicar em "Aceder à versão Web", desbloqueia apenas na sessão sem alterar perfil/permissões
    enableWebExperienceOverride();
    expect(hasWebExperienceOverride()).toBe(true);
    expect(
      shouldShowAdminMobileNotice({
        role: 'ADMINISTRADOR',
        widthPx: 390,
      })
    ).toBe(false);

    // Limpeza ao terminar sessão restaura o comportamento padrão
    clearWebExperienceOverride();
    expect(hasWebExperienceOverride()).toBe(false);

    // Em computador nunca bloqueia o administrador
    expect(
      shouldShowAdminMobileNotice({
        role: 'ADMINISTRADOR',
        widthPx: 1366,
      })
    ).toBe(false);

    // Funcionários e Superadmin não disparam o aviso de administrador de empresa
    expect(shouldShowAdminMobileNotice({ role: 'FUNCIONARIO', widthPx: 390 })).toBe(false);
    expect(shouldShowAdminMobileNotice({ role: 'SUPERADMIN', widthPx: 390 })).toBe(false);
  });

  it('constrói corretamente o URL canónico da versão Web e mantém a mensagem oficial no gate', () => {
    expect(buildCanonicalWebAdminUrl('https://app.lt7ponto.pt', '/admin/relatorios')).toBe(
      'https://app.lt7ponto.pt/admin/relatorios'
    );
    expect(buildCanonicalWebAdminUrl('https://app.lt7ponto.pt/', '/outra')).toBe(
      'https://app.lt7ponto.pt/admin'
    );

    const gateCode = fs
      .readFileSync(
        path.resolve(process.cwd(), 'src/components/routing/AdminWebAccessGate.tsx'),
        'utf-8'
      )
      .replace(/\s+/g, ' ');
    expect(gateCode).toContain(
      'Para acessar todas as ferramentas de gerenciamento da sua empresa, utilize o LT7 pelo navegador de um computador.'
    );
  });

  it('garante code splitting entre módulos Web de gestão e Mobile de funcionários sem dependências pesadas no portal mobile', () => {
    const appCode = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    expect(appCode).toContain('lazy(');
    expect(appCode).toContain('<AdminWebAccessGate />');

    const mobileFiles = [
      'src/components/layouts/EmployeeLayout.tsx',
      'src/pages/employee/ClockInPage.tsx',
      'src/pages/employee/EmployeeHomePage.tsx',
      'src/pages/employee/HistoryPage.tsx',
      'src/pages/employee/MyEspelhoPage.tsx',
      'src/pages/employee/MyJustificationsPage.tsx',
      'src/pages/employee/MyProfilePage.tsx',
    ];

    for (const relPath of mobileFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
      expect(content).not.toContain('jspdf');
      expect(content).not.toContain('html2canvas');
      expect(content).not.toContain('leaflet');
      expect(content).not.toContain('pages/admin');
      expect(content).not.toContain('pages/superadmin');
    }

    const reportsCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/admin/ReportsPage.tsx'),
      'utf-8'
    );
    expect(reportsCode).toContain("await import('../../utils/pdfReportGenerator')");

    const timeEntriesCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/admin/TimeEntriesPage.tsx'),
      'utf-8'
    );
    expect(timeEntriesCode).toContain("import('../../components/maps/TimeEntryMap')");
  });

  it('impede acesso de funcionários a rotas administrativas e endpoints administrativos multi-tenant no backend', () => {
    expect(getHomePathForRole('FUNCIONARIO')).toBe('/app');
    expect(getHomePathForRole('ADMINISTRADOR')).toBe('/admin');
    expect(getHomePathForRole('SUPERADMIN')).toBe('/superadmin');

    // Chamada direta de funcionário a endpoint administrativo deve ser bloqueada no backend
    const employeeCallingAdminEndpoint = evaluateTenantEndpointAccess({
      callerProfile: {
        uid: 'emp-1',
        role: 'FUNCIONARIO',
        companyId: 'empresa-a',
        active: true,
      },
      targetCompanyId: 'empresa-a',
      company: { id: 'empresa-a', status: 'ATIVA' },
      requirement: 'ADMIN_OR_SUPERADMIN',
    });
    expect(employeeCallingAdminEndpoint).toMatchObject({
      allowed: false,
      statusCode: 403,
      code: 'ROLE_FORBIDDEN',
    });

    // Isolamento multi-tenant bloqueia administrador da empresa A tentando aceder à empresa B
    const crossTenantAdmin = evaluateTenantEndpointAccess({
      callerProfile: {
        uid: 'adm-1',
        role: 'ADMINISTRADOR',
        companyId: 'empresa-a',
        active: true,
      },
      targetCompanyId: 'empresa-b',
      company: { id: 'empresa-b', status: 'ATIVA' },
      requirement: 'ADMIN_OR_SUPERADMIN',
    });
    expect(crossTenantAdmin).toMatchObject({
      allowed: false,
      statusCode: 403,
      code: 'CROSS_TENANT_DENIED',
    });

    // Verificar que /api/reports/blueprint no servidor exige ADMIN_OR_SUPERADMIN
    const serverCode = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
    const blueprintIdx = serverCode.indexOf("'/api/reports/blueprint'");
    expect(blueprintIdx).toBeGreaterThan(-1);
    const blueprintSnippet = serverCode.slice(blueprintIdx, blueprintIdx + 1200);
    expect(blueprintSnippet).toContain("requirement: 'ADMIN_OR_SUPERADMIN'");
  });

  it('bloqueia acesso de funcionários em computadores (PC) e permite apenas em dispositivos móveis', () => {
    const windowsUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
    const macDesktopUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15';
    const linuxDesktopUa = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0';
    const iphoneUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
    const androidPhoneUa =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36';
    const ipadSafariDesktopModeUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15';

    expect(isDesktopPcUserAgent(windowsUa, 0)).toBe(true);
    expect(isDesktopPcUserAgent(macDesktopUa, 0)).toBe(true);
    expect(isDesktopPcUserAgent(linuxDesktopUa, 0)).toBe(true);
    expect(isDesktopPcUserAgent(iphoneUa, 5)).toBe(false);
    expect(isDesktopPcUserAgent(androidPhoneUa, 5)).toBe(false);
    // iPadOS em modo desktop envia Macintosh + maxTouchPoints > 1
    expect(isMobileOrTabletUserAgent(ipadSafariDesktopModeUa, 5)).toBe(true);
    expect(isDesktopPcUserAgent(ipadSafariDesktopModeUa, 5)).toBe(false);

    // Funcionário no PC deve ser sempre bloqueado (independentemente da largura da janela)
    expect(
      isEmployeeMobileDeviceAllowed({
        role: 'FUNCIONARIO',
        userAgent: windowsUa,
        maxTouchPoints: 0,
      })
    ).toBe(false);
    expect(
      isEmployeeMobileDeviceAllowed({
        role: 'FUNCIONARIO',
        userAgent: macDesktopUa,
        maxTouchPoints: 0,
      })
    ).toBe(false);

    // Funcionário em telemóvel ou tablet é permitido
    expect(
      isEmployeeMobileDeviceAllowed({ role: 'FUNCIONARIO', userAgent: iphoneUa, maxTouchPoints: 5 })
    ).toBe(true);
    expect(
      isEmployeeMobileDeviceAllowed({
        role: 'FUNCIONARIO',
        userAgent: androidPhoneUa,
        maxTouchPoints: 5,
      })
    ).toBe(true);
    expect(
      isEmployeeMobileDeviceAllowed({
        role: 'FUNCIONARIO',
        userAgent: ipadSafariDesktopModeUa,
        maxTouchPoints: 5,
      })
    ).toBe(true);

    // Superadmin em modo de inspeção PWA no computador continua autorizado
    expect(
      isEmployeeMobileDeviceAllowed({
        role: 'FUNCIONARIO',
        isImpersonating: true,
        userAgent: windowsUa,
        maxTouchPoints: 0,
      })
    ).toBe(true);

    // Administradores e Superadmin não são bloqueados no computador
    expect(
      isEmployeeMobileDeviceAllowed({
        role: 'ADMINISTRADOR',
        userAgent: windowsUa,
        maxTouchPoints: 0,
      })
    ).toBe(true);

    // Verifica que o componente EmployeeMobileOnlyGate utiliza a imagem oficial e está ativo nas rotas/login/server
    const mobileGateCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/routing/EmployeeMobileOnlyGate.tsx'),
      'utf-8'
    );
    expect(mobileGateCode).toContain('/assets/aistudio/image_efca72b3.png');
    expect(mobileGateCode).toContain('logout');

    const loginPageCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/public/LoginPage.tsx'),
      'utf-8'
    );
    expect(loginPageCode).toContain('EmployeeMobileOnlyGate');

    const protectedRouteCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/routing/ProtectedRoute.tsx'),
      'utf-8'
    );
    expect(protectedRouteCode).toContain('EmployeeMobileOnlyGate');

    const serverCode = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
    expect(serverCode).toContain('MOBILE_DEVICE_REQUIRED');
    expect(serverCode).toContain('isDesktopPcHttpRequest');
  });
});
