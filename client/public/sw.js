/* eslint-disable no-restricted-globals */
// AiVIS PWA service worker (safe, non-invasive)

// Bump on each release that changes the asset graph: stale runtime caches from
// a previous deploy serve dead chunk URLs and strand SPAs on "Page failed to load".
const SW_VERSION = 'aivis-sw-v18';
const STATIC_CACHE = `${SW_VERSION}-static`;
const RUNTIME_CACHE = `${SW_VERSION}-runtime`;
console.log('[AiVIS SW] install/init - version:', SW_VERSION);
const PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/offline.html',
  '/pwa-icons/icon-192.png',
  '/pwa-icons/icon-512.png',
  '/pwa-icons/maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await Promise.all(PRECACHE_URLS.map((url) => cache.add(url).catch(() => undefined)));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => !key.includes(SW_VERSION)).map((key) => caches.delete(key))
        )
      )
  );
  console.log('[AiVIS SW] active:', SW_VERSION);
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event?.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

function isApiRequest(requestUrl) {
  try {
    const url = new URL(requestUrl);
    return url.pathname.startsWith('/api/') || url.hostname === 'api.aivis.biz';
  } catch {
    return false;
  }
}

function isExternalRequest(requestUrl) {
  try {
    const url = new URL(requestUrl);
    return url.origin !== self.location.origin;
  } catch {
    return false;
  }
}

function shouldRuntimeCache(request) {
  try {
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return false;
    if (url.pathname.startsWith('/api/')) return false;
    if (request.destination === 'document') return true;
    return ['script', 'style', 'image', 'font', 'manifest'].includes(request.destination);
  } catch {
    return false;
  }
}

function offlineResponse(message = 'Offline or unavailable') {
  // Return a friendly offline HTML response with 200 so browsers don't
  // render the navigation as a hard 503 page. Prefer cached offline.html
  // when available; otherwise return a minimal HTML fallback.
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AiVIS - Offline</title></head><body><main style="font-family:system-ui,Segoe UI,Roboto,sans-serif;padding:24px;background:#0b0f14;color:#e8eef4"><h1>You are offline</h1><p>${message}</p></main></body></html>`;

  return new Response(html, {
    status: 200,
    statusText: 'OK',
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;
  if (isApiRequest(request.url)) return;
  if (isExternalRequest(request.url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (!(response instanceof Response)) {
            return new Response('Invalid service worker response', { status: 502 });
          }

          if (response.status < 400 && shouldRuntimeCache(request)) {
            const clone = response.clone();
            caches
              .open(RUNTIME_CACHE)
              .then((cache) => cache.put(request, clone))
              .catch(() => undefined);
          }
          return response;
        } catch {
          const cached = await caches.match(request);
          if (cached instanceof Response) return cached;

          const cachedIgnoringSearch = await caches.match(request, { ignoreSearch: true });
          if (cachedIgnoringSearch instanceof Response) return cachedIgnoringSearch;

          const home = await caches.match('/');
          if (home instanceof Response) return home;

          const offline = await caches.match('/offline.html');
          if (offline instanceof Response) return offline;

          return offlineResponse('Offline');
        }
      })()
    );
    return;
  }

  // Hashed JS/CSS chunks (/assets/*.js, /assets/*.css) → network-first.
  // The content hash guarantees uniqueness: a stale cache entry for the
  // same URL is always the same bytes, but after a deploy the URL changes.
  // Serving a cached *old* URL that no longer exists on the CDN causes
  // "Failed to fetch dynamically imported module" errors. Go to the network
  // first and only fall back to cache when offline.
  const isHashedAsset = /\/assets\/[^/]+-[A-Za-z0-9]{8,}\.(js|css)$/.test(
    new URL(request.url).pathname
  );

  event.respondWith(
    (async () => {
      if (isHashedAsset) {
        try {
          const response = await fetch(request);
          if (!(response instanceof Response)) {
            return new Response('Invalid service worker response', { status: 502 });
          }
          if (response.status < 400) {
            const clone = response.clone();
            caches
              .open(RUNTIME_CACHE)
              .then((cache) => cache.put(request, clone))
              .catch(() => undefined);
          }
          return response;
        } catch {
          const cached = await caches.match(request);
          if (cached instanceof Response) return cached;
          return offlineResponse();
        }
      }

      // Images, fonts, manifests → cache-first (stable, large, rarely change)
      const cached = await caches.match(request);

      const fetchPromise = fetch(request)
        .then((response) => {
          if (!(response instanceof Response)) {
            return new Response('Invalid service worker response', { status: 502 });
          }

          if (response.status < 400 && shouldRuntimeCache(request)) {
            const clone = response.clone();
            caches
              .open(RUNTIME_CACHE)
              .then((cache) => cache.put(request, clone))
              .catch(() => undefined);
          }

          return response;
        })
        .catch(async () => {
          if (cached instanceof Response) return cached;
          const offline = await caches.match('/offline.html');
          if (offline instanceof Response) return offline;
          return offlineResponse();
        });

      return cached instanceof Response ? cached : fetchPromise;
    })()
  );
});
