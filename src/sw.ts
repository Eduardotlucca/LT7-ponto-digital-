import { clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';

interface PrecacheManifestEntry {
  url: string;
  revision: string | null;
}

interface SwWindowClient {
  url: string;
  focus: () => Promise<SwWindowClient>;
  navigate?: (url: string) => Promise<SwWindowClient | null>;
}

interface SwPushEvent extends Event {
  data?: {
    json: () => unknown;
    text: () => string;
  } | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwNotificationAction {
  action: string;
  title: string;
}

interface SwNotificationEvent extends Event {
  action?: string;
  notification: {
    data?: { url?: string } | null;
    close: () => void;
  };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<PrecacheManifestEntry | string>;
  location: { origin: string };
  skipWaiting: () => Promise<void>;
  registration: {
    showNotification: (
      title: string,
      options?: {
        body?: string;
        icon?: string;
        badge?: string;
        tag?: string;
        renotify?: boolean;
        vibrate?: number[];
        actions?: SwNotificationAction[];
        data?: { url: string };
      }
    ) => Promise<void>;
  };
  clients: {
    matchAll: (options: {
      type: 'window';
      includeUncontrolled: boolean;
    }) => Promise<SwWindowClient[]>;
    openWindow: (url: string) => Promise<SwWindowClient | null>;
  };
  addEventListener: (type: string, listener: (event: Event) => void) => void;
}

declare global {
  interface Window {
    __WB_MANIFEST: Array<PrecacheManifestEntry | string>;
  }
}

const swSelf = globalThis as unknown as SwGlobalScope;

cleanupOutdatedCaches();
const manifestEntries = self.__WB_MANIFEST || [];
precacheAndRoute(manifestEntries);
void swSelf.skipWaiting();
clientsClaim();

const hasPrecachedIndexHtml = manifestEntries.some((entry) => {
  const url = typeof entry === 'string' ? entry : entry.url;
  return url === 'index.html' || url === '/index.html';
});

if (hasPrecachedIndexHtml) {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('index.html'), {
      denylist: [/^\/api\//, /^\/manifest\.webmanifest$/, /^\/sw\.js$/],
    })
  );
}

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/aistudio/'),
  new CacheFirst({
    cacheName: 'lt7-static-ui-assets',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({
        statuses: [200],
      }),
    ],
  })
);

swSelf.addEventListener('push', (rawEvent: Event) => {
  const event = rawEvent as SwPushEvent;
  let title = 'LT7 Ponto Digital — Lembrete de ponto';
  let body = 'Ainda não registou a sua marcação de ponto hoje. Toque para registar agora.';
  let tag = 'lt7-ponto-digital-lembrete';
  let url = '/app/bater-ponto';

  if (event.data) {
    try {
      const payload = event.data.json() as {
        title?: unknown;
        body?: unknown;
        tag?: unknown;
        url?: unknown;
      };
      if (typeof payload.title === 'string' && payload.title.trim()) {
        title = payload.title.trim();
      }
      if (typeof payload.body === 'string' && payload.body.trim()) {
        body = payload.body.trim();
      }
      if (typeof payload.tag === 'string' && payload.tag.trim()) {
        tag = payload.tag.trim();
      }
      if (typeof payload.url === 'string' && payload.url.startsWith('/')) {
        url = payload.url;
      }
    } catch {
      const text = event.data.text();
      if (text.trim()) {
        body = text.trim();
      }
    }
  }

  event.waitUntil(
    swSelf.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      renotify: true,
      vibrate: [180, 90, 180],
      actions: [{ action: 'open-clock', title: 'Bater ponto agora' }],
      data: { url },
    })
  );
});

swSelf.addEventListener('notificationclick', (rawEvent: Event) => {
  const event = rawEvent as SwNotificationEvent;
  event.notification.close();

  const rawPath = event.notification.data?.url;
  const targetPath =
    typeof rawPath === 'string' && rawPath.startsWith('/') ? rawPath : '/app/bater-ponto';
  const targetUrl = new URL(targetPath, swSelf.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await swSelf.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(swSelf.location.origin)) {
          await client.focus();
          if (client.navigate) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return;
        }
      }

      await swSelf.clients.openWindow(targetUrl);
    })()
  );
});
