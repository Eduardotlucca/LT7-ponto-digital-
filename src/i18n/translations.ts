export type SupportedLanguage = 'pt' | 'en';

export const DEFAULT_LANGUAGE: SupportedLanguage = 'pt';

export function normalizeLanguage(value: unknown): SupportedLanguage {
  return value === 'en' ? 'en' : 'pt';
}

export function getLocaleForLanguage(language: SupportedLanguage): string {
  return language === 'en' ? 'en-GB' : 'pt-PT';
}

const PT_DICTIONARY = {
  // Geral / App
  'app.name': 'LT7 Ponto Digital',
  'app.loading': 'A carregar...',
  'app.close': 'Fechar',
  'app.cancel': 'Cancelar',
  'app.save': 'Guardar',
  'app.saving': 'A guardar...',
  'app.create': 'Criar',
  'app.edit': 'Editar',
  'app.update': 'Atualizar',
  'app.delete': 'Excluir',
  'app.confirm': 'Confirmar',
  'app.back': 'Voltar',
  'app.search': 'Pesquisar',
  'app.refresh': 'Atualizar',
  'app.clear': 'Limpar',
  'app.all': 'Todos',
  'app.allFem': 'Todas',
  'app.none': 'Nenhum',
  'app.active': 'Ativo',
  'app.activeFem': 'Ativa',
  'app.inactive': 'Inativo',
  'app.inactiveFem': 'Inativa',
  'app.suspended': 'Suspenso',
  'app.suspendedFem': 'Suspensa',
  'app.yes': 'Sim',
  'app.no': 'Não',
  'app.optional': '(opcional)',
  'app.copied': 'Copiado',
  'app.copy': 'Copiar',
  'app.logout': 'Terminar sessão',
  'app.language.label': 'Idioma',
  'app.language.pt': 'PT',
  'app.language.en': 'EN',
  'app.language.portuguese': 'Português',
  'app.language.english': 'English',

  // Erros / Conectividade
  'error.boundary.title': 'Ocorreu um erro inesperado',
  'error.boundary.subtitle':
    'Não foi possível apresentar este ecrã corretamente. Recarregue a página para retomar.',
  'error.boundary.reload': 'Recarregar página',
  'offline.banner':
    'Sem ligação à internet. Aguarde a reposição da rede para sincronizar registos com segurança.',
  'online.restored': 'Ligação restabelecida.',

  // PWA Instalação
  'pwa.install.title': 'Instalar LT7 Ponto Digital',
  'pwa.install.button': 'Instalar aplicação',
  'pwa.install.iosHint': 'No Safari, toque em Partilhar e depois em “Adicionar ao ecrã principal”.',
  'pwa.installed': 'Aplicação instalada',

  // Autenticação & Segurança
  'auth.login.title': 'Entrar no LT7 Ponto Digital',
  'auth.login.subtitle': 'Acesso seguro para colaboradores, gestores e administradores.',
  'auth.login.identifierLabel': 'E-mail ou nome de utilizador',
  'auth.login.identifierPlaceholder': 'ex.: nome@empresa.pt ou joao.silva',
  'auth.login.passwordLabel': 'Palavra-passe',
  'auth.login.passwordPlaceholder': 'Introduza a sua palavra-passe',
  'auth.login.submit': 'Entrar',
  'auth.login.submitting': 'A autenticar...',
  'auth.login.forgotPassword': 'Esqueci a palavra-passe',
  'auth.login.googleSubmit': 'Continuar com Google',
  'auth.login.googleDivider': 'ou entre com Google',
  'auth.login.identifierRequired': 'Indique o seu e-mail ou nome de utilizador e a palavra-passe.',
  'auth.login.invalidCredentials': 'Credenciais inválidas ou conta sem acesso autorizado.',
  'auth.login.temporarilyBlocked':
    'Demasiadas tentativas falhadas seguidas. Por segurança, o acesso foi temporariamente bloqueado. Aguarde {minutes} minuto(s) e tente novamente.',
  'auth.login.accountDeactivated':
    'Esta conta foi desativada ou suspensa. Contacte a administração da sua empresa.',
  'auth.login.companySuspended':
    'O acesso da empresa encontra-se suspenso. Contacte a administração.',
  'auth.login.noProfile': 'Conta sem perfil ativo autorizado no LT7. Contacte o administrador.',
  'auth.login.sessionExpired': 'A sua sessão foi terminada ou a sua conta foi desativada.',
  'auth.login.sessionReplaced':
    'A sua sessão foi encerrada porque a conta foi acedida noutro dispositivo ou navegador.',
  'auth.login.attemptsRemaining':
    'Restam {remaining} tentativa(s) antes do bloqueio temporário por segurança.',
  'auth.forcePassword.title': 'Definir nova palavra-passe obrigatória',
  'auth.forcePassword.subtitle':
    'Por motivos de segurança, altere a palavra-passe temporária antes de continuar.',
  'auth.forcePassword.newLabel': 'Nova palavra-passe',
  'auth.forcePassword.confirmLabel': 'Confirmar nova palavra-passe',
  'auth.forcePassword.submit': 'Guardar nova palavra-passe',
  'auth.forcePassword.mismatch': 'As palavras-passe não coincidem.',
  'auth.forcePassword.minLength': 'A palavra-passe deve ter pelo menos 6 carateres.',

  // Recuperação de palavra-passe
  'auth.forgot.title': 'Recuperar palavra-passe',
  'auth.forgot.subtitle':
    'Introduza o seu e-mail para receber as instruções de reposição de palavra-passe.',
  'auth.forgot.emailLabel': 'E-mail',
  'auth.forgot.emailPlaceholder': 'nome@empresa.pt',
  'auth.forgot.submit': 'Enviar e-mail de reposição',
  'auth.forgot.sending': 'A enviar...',
  'auth.forgot.sent':
    'Se existir uma conta associada a este e-mail, receberá em breve uma ligação para redefinir a palavra-passe.',
  'auth.forgot.backToLogin': 'Voltar ao login',
  'auth.forgot.usernameHint':
    'Se entra com nome de utilizador (@utilizador), solicite ao administrador da sua empresa a emissão de uma nova palavra-passe.',

  // Navegação Web — Superadmin
  'nav.superadmin.section': 'Superadministração',
  'nav.superadmin.dashboard': 'Dashboard global',
  'nav.superadmin.companies': 'Empresas',
  'nav.superadmin.users': 'Utilizadores',
  'nav.superadmin.plans': 'Planos',
  'nav.superadmin.reports': 'Relatórios',
  'nav.superadmin.settings': 'Configurações',
  'nav.superadmin.modules': 'Módulos',
  'nav.superadmin.testPwa': 'Testar Bater Ponto (PWA)',
  'module.blocked.title': 'Módulo não autorizado',
  'module.blocked.subtitle':
    'Este módulo foi desativado para o seu nível hierárquico pela Superadministração.',
  'module.blocked.backHome': 'Ir para módulo autorizado',
  'module.blocked.noModules':
    'Não existem módulos ativos para o seu perfil neste momento. Contacte o Superadministrador.',
  'nav.superadmin.modeGlobal': 'Global',
  'nav.superadmin.modeCompany': 'Empresa',
  'nav.superadmin.activeCompany': 'Empresa ativa',
  'nav.superadmin.selectCompany': 'Selecione uma empresa',

  // Navegação Web — Empresa Admin
  'nav.admin.section': 'Administração da empresa',
  'nav.admin.dashboard': 'Dashboard',
  'nav.admin.employees': 'Funcionários',
  'nav.admin.compensation': 'Remunerações',
  'nav.admin.schedules': 'Jornadas e horários',
  'nav.admin.workplaces': 'Obras e locais',
  'nav.admin.entries': 'Registos de ponto',
  'nav.admin.occurrences': 'Ocorrências',
  'nav.admin.timesheets': 'Espelhos de ponto',
  'nav.admin.signatures': 'Assinaturas',
  'nav.admin.reports': 'Relatórios',
  'nav.admin.admins': 'Administradores',
  'nav.admin.settings': 'Configurações',
  'nav.admin.backToGlobal': 'Voltar ao Global',
  'nav.admin.backToManagement': 'Voltar à gestão',

  // Gate Mobile Admin
  'gate.webBadge': 'Gestão Web',
  'gate.heading': 'Gestão completa otimizada para computador',
  'gate.companyFallback': 'Painel de Gestão Empresarial',
  'gate.noticeMessage':
    'Para acessar todas as ferramentas de gerenciamento da sua empresa, utilize o LT7 pelo navegador de um computador.',
  'gate.permissionsNote':
    'As permissões e funcionalidades da sua conta de administrador mantêm-se integralmente ativas. A versão mobile é focada no registo diário dos funcionários.',
  'gate.openWeb': 'Aceder à versão Web',
  'gate.copyLink': 'Copiar ligação da versão Web',
  'gate.copiedLink': 'Ligação copiada para abrir no computador',

  // Layout Mobile Funcionário
  'employee.nav.clockIn': 'Bater ponto',
  'employee.nav.history': 'Os meus registos',
  'employee.nav.timesheet': 'Jornada e horas',
  'employee.nav.justifications': 'Justificações',
  'employee.nav.profile': 'O meu perfil',
  'employee.nav.menu': 'Menu',
  'employee.nav.openMenu': 'Abrir menu',
  'employee.nav.closeMenu': 'Fechar menu',
  'employee.roleLabel': 'Colaborador',
  'employee.defaultName': 'Colaborador',
  'employee.companySuspended':
    'Esta empresa encontra-se temporariamente suspensa. Contacte a administração.',
  'employee.scheduleUpdated': 'Horário atualizado em tempo real: {name}',
  'employee.superadminSimulation': 'Modo de simulação Superadmin (PWA)',

  // Registo de Ponto & GPS (não bloqueante)
  'punch.type.ENTRADA': 'Entrada',
  'punch.type.PAUSA_INICIO': 'Pausa',
  'punch.type.PAUSA_FIM': 'Retorno',
  'punch.type.TRANSFERENCIA_OBRA': 'Transferência',
  'punch.type.SAIDA': 'Saída',
  'punch.action.ENTRADA': 'ENTRADA',
  'punch.action.PAUSA_INICIO': 'PAUSA',
  'punch.action.PAUSA_FIM': 'RETORNO',
  'punch.action.SAIDA': 'SAÍDA',
  'punch.sub.ENTRADA': 'Iniciar jornada',
  'punch.sub.PAUSA_INICIO': 'Saída intervalo',
  'punch.sub.PAUSA_FIM': 'Voltar ao trabalho',
  'punch.sub.SAIDA': 'Encerrar jornada',
  'punch.state.unstarted': 'Sem marcações hoje. Registe a Entrada para iniciar a jornada.',
  'punch.state.working': 'Jornada em curso. Pode registar Pausa ou Saída.',
  'punch.state.paused': 'Em pausa. Registe o Retorno para continuar a jornada.',
  'punch.state.ended': 'Jornada concluída hoje. Pode iniciar um novo turno com Entrada.',
  'punch.workplace.label': 'Local / Obra',
  'punch.workplace.none': 'Sem obra atribuída',
  'punch.workplace.select': 'Selecionar local de trabalho',
  'punch.workplace.transfer': 'Transferir obra',
  'punch.workplace.transferConfirm': 'Confirmar transferência de obra',
  'punch.recording': 'A registar marcação...',
  'punch.success': '{type} registada às {time}',
  'punch.successWithPlace': '{type} registada às {time} · {place}',
  'punch.todaySummary': 'Marcações de hoje',
  'punch.todayEmpty': 'Ainda sem marcações registadas hoje.',
  'punch.workedToday': 'Tempo trabalhado hoje',
  'punch.nextExpected': 'Próximo registo',
  'punch.scheduleLabel': 'Horário atribuído',
  'punch.noSchedule': 'Sem horário atribuído',
  'punch.scheduleConfirmTitle': 'Fora do horário previsto',
  'punch.scheduleConfirmProceed': 'Confirmar marcação',
  'punch.scheduleNote': 'Nota sobre horário',
  'punch.security.biometricActive': 'Biometria ativa neste dispositivo',
  'punch.security.sessionActive': 'Sessão autenticada',
  'punch.error.generic': 'Não foi possível registar o ponto. Tente novamente.',

  // Estados GPS (informativos)
  'gps.status.VALIDADO_PERIMETRO': 'GPS validado no local',
  'gps.status.CAPTURADO': 'GPS capturado',
  'gps.status.DISPENSA_GPS': 'Sem captura GPS',
  'gps.status.PENDENTE_MODULO_GPS': 'GPS pendente',
  'gps.status.INDISPONIVEL': 'Sem localização',
  'gps.geofence.DENTRO_PERIMETRO': 'Dentro do perímetro',
  'gps.geofence.FORA_PERIMETRO': 'Fora do perímetro',
  'gps.geofence.SEM_PERIMETRO_ATIVO': 'Sem perímetro definido',
  'gps.permission.granted': 'Autorizada',
  'gps.permission.denied': 'Bloqueada no dispositivo',
  'gps.permission.prompt': 'Será pedida ao bater ponto',
  'gps.permission.unsupported': 'Não suportada neste navegador',
  'gps.error.denied': 'Permissão de localização recusada no dispositivo.',
  'gps.error.unavailable': 'Sinal GPS indisponível neste momento.',
  'gps.error.timeout': 'Tempo esgotado ao obter localização GPS.',
  'gps.error.unsupported': 'Geolocalização não suportada neste navegador.',
  'gps.error.insecure': 'A captura GPS requer ligação segura (HTTPS).',

  // Páginas do Funcionário
  'history.title': 'Os meus registos',
  'history.subtitle': 'Histórico imutável das suas marcações de ponto.',
  'history.empty': 'Ainda não existem registos de ponto associados à sua conta.',
  'history.filterMonth': 'Mês',
  'history.totalEntries': 'Total de registos',
  'espelho.title': 'Jornada e horas',
  'espelho.subtitle': 'Resumo mensal das suas horas trabalhadas, pausas e horário atribuído.',
  'espelho.period': 'Período',
  'espelho.worked': 'Total trabalhado',
  'espelho.normal': 'Horas normais',
  'espelho.overtime': 'Horas extras',
  'espelho.paused': 'Pausas',
  'espelho.daysWorked': 'Dias trabalhados',
  'espelho.scheduleTitle': 'O meu horário',
  'espelho.noEntries': 'Sem registos apurados para este período.',
  'justifications.title': 'Justificações e ocorrências',
  'justifications.subtitle': 'Submeta justificações de ausência, atraso ou férias para validação.',
  'justifications.new': 'Nova justificação',
  'justifications.type': 'Tipo',
  'justifications.date': 'Data ou período',
  'justifications.notes': 'Observações',
  'justifications.submit': 'Enviar justificação',
  'justifications.empty': 'Sem justificações submetidas.',
  'profile.title': 'O meu perfil',
  'profile.subtitle': 'Dados pessoais, acesso e segurança da sua conta.',
  'profile.personalInfo': 'Dados do colaborador',
  'profile.fullName': 'Nome completo',
  'profile.username': 'Nome de utilizador',
  'profile.email': 'E-mail',
  'profile.phone': 'Telemóvel',
  'profile.jobTitle': 'Função',
  'profile.department': 'Departamento',
  'profile.company': 'Empresa',
  'profile.locationCard': 'Localização (GPS)',
  'profile.locationHelp':
    'A localização é capturada apenas no momento da batida, sem monitorização contínua.',
  'profile.biometricsCard': 'Verificação biométrica (WebAuthn)',
  'profile.biometricsActivate': 'Ativar biometria neste dispositivo',
  'profile.passwordCard': 'Alterar palavra-passe',
  'profile.languageCard': 'Idioma da interface',

  // Superadmin — Relatórios e Auditoria
  'superadmin.reports.title': 'Relatórios e auditoria da plataforma',
  'superadmin.reports.subtitle':
    'Consulta centralizada de eventos de auditoria e segurança de todas as empresas. Área exclusiva do Superadministrador.',
  'superadmin.reports.companyFilter': 'Filtrar por empresa',
  'superadmin.reports.allCompanies': 'Todas as empresas',
  'superadmin.reports.auditTitle': 'Registos de auditoria',
  'superadmin.dashboard.title': 'Dashboard global',
  'superadmin.dashboard.subtitle':
    'Indicadores globais da plataforma LT7 Ponto Digital e acesso rápido às empresas.',
  'superadmin.audit.empty': 'Sem eventos de auditoria registados.',
  'superadmin.audit.title': 'Auditoria da plataforma',
  'superadmin.audit.subtitle': 'Últimas {count} ações registadas.',

  // Dashboard Empresa
  'admin.dashboard.title': 'Dashboard da empresa',
  'admin.dashboard.subtitle': 'Resumo operacional de assiduidade, equipas e registos recentes.',
  'admin.dashboard.employeesCard': 'Funcionários ativos',
  'admin.dashboard.workplacesCard': 'Obras e locais',
  'admin.dashboard.entriesCard': 'Registos de ponto',
  'admin.dashboard.occurrencesCard': 'Ocorrências pendentes',
  'admin.dashboard.recentEntries': 'Últimos registos de ponto',
  'admin.dashboard.viewHistory': 'Ver histórico completo',
  'admin.dashboard.noEntries': 'Ainda não existem marcações registadas nesta empresa.',
  'admin.dashboard.noEntriesHint':
    'As marcações efetuadas pelos colaboradores na PWA aparecerão aqui em tempo real.',
} as const;

export type TranslationKey = keyof typeof PT_DICTIONARY;

const EN_DICTIONARY: Record<TranslationKey, string> = {
  // General / App
  'app.name': 'LT7 Digital Timeclock',
  'app.loading': 'Loading...',
  'app.close': 'Close',
  'app.cancel': 'Cancel',
  'app.save': 'Save',
  'app.saving': 'Saving...',
  'app.create': 'Create',
  'app.edit': 'Edit',
  'app.update': 'Update',
  'app.delete': 'Delete',
  'app.confirm': 'Confirm',
  'app.back': 'Back',
  'app.search': 'Search',
  'app.refresh': 'Refresh',
  'app.clear': 'Clear',
  'app.all': 'All',
  'app.allFem': 'All',
  'app.none': 'None',
  'app.active': 'Active',
  'app.activeFem': 'Active',
  'app.inactive': 'Inactive',
  'app.inactiveFem': 'Inactive',
  'app.suspended': 'Suspended',
  'app.suspendedFem': 'Suspended',
  'app.yes': 'Yes',
  'app.no': 'No',
  'app.optional': '(optional)',
  'app.copied': 'Copied',
  'app.copy': 'Copy',
  'app.logout': 'Sign out',
  'app.language.label': 'Language',
  'app.language.pt': 'PT',
  'app.language.en': 'EN',
  'app.language.portuguese': 'Português',
  'app.language.english': 'English',

  // Errors / Connectivity
  'error.boundary.title': 'An unexpected error occurred',
  'error.boundary.subtitle':
    'This screen could not be displayed properly. Reload the page to continue.',
  'error.boundary.reload': 'Reload page',
  'offline.banner':
    'No internet connection. Please wait for your connection to return to sync records safely.',
  'online.restored': 'Connection restored.',

  // PWA Install
  'pwa.install.title': 'Install LT7 Digital Timeclock',
  'pwa.install.button': 'Install app',
  'pwa.install.iosHint': 'In Safari, tap Share and then “Add to Home Screen”.',
  'pwa.installed': 'App installed',

  // Authentication & Security
  'auth.login.title': 'Sign in to LT7 Digital Timeclock',
  'auth.login.subtitle': 'Secure access for employees, managers, and administrators.',
  'auth.login.identifierLabel': 'Email or username',
  'auth.login.identifierPlaceholder': 'e.g. name@company.com or john.smith',
  'auth.login.passwordLabel': 'Password',
  'auth.login.passwordPlaceholder': 'Enter your password',
  'auth.login.submit': 'Sign in',
  'auth.login.submitting': 'Signing in...',
  'auth.login.forgotPassword': 'Forgot password',
  'auth.login.googleSubmit': 'Continue with Google',
  'auth.login.googleDivider': 'or sign in with Google',
  'auth.login.identifierRequired': 'Please enter your email or username and password.',
  'auth.login.invalidCredentials': 'Invalid credentials or account without authorized access.',
  'auth.login.temporarilyBlocked':
    'Too many consecutive failed attempts. For security, access has been temporarily blocked. Please wait {minutes} minute(s) and try again.',
  'auth.login.accountDeactivated':
    'This account has been deactivated or suspended. Contact your company administrator.',
  'auth.login.companySuspended': 'Company access is currently suspended. Contact administration.',
  'auth.login.noProfile':
    'Account has no active authorized profile in LT7. Contact your administrator.',
  'auth.login.sessionExpired': 'Your session was ended or your account has been deactivated.',
  'auth.login.sessionReplaced':
    'Your session was closed because the account was accessed on another device or browser.',
  'auth.login.attemptsRemaining':
    '{remaining} attempt(s) remaining before temporary security lockout.',
  'auth.forcePassword.title': 'Set mandatory new password',
  'auth.forcePassword.subtitle':
    'For security reasons, change your temporary password before continuing.',
  'auth.forcePassword.newLabel': 'New password',
  'auth.forcePassword.confirmLabel': 'Confirm new password',
  'auth.forcePassword.submit': 'Save new password',
  'auth.forcePassword.mismatch': 'Passwords do not match.',
  'auth.forcePassword.minLength': 'Password must be at least 6 characters long.',

  // Forgot Password
  'auth.forgot.title': 'Reset password',
  'auth.forgot.subtitle': 'Enter your email address to receive password reset instructions.',
  'auth.forgot.emailLabel': 'Email',
  'auth.forgot.emailPlaceholder': 'name@company.com',
  'auth.forgot.submit': 'Send reset email',
  'auth.forgot.sending': 'Sending...',
  'auth.forgot.sent':
    'If an account is associated with this email, you will shortly receive a link to reset your password.',
  'auth.forgot.backToLogin': 'Back to login',
  'auth.forgot.usernameHint':
    'If you sign in with a username (@username), ask your company administrator to issue a new password.',

  // Web Navigation — Superadmin
  'nav.superadmin.section': 'Superadministration',
  'nav.superadmin.dashboard': 'Global dashboard',
  'nav.superadmin.companies': 'Companies',
  'nav.superadmin.users': 'Users',
  'nav.superadmin.plans': 'Plans',
  'nav.superadmin.reports': 'Reports',
  'nav.superadmin.settings': 'Settings',
  'nav.superadmin.modules': 'Modules',
  'nav.superadmin.testPwa': 'Test Clock-In (PWA)',
  'module.blocked.title': 'Module not authorized',
  'module.blocked.subtitle':
    'This module has been disabled for your hierarchy level by Superadministration.',
  'module.blocked.backHome': 'Go to authorized module',
  'module.blocked.noModules':
    'There are currently no active modules available for your role. Contact the Superadministrator.',
  'nav.superadmin.modeGlobal': 'Global',
  'nav.superadmin.modeCompany': 'Company',
  'nav.superadmin.activeCompany': 'Active company',
  'nav.superadmin.selectCompany': 'Select a company',

  // Web Navigation — Company Admin
  'nav.admin.section': 'Company administration',
  'nav.admin.dashboard': 'Dashboard',
  'nav.admin.employees': 'Employees',
  'nav.admin.compensation': 'Compensation',
  'nav.admin.schedules': 'Shifts & schedules',
  'nav.admin.workplaces': 'Sites & workplaces',
  'nav.admin.entries': 'Time entries',
  'nav.admin.occurrences': 'Occurrences',
  'nav.admin.timesheets': 'Timesheets',
  'nav.admin.signatures': 'Signatures',
  'nav.admin.reports': 'Reports',
  'nav.admin.admins': 'Administrators',
  'nav.admin.settings': 'Settings',
  'nav.admin.backToGlobal': 'Back to Global',
  'nav.admin.backToManagement': 'Back to management',

  // Mobile Admin Gate
  'gate.webBadge': 'Web Management',
  'gate.heading': 'Full management optimized for desktop',
  'gate.companyFallback': 'Company Management Panel',
  'gate.noticeMessage':
    'To access all management tools for your company, use LT7 from a computer web browser.',
  'gate.permissionsNote':
    'All permissions and features of your administrator account remain fully active. The mobile experience focuses on daily employee time tracking.',
  'gate.openWeb': 'Open Web version',
  'gate.copyLink': 'Copy Web version link',
  'gate.copiedLink': 'Link copied to open on your computer',

  // Mobile Employee Layout
  'employee.nav.clockIn': 'Clock in / out',
  'employee.nav.history': 'My entries',
  'employee.nav.timesheet': 'Schedule & hours',
  'employee.nav.justifications': 'Justifications',
  'employee.nav.profile': 'My profile',
  'employee.nav.menu': 'Menu',
  'employee.nav.openMenu': 'Open menu',
  'employee.nav.closeMenu': 'Close menu',
  'employee.roleLabel': 'Employee',
  'employee.defaultName': 'Employee',
  'employee.companySuspended': 'This company is temporarily suspended. Contact your administrator.',
  'employee.scheduleUpdated': 'Schedule updated in real time: {name}',
  'employee.superadminSimulation': 'Superadmin simulation mode (PWA)',

  // Clock-in & GPS (non-blocking)
  'punch.type.ENTRADA': 'Clock in',
  'punch.type.PAUSA_INICIO': 'Break start',
  'punch.type.PAUSA_FIM': 'Break return',
  'punch.type.TRANSFERENCIA_OBRA': 'Site transfer',
  'punch.type.SAIDA': 'Clock out',
  'punch.action.ENTRADA': 'CLOCK IN',
  'punch.action.PAUSA_INICIO': 'BREAK',
  'punch.action.PAUSA_FIM': 'RETURN',
  'punch.action.SAIDA': 'CLOCK OUT',
  'punch.sub.ENTRADA': 'Start shift',
  'punch.sub.PAUSA_INICIO': 'Start break',
  'punch.sub.PAUSA_FIM': 'Resume work',
  'punch.sub.SAIDA': 'End shift',
  'punch.state.unstarted': 'No entries today. Tap Clock In to start your shift.',
  'punch.state.working': 'Shift in progress. You can record a Break or Clock Out.',
  'punch.state.paused': 'On break. Tap Return to resume your shift.',
  'punch.state.ended': 'Shift completed today. You can start a new shift with Clock In.',
  'punch.workplace.label': 'Site / Workplace',
  'punch.workplace.none': 'No fixed workplace',
  'punch.workplace.select': 'Select workplace',
  'punch.workplace.transfer': 'Transfer site',
  'punch.workplace.transferConfirm': 'Confirm site transfer',
  'punch.recording': 'Recording entry...',
  'punch.success': '{type} recorded at {time}',
  'punch.successWithPlace': '{type} recorded at {time} · {place}',
  'punch.todaySummary': 'Today’s entries',
  'punch.todayEmpty': 'No entries recorded today yet.',
  'punch.workedToday': 'Worked today',
  'punch.nextExpected': 'Next entry',
  'punch.scheduleLabel': 'Assigned schedule',
  'punch.noSchedule': 'No schedule assigned',
  'punch.scheduleConfirmTitle': 'Outside scheduled hours',
  'punch.scheduleConfirmProceed': 'Confirm entry',
  'punch.scheduleNote': 'Schedule notice',
  'punch.security.biometricActive': 'Biometrics active on this device',
  'punch.security.sessionActive': 'Authenticated session',
  'punch.error.generic': 'Could not record time entry. Please try again.',

  // GPS states (informational)
  'gps.status.VALIDADO_PERIMETRO': 'GPS validated on site',
  'gps.status.CAPTURADO': 'GPS captured',
  'gps.status.DISPENSA_GPS': 'No GPS capture',
  'gps.status.PENDENTE_MODULO_GPS': 'GPS pending',
  'gps.status.INDISPONIVEL': 'No location',
  'gps.geofence.DENTRO_PERIMETRO': 'Within perimeter',
  'gps.geofence.FORA_PERIMETRO': 'Outside perimeter',
  'gps.geofence.SEM_PERIMETRO_ATIVO': 'No active perimeter',
  'gps.permission.granted': 'Granted',
  'gps.permission.denied': 'Blocked on device',
  'gps.permission.prompt': 'Requested when clocking in',
  'gps.permission.unsupported': 'Not supported in this browser',
  'gps.error.denied': 'Location permission denied on the device.',
  'gps.error.unavailable': 'GPS signal currently unavailable.',
  'gps.error.timeout': 'Timed out while obtaining GPS location.',
  'gps.error.unsupported': 'Geolocation is not supported in this browser.',
  'gps.error.insecure': 'GPS capture requires a secure connection (HTTPS).',

  // Employee Pages
  'history.title': 'My entries',
  'history.subtitle': 'Immutable history of your time clock entries.',
  'history.empty': 'There are no time entries associated with your account yet.',
  'history.filterMonth': 'Month',
  'history.totalEntries': 'Total entries',
  'espelho.title': 'Schedule & hours',
  'espelho.subtitle': 'Monthly summary of your worked hours, breaks, and assigned schedule.',
  'espelho.period': 'Period',
  'espelho.worked': 'Total worked',
  'espelho.normal': 'Regular hours',
  'espelho.overtime': 'Overtime hours',
  'espelho.paused': 'Breaks',
  'espelho.daysWorked': 'Days worked',
  'espelho.scheduleTitle': 'My schedule',
  'espelho.noEntries': 'No entries calculated for this period.',
  'justifications.title': 'Justifications & occurrences',
  'justifications.subtitle': 'Submit absence, delay, or leave justifications for approval.',
  'justifications.new': 'New justification',
  'justifications.type': 'Type',
  'justifications.date': 'Date or period',
  'justifications.notes': 'Notes',
  'justifications.submit': 'Submit justification',
  'justifications.empty': 'No justifications submitted yet.',
  'profile.title': 'My profile',
  'profile.subtitle': 'Personal details, access, and security for your account.',
  'profile.personalInfo': 'Employee details',
  'profile.fullName': 'Full name',
  'profile.username': 'Username',
  'profile.email': 'Email',
  'profile.phone': 'Mobile phone',
  'profile.jobTitle': 'Job title',
  'profile.department': 'Department',
  'profile.company': 'Company',
  'profile.locationCard': 'Location (GPS)',
  'profile.locationHelp':
    'Location is captured only at the moment of a punch, without continuous monitoring.',
  'profile.biometricsCard': 'Biometric verification (WebAuthn)',
  'profile.biometricsActivate': 'Enable biometrics on this device',
  'profile.passwordCard': 'Change password',
  'profile.languageCard': 'Interface language',

  // Superadmin — Reports & Audit
  'superadmin.reports.title': 'Platform reports & audit',
  'superadmin.reports.subtitle':
    'Centralized audit and security events across all companies. Superadmin exclusive area.',
  'superadmin.reports.companyFilter': 'Filter by company',
  'superadmin.reports.allCompanies': 'All companies',
  'superadmin.reports.auditTitle': 'Audit logs',
  'superadmin.dashboard.title': 'Global dashboard',
  'superadmin.dashboard.subtitle':
    'Global platform metrics for LT7 Digital Timeclock and quick access to companies.',
  'superadmin.audit.empty': 'No audit events recorded.',
  'superadmin.audit.title': 'Platform audit',
  'superadmin.audit.subtitle': 'Latest {count} recorded actions.',

  // Company Dashboard
  'admin.dashboard.title': 'Company dashboard',
  'admin.dashboard.subtitle': 'Operational overview of attendance, teams, and recent entries.',
  'admin.dashboard.employeesCard': 'Active employees',
  'admin.dashboard.workplacesCard': 'Sites & workplaces',
  'admin.dashboard.entriesCard': 'Time entries',
  'admin.dashboard.occurrencesCard': 'Pending occurrences',
  'admin.dashboard.recentEntries': 'Latest time entries',
  'admin.dashboard.viewHistory': 'View full history',
  'admin.dashboard.noEntries': 'No time entries have been recorded in this company yet.',
  'admin.dashboard.noEntriesHint':
    'Entries recorded by employees in the PWA will appear here in real time.',
};

export function translate(
  language: SupportedLanguage,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = language === 'en' ? EN_DICTIONARY : PT_DICTIONARY;
  let template = dict[key] ?? PT_DICTIONARY[key] ?? key;
  if (vars) {
    for (const [varKey, val] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{${varKey}\\}`, 'g'), String(val));
    }
  }
  return template;
}

export function tx(
  language: SupportedLanguage,
  ptText: string,
  enText: string,
  vars?: Record<string, string | number>
): string {
  let template = language === 'en' ? enText : ptText;
  if (vars) {
    for (const [varKey, val] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{${varKey}\\}`, 'g'), String(val));
    }
  }
  return template;
}
