import React, { Suspense, useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import PageLoadingSpinner from './PageLoadingSpinner.js';
import { useTheme } from '../stores/settingsStore.js';
import { buildCanonicalUrl } from '../lib/canonical.js';

// Lazy-load the 53KB routeIntelligence map — not needed before first paint
type RouteGuide = import('../config/routeIntelligence.js').RouteGuide;
const routeIntelligenceLoader = () => import('../config/routeIntelligence.js');

const TopNav = React.lazy(() => import('./TopNav.js'));
const Footer = React.lazy(() => import('./Footer.js'));
const ScrollToTopButton = React.lazy(() => import('./ScrollToTopButton.js'));
const RouteGuideBar = React.lazy(() => import('./RouteGuideBar.js'));
const TrialPromoBubble = React.lazy(() => import('./TrialPromoBubble.js'));

function buildFallbackHeading(pathname: string): string {
  if (pathname === '/') return 'AiVIS Cite Ledger Home';
  const label = pathname
    .replace(/^\//, '')
    .split('/')
    .filter(Boolean)
    .join(' ')
    .replace(/-/g, ' ')
    .trim();

  if (!label) return 'AiVIS Cite Ledger Page';
  return label.replace(/\b\w/g, (char) => char.toUpperCase());
}

function getRouteTone(pathname: string): 'home' | 'pricing' | 'docs' | 'blog' | 'default' {
  if (pathname === '/' || pathname === '/landing') return 'home';
  if (pathname.startsWith('/pricing')) return 'pricing';
  if (pathname.startsWith('/blog') || pathname.startsWith('/insights')) return 'blog';
  if (
    pathname.startsWith('/tools') ||
    pathname.startsWith('/guide') ||
    pathname.startsWith('/methodology')
  ) {
    return 'docs';
  }
  return 'default';
}

export default function PublicLayout() {
  const location = useLocation();
  const [routeGuide, setRouteGuide] = useState<RouteGuide | null>(null);
  const routeTone = getRouteTone(location.pathname);

  useEffect(() => {
    void routeIntelligenceLoader().then(({ getPublicRouteGuide }) => {
      setRouteGuide(getPublicRouteGuide(location.pathname));
    });
  }, [location.pathname]);
  const hidePublicShellChrome = location.pathname === '/' || location.pathname === '/landing';
  const theme = useTheme();
  // Use data-theme-init from index.html anti-flash script as the first-paint value
  // so the shell class matches what was set before React hydrates (prevents CLS).
  const initTheme =
    typeof document !== 'undefined'
      ? (document.documentElement.getAttribute('data-theme-init') as 'light' | 'dark' | null)
      : null;
  const publicTheme = theme === 'system' ? (initTheme ?? 'light') : theme;
  const mainRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.pathname]);

  // Emergency defensive cleanup: remove any lingering nav items that contain
  // the 'System Status' label. Runs on mount and watches for DOM mutations
  // so lazy-loaded navs or prerendered HTML with stale content are fixed
  // in the client without requiring an immediate deploy.
  React.useEffect(() => {
    try {
      const removeSystemStatus = () => {
        const nodes = Array.from(document.querySelectorAll('nav a, nav button, nav span'));
        for (const n of nodes) {
          const txt = n.textContent?.trim();
          if (txt && /system\s*status/i.test(txt)) {
            // remove the node to prevent rendering in header/nav
            n.remove();
          }
        }
      };

      removeSystemStatus();

      const mo = new MutationObserver(() => removeSystemStatus());
      mo.observe(document.body, { childList: true, subtree: true });
      return () => mo.disconnect();
    } catch (e) {
      // fail silently — this is a defensive runtime patch
      // eslint-disable-next-line no-console
      console.warn('Defensive nav cleanup failed', e);
    }
  }, []);

  React.useEffect(() => {
    const canonicalUrl = buildCanonicalUrl(location.pathname);

    // Canonical safety net: only apply when a page did not set canonical.
    const canonicalEl = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonicalEl || !canonicalEl.getAttribute('href')) {
      const target = canonicalEl ?? document.createElement('link');
      target.setAttribute('rel', 'canonical');
      target.setAttribute('href', canonicalUrl);
      if (!canonicalEl) document.head.appendChild(target);
    } else {
      // Defensive: if an existing canonical is present but non-canonical,
      // replace it with the normalized canonical form to avoid leaking
      // query params or host variants into the DOM.
      try {
        const existing = canonicalEl.getAttribute('href') || '';
        const normalized = buildCanonicalUrl(existing);
        if (existing !== normalized) canonicalEl.setAttribute('href', normalized);
      } catch (e) {
        // If normalization fails, prefer leaving existing tag to avoid breaking runtime
      }
    }

    const main = mainRef.current;
    if (!main) return;

    // H1 safety net: inject only when route output has no H1.
    const priorFallback = main.querySelector('h1[data-aivis-fallback="true"]');
    if (priorFallback) priorFallback.remove();

    const realHeading = main.querySelector('h1:not([data-aivis-fallback="true"])');
    let headingObserver: MutationObserver | null = null;
    if (!realHeading) {
      const h1 = document.createElement('h1');
      h1.setAttribute('data-aivis-fallback', 'true');
      h1.className = 'sr-only';
      h1.textContent = buildFallbackHeading(location.pathname);
      main.prepend(h1);
      // Lazy routes render their own H1 after this effect runs. Drop the
      // fallback as soon as one appears, so the page never has two H1s.
      if (typeof MutationObserver !== 'undefined') {
        headingObserver = new MutationObserver(() => {
          if (main.querySelector('h1:not([data-aivis-fallback="true"])')) {
            h1.remove();
            headingObserver?.disconnect();
          }
        });
        headingObserver.observe(main, { childList: true, subtree: true });
      }
    }

    // CITE LEDGER fallback: ensure script exists for page traceability.
    const existingLedger = document.getElementById('cite-ledger') as HTMLScriptElement | null;
    const fallbackPayload = {
      page: location.pathname,
      state: 'fallback',
      generatedAt: new Date().toISOString(),
    };

    if (!existingLedger) {
      const script = document.createElement('script');
      script.id = 'cite-ledger';
      script.type = 'application/json';
      script.setAttribute('data-aivis-fallback', 'true');
      script.textContent = JSON.stringify(fallbackPayload);
      document.head.appendChild(script);
    } else if (existingLedger.getAttribute('data-aivis-fallback') === 'true') {
      existingLedger.textContent = JSON.stringify(fallbackPayload);
    }
    return () => headingObserver?.disconnect();
  }, [location.pathname]);

  return (
    <div
      className={`aivis-theme-shell shell-${publicTheme} min-h-screen flex flex-col bg-[var(--shell-bg)] text-[color:var(--text)]`}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#22ff6e] focus:text-[#08110c] focus:text-sm focus:font-semibold focus:outline-none focus:ring-2 focus:ring-[#dfffe9]"
      >
        Skip to content
      </a>
      {!hidePublicShellChrome ? (
        <Suspense fallback={null}>
          <TopNav />
        </Suspense>
      ) : null}
      <main id="main-content" ref={mainRef} className="flex-1 relative bg-mesh">
        {routeGuide ? (
          <Suspense fallback={null}>
            <RouteGuideBar guide={routeGuide} />
          </Suspense>
        ) : null}
        <div
          key={location.pathname}
          className={`public-route-shell public-route-shell--${routeTone}`}
        >
          <Suspense fallback={<PageLoadingSpinner />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      {!hidePublicShellChrome ? (
        <Suspense fallback={null}>
          <Footer />
        </Suspense>
      ) : null}
      <Suspense fallback={null}>
        <ScrollToTopButton />
      </Suspense>
      <Suspense fallback={null}>
        <TrialPromoBubble />
      </Suspense>
    </div>
  );
}
