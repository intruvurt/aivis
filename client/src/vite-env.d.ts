/// <reference types="vite/client" />

declare global {
  interface ImportMetaEnv {
    readonly 'VITE_API_URL': string;
    readonly 'VITE_SENTRY_DSN': string;
    readonly 'VITE_NEON_AUTH_URL': string;
    readonly 'VITE_CLARITY_ENABLED'?: string;
    readonly 'VITE_GA_ENABLED'?: string;
    readonly 'VITE_POSTHOG_ENABLED'?: string;
    readonly 'VITE_BROWSER_RUN_MODE'?: string;
    readonly 'VITE_NOTIFICATIONS_SSE_ENABLED'?: string;
    readonly 'VITE_NOTIFICATIONS_SSE_CROSS_ORIGIN'?: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }

  interface Window {
    dataLayer: unknown[];
    gtag?: (...args: unknown[]) => void;
    __AIVIS_GA_DISABLED?: boolean;
    AiVisConsent?: {
      get: () => unknown;
      set: (next: unknown) => unknown;
      open: () => void;
      reset: () => void;
    };
    /** Navigation API (Chromium) — not yet in the TS DOM lib. */
    navigation?: NavigationApi;
    /** Standard AudioContext constructor (webkitAudioContext fallback exists elsewhere). */
    AudioContext?: typeof AudioContext;
  }

  /** Minimal Navigation API surface used by navigationOrchestrator/useNavigation. */
  interface NavigationApi extends EventTarget {
    readonly currentEntry?: { url?: string | null; key?: string; id?: string } | null;
    addEventListener(
      type: 'navigate',
      listener: (event: NavigateEvent) => void,
      options?: AddEventListenerOptions | boolean,
    ): void;
    removeEventListener(
      type: 'navigate',
      listener: (event: NavigateEvent) => void,
      options?: EventListenerOptions | boolean,
    ): void;
    navigate?(
      url: string,
      options?: { history?: 'auto' | 'push' | 'replace'; state?: unknown },
    ): { committed: Promise<unknown>; finished: Promise<unknown> };
  }

  interface NavigateEvent extends Event {
    readonly canIntercept: boolean;
    readonly destination: { url: string; sameDocument: boolean };
    readonly navigationType: 'reload' | 'push' | 'replace' | 'traverse';
    readonly hashChange: boolean;
    readonly downloadRequest: string | null;
    readonly formData: FormData | null;
    intercept(options?: {
      handler?: () => Promise<void> | void;
      focusReset?: 'after-transition' | 'manual';
      scroll?: 'after-transition' | 'manual';
    }): void;
    scroll(): void;
  }
}

export { };
