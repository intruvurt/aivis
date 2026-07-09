// Lightweight client config wrapper.
// Exposes named constants for most imports and a default export for modules
// that expect a default-config object (common ESM/CJS interop pattern).

const API_URL = (import.meta.env.VITE_API_URL as string) || '';
const PUBLIC_APP_ORIGIN = (import.meta.env.VITE_PUBLIC_APP_ORIGIN as string) || '';
const STRIPE_PUBLISHABLE_KEY = (import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string) || '';

export { API_URL, PUBLIC_APP_ORIGIN, STRIPE_PUBLISHABLE_KEY };

export default {
    API_URL,
    PUBLIC_APP_ORIGIN,
    STRIPE_PUBLISHABLE_KEY,
};
