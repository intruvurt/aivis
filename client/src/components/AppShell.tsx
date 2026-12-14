import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import AppSidebar from './AppSidebar.js';
import AppTopBar from './AppTopBar.js';
import GlobalCommandPalette from './GlobalCommandPalette.js';
import TrialBanner from './TrialBanner.js';
import ScanFlowBanner from './ScanFlowBanner.js';
import RouteGuideBar from './RouteGuideBar.js';
import LanguageSwitcher from './LanguageSwitcher.js';
import { Lock, Shield, Zap } from 'lucide-react';
import { getRouteGuide } from '../config/routeIntelligence.js';
import { isRecoverableChunkError, recoverFromChunkError } from '../lib/chunkRecovery.js';
import { useAuthStore } from '../stores/authStore.js';
import { useResolvedTheme } from '../hooks/useResolvedTheme.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';

// ---------------------------------------------------------------------------
// Design tokens (mirrors CSS vars in globals / tailwind config)
//
//   --accent        #c8a96e   warm amber, primary interactive colour
//   --accent-light  #f0e4c8   pale amber, text on dark accent bg
//   --accent-dark   #1a1208   near-black warm, text on amber buttons
//   --accent-hover  #2e2415   very dark amber, hover borders
//
// All formerly-green classes (#22ff6e / #dfffe9 / #08110c / #2d4038)
// are replaced with the amber palette below.
// ---------------------------------------------------------------------------

const GuideBot = React.lazy(() => import('./GuideBot.js'));
const ScrollToTopButton = React.lazy(() => import('./ScrollToTopButton.js'));

function AppFooter({ compact = false }: { compact?: boolean }) {
  const year = new Date().getFullYear();
  if (compact) {
    return (
      <footer className="border-t border-[color:var(--border)] px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[color:var(--text-muted)]">
          <p>© {year} AiVIS Cite Ledger. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link to="/privacy" className="hover:text-[color:var(--text)] transition-colors">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-[color:var(--text)] transition-colors">
              Terms
            </Link>
            <Link to="/status" className="hover:text-[color:var(--text)] transition-colors">
              Status
            </Link>
            <Link to="/webmcp-policy" className="hover:text-[color:var(--text)] transition-colors">
              Agent Policy
            </Link>
            <Link to="/contact" className="hover:text-[color:var(--text)] transition-colors">
              Support
            </Link>
          </div>
        </div>
      </footer>
    );
  }
  return (
    <footer className="border-t border-[color:var(--border)] bg-[rgba(8,12,10,0.6)] mt-auto">
      <div className="mx-auto max-w-[1400px] px-4 py-4 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-[color:var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3 w-3 text-[#22ff6e]/70" />
              TLS encrypted
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Shield className="h-3 w-3 text-[#22ff6e]/55" />
              No data resale
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="h-3 w-3 text-[#ffb830]/60" />
              GDPR compliant
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[color:var(--text-muted)]">
            <NavLink to="/privacy" className="hover:text-[color:var(--text)] transition-colors">
              Privacy Policy
            </NavLink>
            <NavLink to="/terms" className="hover:text-[color:var(--text)] transition-colors">
              Terms of Service
            </NavLink>
            <NavLink to="/status" className="hover:text-[color:var(--text)] transition-colors">
              System Status
            </NavLink>
            <NavLink
              to="/webmcp-policy"
              className="hover:text-[color:var(--text)] transition-colors"
            >
              Agent Policy
            </NavLink>
            <NavLink
              to="/app/compliance-dashboard"
              className="hover:text-[color:var(--text)] transition-colors"
            >
              Compliance
            </NavLink>
            <NavLink to="/contact" className="hover:text-[color:var(--text)] transition-colors">
              support@aivis.biz
            </NavLink>
            <span>© {year} AiVIS Cite Ledger</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

function MenuIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Error boundary helpers
// ---------------------------------------------------------------------------

function OutletErrorFallback() {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
      <div className="w-14 h-14 rounded-2xl bg-[var(--bg-elevated)] border border-[color:var(--border)] flex items-center justify-center text-2xl">
        ⚠️
      </div>
      <h2 className="text-lg font-semibold text-[color:var(--text)]">Page failed to load</h2>
      <p className="text-[color:var(--text-muted)] text-sm max-w-xs">
        This can happen on slow connections or after a deployment. Try reloading.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="px-5 py-2 rounded-xl bg-[#c8a96e] text-[#1a1208] text-sm font-semibold hover:bg-[#d9bc88] transition-colors"
      >
        Reload page
      </button>
    </div>
  );
}

// key={location.pathname} forces React to unmount+remount on every navigation,
// resetting hasError so a crash on one route never permanently blocks others.
class OutletErrorBoundary extends React.Component<React.PropsWithChildren, { hasError: boolean }> {
  constructor(props: React.PropsWithChildren) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[AppShell OutletError]', error, info.componentStack);
    // A lazy route chunk failing to load (common right after a deploy when the
    // index.html references new hashes) throws here. Auto-reload once to fetch
    // the fresh chunk instead of leaving the user stuck on "Page failed to load".
    if (isRecoverableChunkError(error)) {
      recoverFromChunkError();
    }
  }
  render() {
    if (this.state.hasError) return <OutletErrorFallback />;
    return this.props.children;
  }
}

function PageLoadingIndicator() {
  return (
    <div className="flex items-center justify-center py-24">
      {/* Spinner: amber on translucent white track */}
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[color:var(--border)] border-t-[#c8a96e]" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared pill-link used in the immersive nav bar
// ---------------------------------------------------------------------------

function NavPill({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className={[
        'rounded-full border border-[color:var(--border)]',
        'px-3 py-1.5',
        'text-[12px] font-semibold tracking-[0.01em]',
        'text-[color:var(--text-dim)]',
        // Hover: border shifts to translucent amber, text lifts to pale amber
        'transition hover:border-[#c8a96e]/35 hover:text-[#f0e4c8]',
      ].join(' ')}
    >
      {children}
    </Link>
  );
}

function UtilPill({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className={[
        'rounded-full border border-[color:var(--border)]',
        'px-3 py-1.5',
        'text-[12px] font-medium tracking-[0.01em]',
        'text-[color:var(--text-dim)]',
        // Subtle hover, slightly warm dark border, text lifts to primary
        'transition hover:border-[#2e2415] hover:text-[color:var(--text)]',
      ].join(' ')}
    >
      {children}
    </Link>
  );
}

const SHELL_PRIMARY_ACTIONS: Array<{ to: string; label: string }> = [
  { to: '/app/scan', label: 'Audit' },
  { to: '/app/evidence', label: 'Evidence' },
  { to: '/app/score-fix', label: 'Fixes' },
];

function PrimaryActionChips({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={
        compact
          ? 'lg:hidden border-b border-[color:var(--border)] bg-[color:var(--bg-elevated)]/92 px-4 py-2'
          : 'lg:hidden px-4 sm:px-6 pt-3'
      }
    >
      <div className="-mx-1 overflow-x-auto px-1">
        <div className="flex w-max gap-2">
          {SHELL_PRIMARY_ACTIONS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="shrink-0 rounded-full border border-[color:var(--border-bright)] bg-[color:var(--bg-panel)] px-3.5 py-1.5 text-[13px] font-semibold text-[color:var(--text-dim)] transition hover:border-[#c8a96e]/35 hover:text-[#f0e4c8]"
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AppShell
// ---------------------------------------------------------------------------

export default function AppShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [guideBotReady, setGuideBotReady] = useState(false);
  const close = useCallback(() => setSidebarOpen(false), []);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const workspaceLoadError = useWorkspaceStore((s) => s.loadError);
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces);
  const appTheme = useResolvedTheme();

  const location = useLocation();
  const isScanRoute = location.pathname === '/app/scan';
  const isAuditDetailRoute = /^\/app\/audits\/[^/]+$/.test(location.pathname);
  const isImmersiveScanSurface = isScanRoute || isAuditDetailRoute;

  // Close sidebar on route change (handles back/forward on mobile)
  useEffect(() => {
    close();
  }, [location.pathname, close]);

  // Scroll to top on every navigation
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.getElementById('main-content')?.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.pathname]);

  // Defer GuideBot mount to avoid blocking initial render
  useEffect(() => {
    const timer = window.setTimeout(() => setGuideBotReady(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const routeGuide = getRouteGuide(location.pathname);

  const verificationGraceUntil = user?.verification_grace_until || null;
  const verificationReminderVisible =
    user?.is_verified === false &&
    user?.verification_grace_active === true &&
    !!verificationGraceUntil &&
    Number.isFinite(new Date(String(verificationGraceUntil)).getTime()) &&
    new Date(String(verificationGraceUntil)).getTime() > new Date().getTime();

  // -------------------------------------------------------------------------
  // Immersive scan / audit-detail surface
  // -------------------------------------------------------------------------

  if (isImmersiveScanSurface) {
    const surfaceLabel = isAuditDetailRoute
      ? 'AiVIS Cite Ledger Audit Review'
      : 'AiVIS Cite Ledger Scan Workspace';
    const surfaceHint = isAuditDetailRoute ? 'Evidence review surface' : 'Live audit surface';

    return (
      <div
        className={`aivis-theme-shell aivis-immersive-shell shell-${appTheme} flex h-[100dvh] flex-col overflow-hidden bg-[var(--shell-bg)] text-[color:var(--text)]`}
      >
        {/* Skip-to-content, amber accent, dark text */}
        <a
          href="#main-content"
          className={[
            'sr-only focus:not-sr-only',
            'focus:fixed focus:top-2 focus:left-2 focus:z-[100]',
            'focus:px-4 focus:py-2 focus:rounded-lg',
            'focus:bg-[#c8a96e] focus:text-[#1a1208]',
            'focus:text-sm focus:font-semibold',
            'focus:outline-none focus:ring-2 focus:ring-[#f0e4c8]',
          ].join(' ')}
        >
          Skip to content
        </a>

        {/* Sidebar overlay — available on all screen sizes in immersive mode */}
        <div
          className={`aurora-overlay ${sidebarOpen ? 'is-open' : ''}`}
          onClick={close}
          aria-hidden="true"
        />
        <AppSidebar isOpen={sidebarOpen} onClose={close} />

        {/* Immersive top bar */}
        <header
          className="sticky top-0 z-[60] border-b border-[color:var(--border)] bg-[color:var(--bg-elevated)] backdrop-blur-md"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="mx-auto flex min-h-14 w-full max-w-[1400px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            {/* Left, menu + surface label */}
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                className="aurora-menu-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open navigation menu"
              >
                <MenuIcon className="w-4 h-4" />
              </button>

              {/* Surface label: amber text, no green */}
              <Link
                to="/app/scan"
                className="truncate text-[11px] font-semibold tracking-[0.14em] text-[#c8a96e] uppercase"
              >
                {surfaceLabel}
              </Link>

              <span className="hidden text-[10px] uppercase tracking-[0.08em] text-[color:var(--text-muted)] md:inline">
                {surfaceHint}
              </span>
            </div>

            {/* Centre, section nav pills */}
            <nav className="hidden items-center gap-1.5 lg:flex">
              <NavPill to="/app/scan">Audit</NavPill>
              <NavPill to="/app/evidence">Evidence</NavPill>
              <NavPill to="/app/score-fix">Fixes</NavPill>
              <NavPill to="/app/competitors">Competitors</NavPill>
              <NavPill to="/app/gsc">GSC</NavPill>
            </nav>

            {/* Right, utility pills — LanguageSwitcher always visible regardless of nav mode */}
            <div className="flex items-center gap-1.5">
              <LanguageSwitcher />
              <UtilPill to="/app/help">
                <span className="hidden sm:inline">Help</span>
              </UtilPill>
              <UtilPill to="/app/settings">Settings</UtilPill>
            </div>
          </div>
        </header>

        <div className="hidden sm:block">
          <PrimaryActionChips compact />
        </div>

        {routeGuide ? (
          <div className="hidden sm:block">
            <RouteGuideBar guide={routeGuide} />
          </div>
        ) : null}

        <main
          id="main-content"
          role="main"
          aria-label="Scan workspace content"
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <OutletErrorBoundary key={location.pathname}>
            <Suspense fallback={<PageLoadingIndicator />}>
              <Outlet />
            </Suspense>
          </OutletErrorBoundary>
        </main>

        <GlobalCommandPalette />
        {guideBotReady ? (
          <Suspense fallback={null}>
            <GuideBot />
          </Suspense>
        ) : null}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Standard app shell (sidebar layout)
  // -------------------------------------------------------------------------

  return (
    <div className={`aurora-shell aivis-theme-shell shell-${appTheme}`}>
      {/* Skip-to-content */}
      <a
        href="#main-content"
        className={[
          'sr-only focus:not-sr-only',
          'focus:fixed focus:top-2 focus:left-2 focus:z-[100]',
          'focus:px-4 focus:py-2 focus:rounded-lg',
          'focus:bg-[#c8a96e] focus:text-[#1a1208]',
          'focus:text-sm focus:font-semibold',
          'focus:outline-none focus:ring-2 focus:ring-[#f0e4c8]',
        ].join(' ')}
      >
        Skip to content
      </a>

      {/* Mobile overlay */}
      <div
        className={`aurora-overlay ${sidebarOpen ? 'is-open' : ''}`}
        onClick={close}
        aria-hidden="true"
      />

      <AppSidebar isOpen={sidebarOpen} onClose={close} />

      <div className="aurora-main">
        <AppTopBar onMenuClick={() => setSidebarOpen(true)} />

        <PrimaryActionChips />

        {/* Email verification reminder, warm amber tone, matches accent palette */}
        {verificationReminderVisible ? (
          <div
            className={[
              'mx-4 mt-4 sm:mx-6',
              'rounded-2xl border border-[#c8a96e]/30',
              // Subtle warm gradient instead of pure green tint
              'bg-[linear-gradient(135deg,rgba(200,169,110,0.10),rgba(17,14,9,0.96))]',
              'px-4 py-3',
              'text-[13px] text-[#f0e4c8]',
              'shadow-[0_14px_32px_rgba(0,0,0,0.28)]',
            ].join(' ')}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p>
                Verify your email to keep uninterrupted access. Grace period ends on{' '}
                <span className="font-semibold text-[color:var(--text)]">
                  {new Date(String(verificationGraceUntil)).toLocaleString()}
                </span>
                .
              </p>
              <Link
                to="/auth?mode=signin"
                className={[
                  'inline-flex items-center justify-center',
                  'rounded-full border border-[#c8a96e]/35 bg-[#c8a96e]/10',
                  'px-3 py-1.5',
                  'text-[12px] font-semibold text-[#f0e4c8]',
                  'transition hover:bg-[#c8a96e]/18',
                ].join(' ')}
              >
                Resend verification
              </Link>
            </div>
          </div>
        ) : null}
        {workspaceLoadError ? (
          <div className="mx-4 mt-4 rounded-2xl border border-rose-300/40 bg-rose-950/25 px-4 py-3 text-rose-100 sm:mx-6">
            <p className="text-sm font-medium">{workspaceLoadError}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  void fetchWorkspaces();
                }}
                className="rounded-full border border-rose-200/50 px-3 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-900/35"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => {
                  logout();
                  window.location.assign('/auth?mode=signin&redirect=%2Fapp%2Fscan');
                }}
                className="rounded-full border border-amber-200/60 px-3 py-1 text-xs font-semibold text-amber-100 hover:bg-amber-900/35"
              >
                Sign in again
              </button>
              <Link
                to="/"
                className="rounded-full border border-white/25 px-3 py-1 text-xs font-semibold text-white/90 hover:bg-white/10"
              >
                Back to home
              </Link>
            </div>
          </div>
        ) : null}

        <TrialBanner />
        <ScanFlowBanner />
        {routeGuide ? <RouteGuideBar guide={routeGuide} /> : null}

        <main id="main-content" className="aurora-content" role="main" aria-label="App content">
          <OutletErrorBoundary key={location.pathname}>
            <Suspense fallback={<PageLoadingIndicator />}>
              <Outlet />
            </Suspense>
          </OutletErrorBoundary>
        </main>

        <AppFooter />
      </div>

      <GlobalCommandPalette />
      {guideBotReady ? (
        <Suspense fallback={null}>
          <GuideBot />
        </Suspense>
      ) : null}
      <Suspense fallback={null}>
        <ScrollToTopButton />
      </Suspense>
    </div>
  );
}
