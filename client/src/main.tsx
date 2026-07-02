import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

// Self-hosted fonts, eliminates Google Fonts 3rd-party DNS + network cost.
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/syne';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';

import App from './App';
import './index.css';
import './i18n'; // Initialize i18n before rendering

import AppErrorBoundary from './components/AppErrorBoundary';
import { WebMcpProvider } from './components/WebMCPProvider';
import {
  isRecoverableChunkError,
  markChunkBootSuccess,
  recoverFromChunkError,
} from './lib/chunkRecovery';
import { applySettingsEagerly } from './hooks/useInitializeSettings';
import { useAuthStore } from './stores/authStore';
import { flushQueuedConsentWrites } from './lib/consentRetryQueue';
import { initClusterLinkTelemetryListener } from './lib/clusterLinkTelemetryListener';
import { registerServiceWorkerSafe } from './lib/pwa/registerServiceWorker';
import './lib/webmcp-registration.ts';
import { initializeNavigation } from './navigation';

initClusterLinkTelemetryListener();
applySettingsEagerly();

// Initialize WHATWG Navigation API orchestration (progressive enhancement)
// Falls back gracefully to React Router when unsupported
initializeNavigation();

function scheduleTelemetryBootstrap() {
  const run = () => {
    void import('./lib/sentry').then(({ initSentryIfConsented }) => initSentryIfConsented());
    void import('./lib/posthog').then(({ initPostHog }) => initPostHog());
  };

  if ('requestIdleCallback' in window) {
    (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
      }
    ).requestIdleCallback?.(run, { timeout: 2500 });
    return;
  }
  globalThis.setTimeout(run, 1200);
}

scheduleTelemetryBootstrap();

function syncConsentAwareTelemetry() {
  void import('./lib/sentry').then(({ initSentryIfConsented }) => initSentryIfConsented());
  void import('./lib/posthog').then(({ syncPostHogConsent }) => syncPostHogConsent());
}

window.addEventListener('aivis-consent-change', () => {
  syncConsentAwareTelemetry();
});

window.addEventListener('storage', (event) => {
  if (event.key === 'cookie-consent') {
    syncConsentAwareTelemetry();
  }
});

let previousAuthState = useAuthStore.getState().isAuthenticated;
useAuthStore.subscribe((state) => {
  if (!previousAuthState && state.isAuthenticated) {
    void flushQueuedConsentWrites('auth-transition');
  }
  previousAuthState = state.isAuthenticated;
});

void flushQueuedConsentWrites('boot');

// ── NEW WIRING ADDED (Safe) ──
// Original boot sequence untouched; production-only SW registration.
registerServiceWorkerSafe();

// Handle stale chunk errors after deployments - auto-reload once.
window.addEventListener('vite:preloadError', () => {
  recoverFromChunkError();
});

window.addEventListener('error', (event) => {
  if (isRecoverableChunkError(event.error ?? event.message)) {
    recoverFromChunkError();
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (isRecoverableChunkError(event.reason)) {
    event.preventDefault();
    recoverFromChunkError();
  }
});

// Hydrate auth state from browser storage BEFORE rendering
useAuthStore.getState().hydrate();

(window as any).__AIVIS_BOOTSTRAPPED = true;
markChunkBootSuccess();

const boot = document.getElementById('boot');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <WebMcpProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </WebMcpProvider>
    </AppErrorBoundary>
  </React.StrictMode>
);

if (boot) {
  requestAnimationFrame(() => {
    boot.style.opacity = '0';
    setTimeout(() => boot.remove(), 450);
  });
}
