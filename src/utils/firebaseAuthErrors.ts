export type FirebaseAuthErrorContext = 'LOGIN' | 'PROVISION' | 'PASSWORD_UPDATE' | 'PASSWORD_RESET';

const DEFAULT_CONTEXT_MESSAGES: Record<FirebaseAuthErrorContext, string> = {
  LOGIN: 'Credenciais inválidas ou conta sem acesso autorizado.',
  PROVISION: 'Não foi possível criar ou configurar as credenciais de acesso.',
  PASSWORD_UPDATE: 'Não foi possível atualizar a palavra-passe.',
  PASSWORD_RESET: 'Não foi possível enviar o e-mail de recuperação. Verifique o endereço indicado.',
};

export function extractFirebaseAuthErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  if (err instanceof Error) {
    const match = /\((auth\/[a-z0-9-]+)\)/i.exec(err.message);
    if (match?.[1]) return match[1].toLowerCase();
  }
  return '';
}

export function mapFirebaseAuthError(
  err: unknown,
  context: FirebaseAuthErrorContext = 'LOGIN'
): string {
  const code = extractFirebaseAuthErrorCode(err);

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'O método E-mail/Palavra-passe está desativado em Firebase Authentication. Ative o provedor "E-mail/Palavra-passe" na Consola Firebase (Authentication → Sign-in method) para iniciar sessão ou criar acessos individuais.';
    case 'auth/email-already-in-use':
      return 'Já existe uma conta registada com este nome de utilizador nesta empresa. Escolha outro identificador.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      if (context === 'PASSWORD_UPDATE') {
        return 'A palavra-passe atual indicada está incorreta.';
      }
      if (context === 'PASSWORD_RESET') {
        return 'Não foi possível enviar o e-mail de recuperação. Verifique o endereço indicado.';
      }
      if (context === 'PROVISION') {
        return 'Formato de identificador ou credencial inválido para o Firebase Authentication.';
      }
      return 'Credenciais inválidas ou conta sem acesso autorizado.';
    case 'auth/weak-password':
      return 'A palavra-passe indicada é demasiado fraca. Utilize pelo menos 6 carateres.';
    case 'auth/user-disabled':
      return 'Esta conta encontra-se desativada no sistema de autenticação. Contacte o administrador.';
    case 'auth/too-many-requests':
      return 'Demasiadas tentativas seguidas. Aguarde alguns minutos antes de tentar novamente.';
    case 'auth/requires-recent-login':
      return 'Por segurança, confirme a sua palavra-passe atual ou volte a iniciar sessão antes de alterar a palavra-passe.';
    case 'auth/network-request-failed':
      return 'Falha de ligação à rede ao contactar o servidor de autenticação. Verifique a sua ligação à internet e tente novamente.';
    case 'auth/popup-closed-by-user':
      return 'A janela de autenticação Google foi fechada antes de concluir.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela de autenticação Google. Permita pop-ups para este site e tente novamente.';
    case 'auth/unauthorized-domain':
      return 'Este domínio ainda não está autorizado em Firebase Authentication → Settings → Authorized domains. Adicione este endereço na Consola Firebase.';
    default:
      break;
  }

  if (err instanceof Error && err.message) {
    const raw = err.message.trim();
    if (raw.length > 0 && !raw.startsWith('Firebase:') && !raw.includes('(auth/')) {
      return raw;
    }
  }

  return DEFAULT_CONTEXT_MESSAGES[context];
}
