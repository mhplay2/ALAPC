import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { savePendingShare } from './lib/shareDB';

interface SWManifestEntry {
  url: string;
  revision: string | null;
}

interface SWGlobalScope {
  __WB_MANIFEST: Array<SWManifestEntry | string>;
  skipWaiting: () => Promise<void>;
  clients: {
    claim: () => Promise<void>;
  };
  addEventListener: (type: string, listener: (event: any) => void) => void;
}

declare const self: SWGlobalScope;

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event: { waitUntil: (promise: Promise<unknown>) => void }) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event: {
  request: Request;
  respondWith: (response: Promise<Response> | Response) => void;
}) => {
  const url = new URL(event.request.url);

  if (url.pathname === '/share-target' && event.request.method === 'POST') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = String(formData.get('title') || '').trim();
          const text = String(formData.get('text') || '').trim();
          const sharedUrl = String(formData.get('url') || '').trim();
          const files = formData
            .getAll('media')
            .filter((entry): entry is File => entry instanceof File && entry.size > 0);

          await savePendingShare({
            id: typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            title,
            text,
            url: sharedUrl,
            files,
            receivedAt: Date.now(),
          });

          return Response.redirect('/?shared=1', 303);
        } catch (err) {
          console.error('QuickDrop Share Target SW error:', err);
          return Response.redirect('/?shared=error', 303);
        }
      })()
    );
  }
});
