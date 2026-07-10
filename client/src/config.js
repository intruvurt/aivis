// Runtime-friendly config shim for Vite build — mirrors client/src/config.ts
// Many modules import `../config.js`; adding this file ensures Rollup can resolve that path.

export const API_URL = import.meta.env.VITE_API_URL || '';
export const PUBLIC_APP_ORIGIN = import.meta.env.VITE_PUBLIC_APP_ORIGIN || '';
export const STRIPE_PUBLISHABLE_KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '';

export default {
  API_URL,
  PUBLIC_APP_ORIGIN,
  STRIPE_PUBLISHABLE_KEY,
};
