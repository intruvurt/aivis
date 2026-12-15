/* eslint-disable no-restricted-globals */
// AiVIS PWA service worker — robust, minimal, and safe

const SW_VERSION = 'aivis-sw-v27';
const PRECACHE_NAME = `${SW_VERSION}-precache`;
const RUNTIME_CACHE = `${SW_VERSION}-runtime`;
const MAX_RUNTIME_ENTRIES = 100;
const OWNED_CACHES = [/^aivis-sw-v\d+-precache$/, /^aivis-sw-v\d+-runtime$/];
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/offline.html',
  '/pwa-icons/icon-192.png',
  '/pwa-icons/icon-512.png',
  '/pwa-icons/maskable-512.png',
];

console.log('[AiVIS SW] init', SW_VERSION);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE_NAME).then((cache) =>
      cache.addAll(PRECACHE_URLS.map((p) => new Request(p, { cache: 'reload' }))).catch((err) => {
        // Precache is best-effort — allow activation even if some assets fail
        console.warn('[AiVIS SW] precache failed', err);
        return Promise.resolve();
      })
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                OWNED_CACHES.some((pattern) => pattern.test(key)) &&
                key !== PRECACHE_NAME &&
                key !== RUNTIME_CACHE
            )
            .map((key) => caches.delete(key))
        )
      )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (!event?.data) return;
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data.type === 'GET_VERSION') {
    event.waitUntil(
      caches.keys().then((cacheNames) => {
        event.source?.postMessage({ version: SW_VERSION, caches: cacheNames });
      })
    );
  }
  if (event.data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      (async () => {
        const ks = await caches.keys();
        await Promise.all(ks.map((k) => caches.delete(k)));
      })()
    );
  }
});

function isSameOrigin(urlStr) {
  try {
    const url = new URL(urlStr, self.location.href);
    return url.origin === self.location.origin;
  } catch {
    return false;
  }
}

function isApiUrl(urlStr) {
  try {
    const url = new URL(urlStr, self.location.href);
    return url.pathname.startsWith('/api/') || url.hostname === 'api.aivis.biz';
  } catch {
    return false;
  }
}

// API requests bypass SW caching completely, including the external API origin.

function shouldRuntimeCache(request) {
  try {
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return false;
    if (url.pathname.startsWith('/api/')) return false;
    // Never runtime-cache HTML documents. The index.html shell embeds hashed
    // chunk filenames that change on every deploy; caching it means a stale
    // shell references dead chunk hashes → "Failed to fetch dynamically
    // imported module" (TermsPage, etc.) on the next visit, especially on
    // mobile where the SW is most active. The shell must always be
    // network-fresh so its chunk references match what the CDN serves.
    if (url.pathname === '/' || url.pathname.endsWith('.html')) return false;
    if (request.destination === 'document') return false;
    // Keep high-churn flow routes fully network-driven.
    if (url.pathname === '/scan' || url.pathname.startsWith('/auth')) return false;
    return ['script', 'style', 'image', 'font', 'manifest'].includes(request.destination);
  } catch {
    return false;
  }
}

async function offlineResponse(message = 'Offline or unavailable') {
  const escapedMessage = String(message)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AiVIS - Offline</title></head><body style="font-family:system-ui,Segoe UI,Roboto,sans-serif;margin:0"><main style="padding:24px;background:#0b0f14;color:#e8eef4;min-height:100vh"><h1>You are offline</h1><p>${escapedMessage}</p></main></body></html>`;
  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

async function trimCache(name, maxItems) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  if (keys.length <= maxItems) return;
  await cache.delete(keys[0]);
  await trimCache(name, maxItems);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (!isSameOrigin(request.url)) return;
  if (isApiUrl(request.url)) return;

  let requestUrl;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return;
  }

  // Keep auth/session navigations fully browser-driven so redirect handling
  // stays consistent with the browser's navigation redirect contract.
  if (request.mode === 'navigate' && requestUrl.pathname.startsWith('/auth')) return;

  // If the request's redirect mode is not "follow", the browser cannot legally
  // consume a redirected response from us. Returning one throws
  // "a redirected response was used for a request whose redirect mode is not
  // follow" (seen on /faq, /scan, etc.). Let the browser handle these directly
  // instead of intercepting.
  if (request.redirect !== 'follow') return;

  // Navigation requests (SPA) — network-first with cache fallback.
  // Avoid forcing redirect mode on the navigation request, because some
  // browser navigation fetches arrive with a manual redirect policy and
  // can fail when cloned with explicit redirect options.
  if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      (async () => {
        try {
          const netRes = await fetch(request);
          // Requests that reach this point use redirect mode "follow" (others
          // return above), so a redirected response is valid to return. A
          // non-OK response (404, 5xx) is the server's real answer. Serving the
          // install-time index.html instead pointed at hashed chunks that a
          // later deploy had removed (blank page). Only a network failure
          // falls back to the cached shell.
          if (netRes && netRes.ok && !netRes.redirected && netRes.type !== 'opaqueredirect') {
            if (shouldRuntimeCache(request)) {
              const copy = netRes.clone();
              caches
                .open(RUNTIME_CACHE)
                .then(async (c) => {
                  await c.put(request, copy);
                  await trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES);
                })
                .catch(() => {});
            }
          }
          return netRes;
        } catch (err) {
          const cache = await caches.open(PRECACHE_NAME);
          const cached = (await cache.match('/index.html')) || (await cache.match('/'));
          if (cached) return cached;
          const offline = await cache.match('/offline.html');
          if (offline) return offline;
          return offlineResponse('You appear to be offline');
        }
      })()
    );
    return;
  }

  // Only static assets go through the cache-first branch. Anything else
  // (route prefetches such as speculation-rules fetches of /scan, JSON, etc.)
  // is left to the browser: intercepting it turned a cancelled or failed
  // fetch into a synthetic 503 ("scan:1 ... status of 503" in the console).
  if (!['script', 'style', 'image', 'font', 'manifest'].includes(request.destination)) return;

  // Static resources: cache-first then network, never throw from SW fetch handler.
  event.respondWith(
    (async () => {
      try {
        const cached = await caches.match(request);
        if (cached) return cached;

        const res = await fetch(request);
        if (!res || !res.ok) return res;

        if (shouldRuntimeCache(request)) {
          const copy = res.clone();
          caches
            .open(RUNTIME_CACHE)
            .then(async (c) => {
              await c.put(request, copy);
              await trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES);
            })
            .catch(() => {});
        }
        return res;
      } catch {
        return new Response('', { status: 503 });
      }
    })()
  );
});
