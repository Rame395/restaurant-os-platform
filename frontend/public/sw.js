const CACHE_NAME = 'shabankyo-shell-v3';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/icon.svg', '/manifest.webmanifest']))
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
  if (req.headers.get('accept')?.includes('text/event-stream')) {
    return;
  }

  // Network-first with cached fallback for read-only public menu/settings (enables offline catalog browse)
  if (url.pathname === '/api/v1/menu' || url.pathname === '/api/v1/settings/public') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || Response.error())),
    );
    return;
  }

  // Never cache other API routes
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Stale-while-revalidate for static assets & icons
  if (
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/_next/static/development/') &&
    (url.pathname === '/icon.svg' ||
      url.pathname === '/manifest.webmanifest' ||
      url.pathname.startsWith('/_next/static/'))
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const fetched = fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              void caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => cached || Response.error());
        return cached || fetched;
      }),
    );
  }
});
