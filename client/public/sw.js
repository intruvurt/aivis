/* eslint-disable no-restricted-globals */
// AiVIS PWA service worker (safe, non-invasive)
// Keeps online-first behavior intact while enabling offline shell fallback.

const SW_VERSION = 'aivis-sw-v1';
const STATIC_CACHE = `${SW_VERSION}-static`;
const RUNTIME_CACHE = `${SW_VERSION}-runtime`;

const PRECACHE_URLS = ['/', '/manifest.webmanifest', '/offline.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      // ── SAFE HARDENING ──
      // Precache each URL independently so one miss does not fail the entire install.
      await Promise.all(PRECACHE_URLS.map((url) => cache.add(url).catch(() => undefined)));
    })
  );
  self.skipWaiting();
});

self.addEventListener('message', (event) => {
  // ── SAFE HARDENING ──
  // Supports explicit skipWaiting trigger from update prompt wiring.
  if (event?.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key))
        )
      )
  );
  self.clients.claim();
});

function isApiRequest(requestUrl) {
  try {
    const url = new URL(requestUrl);
    return url.pathname.startsWith('/api/') || url.hostname === 'api.aivis.biz';
  } catch {
    return false;
  }
}

// Only intercept same-origin requests. External CDN/font/analytics fetches must
// pass through natively — proxying them via the SW causes connect-src CSP
// violations because SW fetch() is governed by connect-src, not style-src/img-src.
function isExternalRequest(requestUrl) {
  try {
    const url = new URL(requestUrl);
    return url.origin !== self.location.origin;
  } catch {
    return false;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;
  if (isApiRequest(request.url)) return;
  if (isExternalRequest(request.url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (!(response instanceof Response)) {
            return new Response('Invalid service worker response', {
              status: 502,
              headers: { 'Content-Type': 'text/plain' },
            });
          }

          if (response.status >= 400) return response;
          const clone = response.clone();
          caches
            .open(RUNTIME_CACHE)
            .then((cache) => cache.put(request, clone))
            .catch(() => undefined);
          return response;
        })
        .catch(async () => {
          const cachedPage = await caches.match(request);
          if (cachedPage instanceof Response) return cachedPage;

          // ── SAFE HARDENING ──
          // Public report links often include query parameters; ignoreSearch improves offline hit rate.
          const cachedIgnoringSearch = await caches.match(request, { ignoreSearch: true });
          if (cachedIgnoringSearch instanceof Response) return cachedIgnoringSearch;

          const cachedHome = await caches.match('/');
          if (cachedHome instanceof Response) return cachedHome;

          const offline = await caches.match('/offline.html');
          if (offline instanceof Response) return offline;

          return new Response('Offline', {
            status: 503,
            statusText: 'Offline',
            headers: { 'Content-Type': 'text/plain' },
          });
        })
    );
    return;
  }

  // Static/runtime assets: stale-while-revalidate for speed.
  event.respondWith(
    (async () => {
      const cached = await caches.match(request);

      const fetchPromise = fetch(request)
        .then((response) => {
          if (response instanceof Response && response.status < 400) {
            const clone = response.clone();
            caches
              .open(RUNTIME_CACHE)
              .then((cache) => cache.put(request, clone))
              .catch(() => undefined);
          }

          if (response instanceof Response) return response;
          return new Response('Invalid service worker response', {
            status: 502,
            headers: { 'Content-Type': 'text/plain' },
          });
        })
        .catch(async () => {
          if (cached instanceof Response) return cached;

          const offline = await caches.match('/offline.html');
          if (offline instanceof Response) return offline;

          return new Response('Offline or unavailable', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        });

      return cached instanceof Response ? cached : fetchPromise;
    })()
          if (!(response instanceof Response)) {
            return new Response('Invalid service worker response', {
              status: 502,
              headers: { 'Content-Type': 'text/plain' },
            });
          }

          if (response.status >= 400) return response;
          const clone = response.clone();
          caches
            .open(RUNTIME_CACHE)
            .then((cache) => cache.put(request, clone))
            .catch(() => undefined);
          return response;
        })
        .catch(() => {
          if (cached instanceof Response) return cached;
          return new Response('Offline or unavailable', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        });

      if (cached instanceof Response) return cached;
      return fetchPromise;
    })
  );
});
