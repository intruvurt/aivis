import { useState, useCallback, useEffect, Suspense, lazy } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Menu, X, ChevronDown } from 'lucide-react';
import { useWorkspaceStore } from '../stores/workspaceStore.js';

const ScrollToTopButton = lazy(() => import('./ScrollToTopButton.js'));

/* ── Nav structure ── */
const NAV_GROUPS = [
  {
    label: 'Scan',
    items: [
      { to: '/app/scan', label: 'Run Scan' },
      { to: '/app/reports', label: 'Scan History' },
      { to: '/app/score-fix', label: 'Score Fix' },
      { to: '/app/site-crawl', label: 'Site Crawl' },
      { to: '/app/ai-site-crawl', label: 'AI Site Crawl' },
    ],
  },
  {
    label: 'Alerts Center',
    items: [
      { to: '/app/brand-integrity', label: 'Entity Drift Alerts' },
      { to: '/app/citations', label: 'Citation Loss Alerts' },
      { to: '/app/reverse-engineer', label: 'Hallucination Alerts' },
    ],
  },
  {
    label: 'Evidence Pillar',
    items: [
      { to: '/app/analytics', label: 'Score History' },
      { to: '/app/evidence', label: 'Citation Ledger' },
      { to: '/app/answer-presence', label: 'Existence Probe' },
    ],
  },
  {
    label: 'System Utilities',
    items: [
      { to: '/app/profile', label: 'Profile' },
      { to: '/app/settings', label: 'Settings' },
      { to: '/app/billing', label: 'Billing' },
      { to: '/app/api-docs', label: 'API Docs' },
      { to: '/app/integrations', label: 'Integrations' },
      { to: '/app/mcp', label: 'MCP Console' },
      { to: '/app/gsc', label: 'GSC Console' },
    ],
  },
] as const;

function NavGroup({
  label,
  items,
  currentPath,
}: {
  label: string;
  items: { to: string; label: string }[];
  currentPath: string;
}) {
  const hasActive = items.some((i) => currentPath.startsWith(i.to));
  const [open, setOpen] = useState(hasActive);
  const expandedVal: 'true' | 'false' = open ? 'true' : 'false';

  return (
    <div>
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-1.5 text-[10px] uppercase tracking-[0.12em] text-white/35 hover:text-white/55 transition-colors"
        aria-label={`${label} navigation group, ${open ? 'expanded' : 'collapsed'}`}
      >
        {label}
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="space-y-0.5 mb-1">
          {items.map((item) => {
            const active = currentPath.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`block px-3 py-2 rounded-md text-sm transition-colors ${
                  active
                    ? 'text-[#c8a96e] bg-[#c8a96e]/10 border-l-2 border-[#c8a96e] pl-[10px]'
                    : 'text-white/65 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Sidebar({ currentPath, onClose }: { currentPath: string; onClose?: () => void }) {
  const activeWorkspace = useWorkspaceStore((s) => s.activeWorkspace());
  const workspaceTitle = activeWorkspace?.workspaceName || 'Workspace';
  const workspaceSubtitle = activeWorkspace?.organizationName || 'Multitenant evidence ops';

  return (
    <aside
      className="flex flex-col w-[220px] min-w-[220px] h-full border-r border-white/10 bg-[#141417]"
      aria-label="Platform navigation"
    >
      {/* Logo */}
      <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
        <div>
          <Link
            to="/app/scan"
            className="text-sm font-semibold tracking-wide text-[#f0ede8] hover:text-white transition-colors"
            onClick={onClose}
          >
            {workspaceTitle}
          </Link>
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35 mt-0.5">
            {workspaceSubtitle}
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="lg:hidden p-1 rounded text-white/40 hover:text-white transition-colors"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <NavGroup
            key={group.label}
            label={group.label}
            items={[...group.items]}
            currentPath={currentPath}
          />
        ))}
      </nav>

      {/* Footer badge */}
      <div className="p-3 border-t border-white/10">
        <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Engine</p>
          <p className="text-xs text-white/60 mt-0.5">Evidence-backed AI visibility</p>
        </div>
      </div>
    </aside>
  );
}

export default function GoldPageShell() {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const close = useCallback(() => setMobileOpen(false), []);

  // Close drawer on route change
  useEffect(() => {
    close();
  }, [location.pathname, close]);

  return (
    <div className="min-h-screen bg-[#0d0d0f] text-[#f0ede8] flex flex-col">
      <a
        href="#gold-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#c8a96e] focus:text-[#1a1208] focus:text-sm focus:font-semibold focus:outline-none"
      >
        Skip to content
      </a>

      <div className="flex flex-1 min-h-0">
        {/* Desktop sidebar */}
        <div className="hidden lg:flex lg:flex-shrink-0">
          <Sidebar currentPath={location.pathname} />
        </div>

        {/* Mobile sidebar drawer */}
        {mobileOpen && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/60 lg:hidden"
              onClick={close}
              aria-hidden="true"
            />
            <div className="fixed inset-y-0 left-0 z-50 flex lg:hidden">
              <Sidebar currentPath={location.pathname} onClose={close} />
            </div>
          </>
        )}

        {/* Main content area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top nav */}
          <header className="h-[52px] border-b border-white/10 bg-[#141417] px-4 sm:px-5 flex items-center justify-between gap-3 sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-1.5 rounded-md text-white/50 hover:text-white hover:bg-white/[0.06] transition-colors"
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="hidden sm:block w-full max-w-sm">
                <div className="h-8 rounded-lg border border-white/10 bg-[#1c1c21] px-3 text-xs text-white/40 flex items-center select-none">
                  Search scans, citations, alerts&hellip;
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/app/scan"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#c8a96e] px-3.5 py-1.5 text-xs font-semibold text-[#1a1208] hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                Run Audit
              </Link>
            </div>
          </header>

          {/* Page content */}
          <main
            id="gold-main-content"
            className="flex-1 overflow-y-auto"
            role="main"
            aria-label="Page content"
          >
            <Outlet />
          </main>
        </div>
      </div>
      <Suspense fallback={null}>
        <ScrollToTopButton />
      </Suspense>
    </div>
  );
}
