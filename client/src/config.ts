// Lightweight client config wrapper.
// Exposes named constants for most imports and a default export for modules
// that expect a default-config object (common ESM/CJS interop pattern).

// Production fallback so a missing VITE_API_URL build-time var never silently
// points auth/API calls at the frontend's own origin (which has no /api routes).
// In dev, keep the empty-string/relative behavior so the Vite dev proxy works.
const PROD_API_FALLBACK = 'https://api.aivis.biz';
const API_URL =
    (import.meta.env.VITE_API_URL as string) ||
    (import.meta.env.PROD ? PROD_API_FALLBACK : '');
const PUBLIC_APP_ORIGIN = (import.meta.env.VITE_PUBLIC_APP_ORIGIN as string) || '';
const STRIPE_PUBLISHABLE_KEY = (import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string) || '';

export { API_URL, PUBLIC_APP_ORIGIN, STRIPE_PUBLISHABLE_KEY };

export default {
    API_URL,
    PUBLIC_APP_ORIGIN,
    STRIPE_PUBLISHABLE_KEY,
};
