// ── NEW WIRING ADDED (Safe) ──
// Original app boot/order remains unchanged. This only registers SW in production.

export function registerServiceWorkerSafe(): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  if (!import.meta.env.PROD) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch((err) => console.warn("[PWA] Service worker registration failed", err));
  });
}
