import { ApiError } from '../services/api';
import { SupportedLanguage, translate, tx } from '../i18n/translations';

export type FirebaseAuthErrorContext = 'LOGIN' | 'PROVISION' | 'PASSWORD_UPDATE' | 'PASSWORD_RESET';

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

function getDefaultContextMessage(
  context: FirebaseAuthErrorContext,
  language: SupportedLanguage
): string {
  switch (context) {
    case 'LOGIN':
      return translate(language, 'auth.login.invalidCredentials');
    case 'PROVISION':
      return tx(
        language,
        'Não foi possível criar ou configurar as credenciais de acesso.',
        'Could not create or configure access credentials.'
      );
    case 'PASSWORD_UPDATE':
      return tx(
        language,
        'Não foi possível atualizar a palavra-passe.',
        'Could not update password.'
      );
    case 'PASSWORD_RESET':
      return tx(
        language,
        'Não foi possível enviar o e-mail de recuperação. Verifique o endereço indicado.',
        'Could not send the recovery email. Check the address entered.'
      );
  }
}

export function mapFirebaseAuthError(
  err: unknown,
  context: FirebaseAuthErrorContext = 'LOGIN',
  language: SupportedLanguage = 'pt'
): string {
  const code = extractFirebaseAuthErrorCode(err);

  if (
    code === 'LOGIN_TEMPORARILY_BLOCKED' ||
    (err instanceof ApiError && (err.status === 429 || err.code === 'LOGIN_TEMPORARILY_BLOCKED'))
  ) {
    const retryAfterSeconds =
      typeof (err as { retryAfterSeconds?: unknown })?.retryAfterSeconds === 'number'
        ? (err as { retryAfterSeconds: number }).retryAfterSeconds
        : 900;
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return translate(language, 'auth.login.temporarilyBlocked', { minutes });
  }

  switch (code) {
    case 'auth/internal-error':
      return tx(
        language,
        'Credenciais inválidas ou conta sem acesso autorizado.',
        'Invalid credentials or account without authorized access.'
      );
    case 'auth/operation-not-allowed':
      return tx(
        language,
        'O método E-mail/Palavra-passe está desativado em Firebase Authentication. Ative o provedor "E-mail/Palavra-passe" na Consola Firebase (Authentication → Sign-in method) para iniciar sessão ou criar acessos individuais.',
        'The Email/Password method is disabled in Firebase Authentication. Enable the "Email/Password" provider in the Firebase Console to sign in or create individual accounts.'
      );
    case 'auth/email-already-in-use':
      return tx(
        language,
        'Já existe uma conta registada com este nome de utilizador nesta empresa. Escolha outro identificador.',
        'An account is already registered with this username in this company. Choose another identifier.'
      );
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      if (context === 'PASSWORD_UPDATE') {
        return tx(
          language,
          'A palavra-passe atual indicada está incorreta.',
          'The current password entered is incorrect.'
        );
      }
      if (context === 'PASSWORD_RESET') {
        return tx(
          language,
          'Não foi possível enviar o e-mail de recuperação. Verifique o endereço indicado.',
          'Could not send the recovery email. Check the address entered.'
        );
      }
      if (context === 'PROVISION') {
        return tx(
          language,
          'Formato de identificador ou credencial inválido para o Firebase Authentication.',
          'Invalid identifier or credential format for Firebase Authentication.'
        );
      }
      // Resposta unificada no login para evitar enumeração de utilizadores
      return translate(language, 'auth.login.invalidCredentials');
    case 'auth/user-disabled':
      if (context === 'LOGIN') {
        // Não revelar antes da validação se a conta existe/está suspensa
        return translate(language, 'auth.login.invalidCredentials');
      }
      return translate(language, 'auth.login.accountDeactivated');
    case 'auth/weak-password':
      return tx(
        language,
        'A palavra-passe indicada é demasiado fraca. Utilize pelo menos 6 carateres.',
        'The password is too weak. Use at least 6 characters.'
      );
    case 'auth/too-many-requests':
      return translate(language, 'auth.login.temporarilyBlocked', { minutes: 15 });
    case 'auth/requires-recent-login':
      return tx(
        language,
        'Por segurança, confirme a sua palavra-passe atual ou volte a iniciar sessão antes de alterar a palavra-passe.',
        'For security, confirm your current password or sign in again before changing your password.'
      );
    case 'auth/network-request-failed':
      return tx(
        language,
        'Falha de ligação à rede ao contactar o servidor de autenticação. Verifique a sua ligação à internet e tente novamente.',
        'Network connection failed while contacting the authentication server. Check your internet connection and try again.'
      );
    case 'auth/popup-closed-by-user':
      return tx(
        language,
        'A janela de autenticação Google foi fechada antes de concluir.',
        'The Google sign-in window was closed before completing.'
      );
    case 'auth/popup-blocked':
      return tx(
        language,
        'O navegador bloqueou a janela de autenticação Google. Permita pop-ups para este site e tente novamente.',
        'The browser blocked the Google sign-in popup. Allow pop-ups for this site and try again.'
      );
    case 'auth/unauthorized-domain':
      return tx(
        language,
        'Este domínio ainda não está autorizado em Firebase Authentication → Settings → Authorized domains. Adicione este endereço na Consola Firebase.',
        'This domain is not yet authorized in Firebase Authentication → Settings → Authorized domains.'
      );
    default:
      break;
  }

  if (err instanceof Error && err.message) {
    const raw = err.message.trim();
    if (raw.length > 0 && !raw.startsWith('Firebase:') && !raw.includes('(auth/')) {
      return raw;
    }
  }

  return getDefaultContextMessage(context, language);
}
