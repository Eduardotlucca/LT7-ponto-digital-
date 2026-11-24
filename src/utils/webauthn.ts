import { apiRequest } from '../services/api';

export interface BiometricChallengeResponse {
  challenge: string;
  challengeToken: string;
  rpId: string;
  rpName: string;
  userIdB64: string;
  userEmail: string;
  userName: string;
}

export interface VerifiedRegistrationResponse {
  verified: boolean;
  credDocId: string;
  credentialId: string;
  publicKeySpki: string;
  algorithm: -7 | -257;
}

export interface BiometricAssertionProof {
  credDocId: string;
  challengeToken: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

export interface BiometricSupportInfo {
  supported: boolean;
  platformAvailable: boolean;
  isEmbeddedIframe: boolean;
  suggestedDeviceLabel: string;
}

function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLength));
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function detectSuggestedDeviceLabel(): string {
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone · Face ID / Touch ID';
  if (/iPad/i.test(ua)) return 'iPad · Face ID / Touch ID';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac · Touch ID';
  if (/Android/i.test(ua)) return 'Android · Biometria';
  if (/Windows/i.test(ua)) return 'Windows Hello';
  return 'Dispositivo biométrico';
}

export async function checkBiometricSupport(): Promise<BiometricSupportInfo> {
  const isEmbeddedIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const supported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get);

  let platformAvailable = false;
  if (
    supported &&
    typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
  ) {
    try {
      platformAvailable =
        await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      platformAvailable = false;
    }
  }

  return {
    supported,
    platformAvailable,
    isEmbeddedIframe,
    suggestedDeviceLabel: detectSuggestedDeviceLabel(),
  };
}

export function mapWebAuthnError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError') {
      return 'Verificação biométrica cancelada, expirada ou bloqueada pelo navegador. Confirme o Face ID / Touch ID ou abra a aplicação numa aba dedicada.';
    }
    if (err.name === 'SecurityError') {
      return 'Esta janela incorporada não permite acesso direto à biometria do dispositivo. Abra a aplicação numa nova aba ou instale a PWA no telemóvel.';
    }
    if (err.name === 'InvalidStateError') {
      return 'Este dispositivo já se encontra registado para a sua conta.';
    }
    if (err.name === 'NotSupportedError') {
      return 'O navegador ou dispositivo atual não suporta chaves biométricas WebAuthn (ES256/RS256).';
    }
  }
  return err instanceof Error ? err.message : 'Não foi possível concluir a verificação biométrica.';
}

export async function enrollDeviceBiometrics(): Promise<VerifiedRegistrationResponse> {
  const challengeData = await apiRequest<BiometricChallengeResponse>('/api/biometrics/challenge', {
    method: 'POST',
    body: JSON.stringify({ purpose: 'register' }),
  });

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: base64UrlToUint8Array(challengeData.challenge),
      rp: {
        id: challengeData.rpId,
        name: challengeData.rpName,
      },
      user: {
        id: base64UrlToUint8Array(challengeData.userIdB64),
        name: challengeData.userEmail || challengeData.userName,
        displayName: challengeData.userName,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Não foi possível criar a credencial biométrica neste dispositivo.');
  }

  const response = credential.response as AuthenticatorAttestationResponse & {
    getPublicKey?: () => ArrayBuffer | null;
    getPublicKeyAlgorithm?: () => number;
    getAuthenticatorData?: () => ArrayBuffer;
  };

  const publicKeyBuffer =
    typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
  const algorithm =
    typeof response.getPublicKeyAlgorithm === 'function' ? response.getPublicKeyAlgorithm() : -7;

  if (!publicKeyBuffer || (algorithm !== -7 && algorithm !== -257)) {
    throw new Error(
      'O navegador não disponibilizou a chave pública WebAuthn num formato compatível (ES256/RS256).'
    );
  }

  const authenticatorDataBuffer =
    typeof response.getAuthenticatorData === 'function'
      ? response.getAuthenticatorData()
      : undefined;

  return apiRequest<VerifiedRegistrationResponse>('/api/biometrics/verify-registration', {
    method: 'POST',
    body: JSON.stringify({
      challengeToken: challengeData.challengeToken,
      credentialId: credential.id,
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      publicKeySpki: bufferToBase64Url(publicKeyBuffer),
      algorithm,
      ...(authenticatorDataBuffer
        ? { authenticatorData: bufferToBase64Url(authenticatorDataBuffer) }
        : {}),
    }),
  });
}

export async function authenticateDeviceBiometrics(
  enrolledCredentials: { id: string; credentialId: string }[]
): Promise<BiometricAssertionProof> {
  if (enrolledCredentials.length === 0) {
    throw new Error('Nenhuma credencial biométrica configurada para esta conta.');
  }

  const challengeData = await apiRequest<BiometricChallengeResponse>('/api/biometrics/challenge', {
    method: 'POST',
    body: JSON.stringify({ purpose: 'clock_in' }),
  });

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(challengeData.challenge),
      rpId: challengeData.rpId,
      allowCredentials: enrolledCredentials.map((cred) => ({
        type: 'public-key' as const,
        id: base64UrlToUint8Array(cred.credentialId),
        transports: ['internal'] as AuthenticatorTransport[],
      })),
      userVerification: 'required',
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('A verificação biométrica não devolveu uma assinatura válida.');
  }

  const matched = enrolledCredentials.find((cred) => cred.credentialId === assertion.id);
  if (!matched) {
    throw new Error('A credencial utilizada não corresponde a nenhum dispositivo registado.');
  }

  const response = assertion.response as AuthenticatorAssertionResponse;

  return {
    credDocId: matched.id,
    challengeToken: challengeData.challengeToken,
    clientDataJSON: bufferToBase64Url(response.clientDataJSON),
    authenticatorData: bufferToBase64Url(response.authenticatorData),
    signature: bufferToBase64Url(response.signature),
  };
}
