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
          /* Service Worker (lightweight, portable) — activation patch
             This service worker aims to:
             - use a versioned cache name so new deployments don't get served by old SWs
             - clear old caches on activate
             - claim clients immediately
             - respond to navigation requests with network-first then fallback to /index.html
             - provide a simple cache-first strategy for static assets
             NOTE: This file is intentionally conservative and avoids aggressive caching of dynamic APIs.
          */

          const CACHE_VERSION = 'v1';
          const CACHE_NAME = `aivis-static-${CACHE_VERSION}`;
          const CORE_ASSETS = [
            '/index.html',
            '/offline.html'
          ];

          self.addEventListener('install', (event) => {
            // Ensure the new SW activates as soon as possible
            self.skipWaiting();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => {
                return cache.addAll(CORE_ASSETS.map((p) => new Request(p, { cache: 'reload' }))).catch(() => {
                  // If addAll fails, that's okay — we'll still try network first later.
                  return Promise.resolve();
                });
              })
            );
          });

          self.addEventListener('activate', (event) => {
            event.waitUntil(
              (async () => {
                // Delete old caches
                const keys = await caches.keys();
                await Promise.all(
                  keys.map((k) => {
                    if (k !== CACHE_NAME) return caches.delete(k);
                    return Promise.resolve();
                  })
                );
                // Take control of all clients immediately
                await self.clients.claim();
              })()
            );
          });

          // Message handler for skipWaiting from the page
          self.addEventListener('message', (event) => {
            if (!event.data) return;
            if (event.data.type === 'SKIP_WAITING') {
              self.skipWaiting();
            }
          });

          self.addEventListener('fetch', (event) => {
            const req = event.request;

            // Only handle GET requests
            if (req.method !== 'GET') return;

            // Navigation requests: try network first, then cache -> fallback to index.html
            if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
              event.respondWith(
                fetch(req)
                  .then((res) => {
                    // If we get a valid response, optionally update cache
                    if (res && res.status === 200) {
                      const copy = res.clone();
                      caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => {});
                    }
                    return res;
                  })
                  .catch(() => caches.match('/index.html'))
              );
              return;
            }

            // For other requests, try cache-first then network
            event.respondWith(
              caches.match(req).then((cached) => {
                if (cached) return cached;
                return fetch(req)
                  .then((res) => {
                    // Save a copy of static assets (basic heuristic)
                    const shouldCache = req.url.includes('/assets/') || req.destination === 'script' || req.destination === 'style' || req.destination === 'image';
                    if (shouldCache && res && res.status === 200) {
                      const copy = res.clone();
                      caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
                    }
                    return res;
                  })
                  .catch(() => {
                    // Optional offline fallback for images
                    if (req.destination === 'image') return new Response('', { status: 503 });
                    return new Response('', { status: 503 });
                  });
              })
            );
          });

          // Small helper to clear all caches (can be invoked by sending a message from the page)
          async function clearAllCaches() {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
