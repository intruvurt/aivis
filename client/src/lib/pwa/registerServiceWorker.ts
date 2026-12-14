// ── NEW WIRING ADDED (Safe) ──
// Original app boot/order remains unchanged. This only registers SW in production.

export function registerServiceWorkerSafe(): void {
  if (typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  if (!import.meta.env.PROD) return;

  // Skip SW registration in crawler / headless-renderer contexts. Googlebot's
  // Web Rendering Service explicitly rejects serviceWorker.register() and
  // surfaces the rejection as a "JavaScript console message" warning in GSC's
  // URL Inspection tool. Skipping cleanly avoids that false-positive AND
  // prevents the wasted register attempt during prerender/crawl.
  const ua = navigator.userAgent || '';
  const isCrawler =
    /bot|crawler|spider|crawling|googlebot|bingbot|slurp|duckduckbot|baiduspider|yandex|sogou|exabot|facebot|ia_archiver|prerender|headlesschrome/i.test(
      ua
    );
  if (isCrawler) return;

  const promptToReload = (registration: ServiceWorkerRegistration) => {
    const waiting = registration.waiting;
    if (!waiting) return;
    // Auto-apply update without confirm — window.confirm() is blocked in Android
    // standalone PWA mode (returns false silently), leaving the stale SW in
    // control and serving dead chunk hashes → blank screen on mobile.
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };

  // Keep this aligned with client/public/sw.js SW_VERSION so registration uses
  // a cache-busted script URL on every release.
  const swScriptVersion = 'aivis-sw-v25';
  const swScriptUrl = `/sw.js?v=${encodeURIComponent(swScriptVersion)}`;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(swScriptUrl, { scope: '/' })
      .then((registration) => {
        if (registration.waiting) {
          promptToReload(registration);
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;

          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              promptToReload(registration);
            }
          });
        });

        let hasRefreshed = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (hasRefreshed) return;
          hasRefreshed = true;
          window.location.reload();
        });
      })
      .catch((err) => {
        // Suppress in production — common in restricted contexts (private
        // browsing, some embedded webviews, crawler renderers). Keep dev-visible.
        if (!import.meta.env.PROD) console.warn('[PWA] Service worker registration failed', err);
      });
  });
}
