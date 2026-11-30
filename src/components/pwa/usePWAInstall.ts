import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface GlobalPwaState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
}

const listeners = new Set<(state: GlobalPwaState) => void>();

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detectIOSOrIPadOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return (
    /iphone|ipad|ipod/.test(ua) ||
    (ua.includes('macintosh') &&
      typeof window.navigator.maxTouchPoints === 'number' &&
      window.navigator.maxTouchPoints > 1)
  );
}

function detectDesktopSafari(): boolean {
  if (typeof window === 'undefined') return false;
  if (detectIOSOrIPadOS()) return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return (
    ua.includes('safari') &&
    !ua.includes('chrome') &&
    !ua.includes('chromium') &&
    !ua.includes('edg')
  );
}

function detectEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const globalState: GlobalPwaState = {
  deferredPrompt: null,
  isInstalled: detectStandaloneMode(),
};

function notifyAllListeners(): void {
  const snapshot: GlobalPwaState = { ...globalState };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

let globalListenersRegistered = false;

export function registerGlobalPwaListeners(): void {
  if (typeof window === 'undefined' || globalListenersRegistered) return;
  globalListenersRegistered = true;

  globalState.isInstalled = detectStandaloneMode();

  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    globalState.deferredPrompt = event as BeforeInstallPromptEvent;
    notifyAllListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalState.isInstalled = true;
    globalState.deferredPrompt = null;
    notifyAllListeners();
  });

  const displayMedia = window.matchMedia('(display-mode: standalone)');
  const onDisplayModeChange = (event: MediaQueryListEvent) => {
    if (event.matches) {
      globalState.isInstalled = true;
      globalState.deferredPrompt = null;
      notifyAllListeners();
    }
  };
  if (typeof displayMedia.addEventListener === 'function') {
    displayMedia.addEventListener('change', onDisplayModeChange);
  }
}

registerGlobalPwaListeners();

export function usePWAInstall() {
  const [state, setState] = useState<GlobalPwaState>(() => ({
    deferredPrompt: globalState.deferredPrompt,
    isInstalled: detectStandaloneMode() || globalState.isInstalled,
  }));
  const [isIOS] = useState(() => detectIOSOrIPadOS());
  const [isDesktopSafari] = useState(() => detectDesktopSafari());
  const [isIframe] = useState(() => detectEmbeddedIframe());

  useEffect(() => {
    registerGlobalPwaListeners();
    const syncState = (next: GlobalPwaState) => {
      setState(next);
    };
    listeners.add(syncState);
    setState({
      deferredPrompt: globalState.deferredPrompt,
      isInstalled: detectStandaloneMode() || globalState.isInstalled,
    });

    return () => {
      listeners.delete(syncState);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    const promptEvent = globalState.deferredPrompt ?? state.deferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      globalState.isInstalled = true;
      globalState.deferredPrompt = null;
      notifyAllListeners();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(state.deferredPrompt),
    isInstalled: state.isInstalled,
    isIOS,
    isDesktopSafari,
    isIframe,
    install,
  };
}
