// Runtime-friendly config shim for Vite build — mirrors client/src/config.ts
// Many modules import `../config.js`; adding this file ensures Rollup can resolve that path.

// Production fallback so a missing VITE_API_URL build-time var never silently
// points auth/API calls at the frontend's own origin (which has no /api routes).
// In dev, keep the empty-string/relative behavior so the Vite dev proxy works.
const PROD_API_FALLBACK = 'https://api.aivis.biz';
export const API_URL =
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? PROD_API_FALLBACK : '');
export const PUBLIC_APP_ORIGIN = import.meta.env.VITE_PUBLIC_APP_ORIGIN || '';
export const STRIPE_PUBLISHABLE_KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '';

export default {
  API_URL,
  PUBLIC_APP_ORIGIN,
  STRIPE_PUBLISHABLE_KEY,
};
