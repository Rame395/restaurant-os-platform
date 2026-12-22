const CACHE_NAME = 'shabankyo-shell-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/icon.svg']))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (
    url.pathname.startsWith('/api/') ||
    req.headers.get('accept')?.includes('text/event-stream')
  ) {
    return;
  }

  if (url.origin === self.location.origin && url.pathname === '/icon.svg') {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req)),
    );
  }
});
