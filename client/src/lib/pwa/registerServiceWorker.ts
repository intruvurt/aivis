// ── NEW WIRING ADDED (Safe) ──
// Original app boot/order remains unchanged. This only registers SW in production.

export function registerServiceWorkerSafe(): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  if (!import.meta.env.PROD) return;

  const promptToReload = (registration: ServiceWorkerRegistration) => {
    const waiting = registration.waiting;
    if (!waiting) return;

    // ── SAFE HARDENING ──
    // Keep update flow explicit and user-controlled to avoid surprise reloads.
    const shouldReload = window.confirm(
      "A new AiVIS app version is ready. Reload now to apply the update?",
    );
    if (!shouldReload) return;

    waiting.postMessage({ type: "SKIP_WAITING" });
  };

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (registration.waiting) {
          promptToReload(registration);
        }

        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;

          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              promptToReload(registration);
            }
          });
        });

        let hasRefreshed = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (hasRefreshed) return;
          hasRefreshed = true;
          window.location.reload();
        });
      })
      .catch((err) => console.warn("[PWA] Service worker registration failed", err));
  });
}
