import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';

type PaletteGroup =
  'Navigate' | 'Intelligence' | 'Free Tools' | 'Account' | 'Resources' | 'Actions';

type PaletteCommand = {
  id: string;
  label: string;
  description: string;
  group: PaletteGroup;
  /** Navigation target (real route). Mutually exclusive with `action`. */
  to?: string;
  /** Executable action resolved in the component. */
  action?: 'signout' | 'copyLink';
  authRequired?: boolean;
  /** Extra search terms not shown in the label. */
  keywords?: string;
};

// Every command routes to a VERIFIED route in App.tsx, or runs a real action.
const BASE_COMMANDS: PaletteCommand[] = [
  // ── Navigate ───────────────────────────────────────────────────────────────
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Overview and latest visibility status',
    group: 'Navigate',
    to: '/dashboard',
    authRequired: true,
  },
  {
    id: 'analyze',
    label: 'Run an Audit',
    description: 'Start a new AI citation readiness audit',
    group: 'Navigate',
    to: '/app/scan',
    authRequired: true,
    keywords: 'scan analyze new audit',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    description: 'Score trends and per-engine citation movement',
    group: 'Navigate',
    to: '/analytics',
    authRequired: true,
    keywords: 'trends history',
  },
  {
    id: 'reports',
    label: 'Reports',
    description: 'Saved report history',
    group: 'Navigate',
    to: '/reports',
    authRequired: true,
  },
  {
    id: 'keywords',
    label: 'Evidence Clusters',
    description: 'Gap-led topic clusters for AI visibility',
    group: 'Navigate',
    to: '/keywords',
    authRequired: true,
    keywords: 'topics gaps',
  },
  { id: 'home', label: 'Home', description: 'Public landing page', group: 'Navigate', to: '/' },

  // ── Intelligence (platform features) ─────────────────────────────────────────
  {
    id: 'competitors',
    label: 'Competitor Tracking',
    description: 'Citation displacement and competitor share',
    group: 'Intelligence',
    to: '/competitors',
    authRequired: true,
  },
  {
    id: 'citations',
    label: 'Citation Testing',
    description: 'Test whether AI engines cite your URL',
    group: 'Intelligence',
    to: '/citations',
    authRequired: true,
    keywords: 'triple check per-engine',
  },
  {
    id: 'brand-integrity',
    label: 'Brand Integrity',
    description: 'Entity-clarity and reconstruction monitoring',
    group: 'Intelligence',
    to: '/brand-integrity',
    authRequired: true,
  },
  {
    id: 'reverse-engineer',
    label: 'Reverse Engineer',
    description: 'Decompose how AI reconstructs an entity',
    group: 'Intelligence',
    to: '/reverse-engineer',
    authRequired: true,
  },
  {
    id: 'niche-discovery',
    label: 'Niche Discovery',
    description: 'Discover citable URLs for a niche + location',
    group: 'Intelligence',
    to: '/niche-discovery',
    authRequired: true,
  },
  {
    id: 'score-fix',
    label: 'Score Fix',
    description: 'Evidence-linked GitHub PR remediation',
    group: 'Intelligence',
    to: '/score-fix',
    keywords: 'autofix pr repair',
  },
  {
    id: 'gsc',
    label: 'GSC Console',
    description: 'Google Search Console demand-intent layer',
    group: 'Intelligence',
    to: '/app/gsc',
    authRequired: true,
    keywords: 'search console',
  },
  {
    id: 'mcp',
    label: 'MCP Console',
    description: 'Agent tool access (MCP / WebMCP)',
    group: 'Intelligence',
    to: '/app/mcp',
    authRequired: true,
    keywords: 'agent api',
  },
  {
    id: 'integrations',
    label: 'Integrations',
    description: 'Connect webhooks, GitHub, and external tools',
    group: 'Intelligence',
    to: '/integrations',
    authRequired: true,
  },

  // ── Free Tools (public) ──────────────────────────────────────────────────────
  {
    id: 'robots-checker',
    label: 'Robots Checker',
    description: 'Per-crawler A–F access grade for AI bots',
    group: 'Free Tools',
    to: '/tools/robots-checker',
    keywords: 'gptbot claudebot perplexity robots.txt',
  },
  {
    id: 'schema-validator',
    label: 'Schema Validator',
    description: 'Validate JSON-LD for AI citation readiness',
    group: 'Free Tools',
    to: '/tools/schema-validator',
    keywords: 'json-ld structured data',
  },
  {
    id: 'content-extractability',
    label: 'Content Extractability',
    description: 'Grade how extractable your content is',
    group: 'Free Tools',
    to: '/tools/content-extractability',
  },
  {
    id: 'server-headers',
    label: 'Server Headers',
    description: 'Inspect trust and transport headers',
    group: 'Free Tools',
    to: '/tools/server-headers',
  },
  {
    id: 'language-checker',
    label: 'Language Checker',
    description: 'Check declared language and lang signals',
    group: 'Free Tools',
    to: '/tools/language-checker',
  },
  {
    id: 'ai-files-generator',
    label: 'AI Files Generator',
    description: 'Generate llms.txt and AI policy files',
    group: 'Free Tools',
    to: '/tools/ai-files-generator',
    keywords: 'llms.txt ai.txt',
  },

  // ── Account ──────────────────────────────────────────────────────────────────
  {
    id: 'billing',
    label: 'Billing',
    description: 'Subscription, invoices, and credits',
    group: 'Account',
    to: '/billing',
    authRequired: true,
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Account and notification preferences',
    group: 'Account',
    to: '/settings',
    authRequired: true,
  },
  {
    id: 'profile',
    label: 'Profile',
    description: 'Your account profile',
    group: 'Account',
    to: '/app/profile',
    authRequired: true,
  },
  {
    id: 'referrals',
    label: 'Referrals',
    description: 'Referral credits and share links',
    group: 'Account',
    to: '/app/referrals',
    authRequired: true,
  },

  // ── Resources ────────────────────────────────────────────────────────────────
  {
    id: 'pricing',
    label: 'Pricing',
    description: 'Plan comparison and upgrades',
    group: 'Resources',
    to: '/pricing',
  },
  {
    id: 'api',
    label: 'API Docs',
    description: 'Developer docs and integration details',
    group: 'Resources',
    to: '/api-docs',
  },
  {
    id: 'methodology',
    label: 'Methodology',
    description: 'How AiVIS scores citation readiness',
    group: 'Resources',
    to: '/methodology',
  },
  {
    id: 'guide',
    label: 'Guide',
    description: 'Onboarding and interpretation guidance',
    group: 'Resources',
    to: '/guide',
  },
  {
    id: 'blog',
    label: 'Blog',
    description: 'Latest AI visibility insights',
    group: 'Resources',
    to: '/blog',
  },
  {
    id: 'support',
    label: 'Support',
    description: 'Help center and support routes',
    group: 'Resources',
    to: '/help',
  },

  // ── Actions (execute, not navigate) ──────────────────────────────────────────
  {
    id: 'copy-link',
    label: 'Copy page link',
    description: 'Copy the current page URL to clipboard',
    group: 'Actions',
    action: 'copyLink',
  },
  {
    id: 'signout',
    label: 'Sign out',
    description: 'End your session',
    group: 'Actions',
    action: 'signout',
    authRequired: true,
  },
];

const GROUP_ORDER: PaletteGroup[] = [
  'Navigate',
  'Intelligence',
  'Free Tools',
  'Account',
  'Resources',
  'Actions',
];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  if (target.isContentEditable) return true;
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select';
}

export default function GlobalCommandPalette() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, token, logout } = useAuthStore();
  const hasSession = isAuthenticated || Boolean(token);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const commands = useMemo(
    () => BASE_COMMANDS.filter((command) => !(command.authRequired && !hasSession)),
    [hasSession]
  );

  const filteredCommands = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const base = normalized
      ? commands.filter((command) =>
          `${command.label} ${command.description} ${command.to ?? ''} ${command.keywords ?? ''}`
            .toLowerCase()
            .includes(normalized)
        )
      : commands;
    // Keep stable group order so the flat keyboard index matches the rendered order.
    return [...base].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  }, [commands, query]);

  function runCommand(command: PaletteCommand) {
    setIsOpen(false);
    setQuery('');
    if (command.action === 'signout') {
      logout();
      navigate('/');
      return;
    }
    if (command.action === 'copyLink') {
      void navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
      setToast('Page link copied');
      window.setTimeout(() => setToast(null), 2000);
      return;
    }
    if (command.to) navigate(command.to);
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsOpen((prev) => !prev);
        return;
      }
      if (!isOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        return;
      }
      if (
        isEditableTarget(event.target) &&
        event.key !== 'Enter' &&
        event.key !== 'ArrowDown' &&
        event.key !== 'ArrowUp'
      ) {
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) =>
          filteredCommands.length ? (prev + 1) % filteredCommands.length : 0
        );
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) =>
          filteredCommands.length
            ? (prev - 1 + filteredCommands.length) % filteredCommands.length
            : 0
        );
        return;
      }
      if (event.key === 'Enter') {
        const command = filteredCommands[activeIndex];
        if (!command) return;
        event.preventDefault();
        runCommand(command);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, filteredCommands, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    setActiveIndex(0);
  }, [isOpen, query]);

  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  if (!isOpen) {
    return toast ? (
      <div className="fixed bottom-6 left-1/2 z-[260] -translate-x-1/2 rounded-lg border border-white/15 bg-charcoal-deep/95 px-4 py-2 text-sm text-white shadow-xl">
        {toast}
      </div>
    ) : null;
  }

  let lastGroup: PaletteGroup | null = null;

  return (
    <div className="fixed inset-0 z-[250] flex items-start justify-center p-4 md:p-8">
      <button
        type="button"
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        aria-label="Close command palette"
        onClick={() => setIsOpen(false)}
      />

      <div className="relative mt-8 w-full max-w-2xl overflow-hidden rounded-2xl border border-white/15 bg-charcoal-deep/95 shadow-2xl shadow-black/45">
        <div className="flex items-center gap-2 border-b border-white/10 bg-charcoal-light/40 px-3 py-3">
          <Search className="h-4 w-4 text-white/70" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search pages, tools, and actions…"
            className="w-full border-0 bg-transparent text-sm text-white outline-none placeholder:text-white/45"
          />
          <span className="rounded-md border border-white/20 px-2 py-0.5 text-[10px] text-white/55">
            Ctrl/Cmd + K
          </span>
        </div>

        <div className="max-h-[440px] overflow-y-auto p-2">
          {filteredCommands.length === 0 ? (
            <div className="px-3 py-6 text-sm text-white/60">No matching command found.</div>
          ) : (
            filteredCommands.map((command, index) => {
              const isActive = index === activeIndex;
              const showHeader = command.group !== lastGroup;
              lastGroup = command.group;
              return (
                <div key={command.id}>
                  {showHeader && (
                    <div className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-widest text-white/30">
                      {command.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => runCommand(command)}
                    className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors ${
                      isActive
                        ? 'border border-cyan-300/30 bg-gradient-to-r from-cyan-500/25 to-indigo-500/20'
                        : 'border border-transparent hover:bg-charcoal-light/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-white">{command.label}</span>
                      <span className="text-[11px] text-white/45">{command.to ?? 'action'}</span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-white/60">{command.description}</p>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
