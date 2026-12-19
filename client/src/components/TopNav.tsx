import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  User,
  Settings,
  CreditCard,
  LogOut,
  Gift,
  BarChart3,
  Target,
  Users,
  Eye,
  FlaskConical,
  FileText,
  BookOpen,
  Shield,
  Bell,
  Search,
  Cpu,
  Globe,
  Wrench,
  Zap,
  Layers,
  HelpCircle,
  Brain,
  ShieldCheck,
  Sun,
  Moon,
  Activity,
  BadgeCheck,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import useFeatureStatus from '../hooks/useFeatureStatus.js';
import useNotifications, { getNotificationDestination } from '../hooks/useNotifications.js';
import { meetsMinimumTier, uiTierFromCanonical } from '@aivis/shared-types';
import { getClientTierLimits } from '../lib/clientTierLimits.js';
import WhatsNewPanel from './WhatsNewPanel.js';
import LanguageSwitcher from './LanguageSwitcher.js';
import { CompetitorRadarIcon, AnswerDecompilerIcon } from './icons/index.js';
import { useTranslation } from 'react-i18next';
import { getDisplayAvatarUrl, getIdentityInitials } from '../utils/userIdentity.js';
import { useSettingsStore } from '../stores/settingsStore.js';
import { useResolvedTheme } from '../hooks/useResolvedTheme.js';
import { BRAND_LOCKUP_ALT, BRAND_LOCKUP_WEBP } from '../lib/brandAssets.js';

const LOGO_URL = BRAND_LOCKUP_WEBP;

type ToolTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'scorefix';
type ToolLink = {
  to: string;
  label: string;
  labelKey?: string;
  icon: React.ComponentType<{ className?: string }>;
  desc: string;
  descKey?: string;
  minTier: ToolTier;
  color: string; // accent color class for the icon chip
};

type ToolGroup = {
  heading: string;
  headingKey?: string;
  accent: string; // heading text color
  links: ToolLink[];
};

/** Research & Analysis tools - data/insights gathering */
const RESEARCH_GROUPS: ToolGroup[] = [
  {
    heading: 'Analysis',
    headingKey: 'navGroups.analysis',
    accent: 'text-[#22ff6e]',
    links: [
      {
        to: '/app/analytics',
        label: 'Analytics',
        labelKey: 'navItems.analytics',
        icon: BarChart3,
        desc: 'Score history & trends',
        descKey: 'navItems.analyticsDesc',
        minTier: 'observer',
        color: 'text-[#22ff6e]',
      },
      {
        to: '/app/reports',
        label: 'Reports',
        labelKey: 'navItems.reports',
        icon: FileText,
        desc: 'Saved audit reports',
        descKey: 'navItems.reportsDesc',
        minTier: 'observer',
        color: 'text-[#c8ffd8]',
      },
      {
        to: '/app/ai-site-crawl',
        label: 'Site Crawl',
        labelKey: 'navItems.siteCrawl',
        icon: Layers,
        desc: 'Check every page of a site for AI readiness',
        descKey: 'navItems.siteCrawlDesc',
        minTier: 'alignment',
        color: 'text-[#22ff6e]',
      },
    ],
  },
  {
    heading: 'Research',
    headingKey: 'navGroups.research',
    accent: 'text-emerald-400',
    links: [
      {
        to: '/app/keywords',
        label: 'Evidence Clusters',
        labelKey: 'navItems.evidenceClusters',
        icon: Search,
        desc: 'Gap-led topic clusters',
        descKey: 'navItems.evidenceClustersDesc',
        minTier: 'observer',
        color: 'text-emerald-400',
      },
      {
        to: '/app/niche-discovery',
        label: 'Niche Discovery',
        labelKey: 'navItems.nicheDiscovery',
        icon: Globe,
        desc: 'Top 100 niche rankings',
        descKey: 'navItems.nicheDiscoveryDesc',
        minTier: 'observer',
        color: 'text-emerald-300',
      },
      {
        to: '/app/competitors',
        label: 'Competitors',
        labelKey: 'navItems.competitors',
        icon: CompetitorRadarIcon,
        desc: 'Side by side benchmarks',
        descKey: 'navItems.competitorsDesc',
        minTier: 'alignment',
        color: 'text-emerald-500',
      },
    ],
  },
];

/** AI Intelligence & Technical tools - action/optimization */
const AI_TOOL_GROUPS: ToolGroup[] = [
  {
    heading: 'AI Intelligence',
    headingKey: 'navGroups.aiIntelligence',
    accent: 'text-[#ffb830]',
    links: [
      {
        to: '/app/citations',
        label: 'Citations',
        labelKey: 'navItems.citations',
        icon: Eye,
        desc: 'AI citation tracking',
        descKey: 'navItems.citationsDesc',
        minTier: 'alignment',
        color: 'text-[#ffb830]',
      },
      {
        to: '/app/reverse-engineer',
        label: 'Reverse Engineer',
        labelKey: 'navItems.reverseEngineer',
        icon: AnswerDecompilerIcon,
        desc: 'Deconstruct AI answers',
        descKey: 'navItems.reverseEngineerDesc',
        minTier: 'alignment',
        color: 'text-[#ffd27a]',
      },
      {
        to: '/app/prompt-intelligence',
        label: 'Prompt Intelligence',
        labelKey: 'navItems.promptIntelligence',
        icon: Brain,
        desc: 'AI query pattern analysis',
        descKey: 'navItems.promptIntelligenceDesc',
        minTier: 'alignment',
        color: 'text-[#ffefc5]',
      },
      {
        to: '/app/answer-presence',
        label: 'Answer Presence',
        labelKey: 'navItems.answerPresence',
        icon: Globe,
        desc: 'AI answer inclusion tracking',
        descKey: 'navItems.answerPresenceDesc',
        minTier: 'alignment',
        color: 'text-[#22ff6e]',
      },
      {
        to: '/app/brand-integrity',
        label: 'Brand Check',
        labelKey: 'navItems.brandIntegrity',
        icon: ShieldCheck,
        desc: 'Is what people say about you correct?',
        descKey: 'navItems.brandIntegrityDesc',
        minTier: 'alignment',
        color: 'text-emerald-400',
      },
    ],
  },
  {
    heading: 'Technical',
    headingKey: 'navGroups.technical',
    accent: 'text-amber-400',
    links: [
      {
        to: '/tools/server-headers',
        label: 'Server Headers',
        labelKey: 'navItems.serverHeaders',
        icon: Shield,
        desc: 'HTTP headers, cache, security',
        descKey: 'navItems.serverHeadersDesc',
        minTier: 'observer',
        color: 'text-amber-400',
      },
      {
        to: '/app/score-fix',
        label: 'Score Fix',
        labelKey: 'navItems.scoreFix',
        icon: FlaskConical,
        desc: 'Remediation workflows',
        descKey: 'navItems.scoreFixDesc',
        minTier: 'scorefix',
        color: 'text-amber-500',
      },
    ],
  },
  {
    heading: 'Platform',
    headingKey: 'navGroups.platform',
    accent: 'text-[#c8ffd8]',
    links: [
      {
        to: '/app/mcp',
        label: 'MCP Console',
        labelKey: 'navItems.mcpConsole',
        icon: Cpu,
        desc: 'AI agent tool server',
        descKey: 'navItems.mcpConsoleDesc',
        minTier: 'starter',
        color: 'text-[#c8ffd8]',
      },
      {
        to: '/app/gsc',
        label: 'Search Console',
        labelKey: 'navItems.searchConsole',
        icon: BarChart3,
        desc: 'GSC performance intelligence',
        descKey: 'navItems.searchConsoleDesc',
        minTier: 'alignment',
        color: 'text-emerald-400',
      },
    ],
  },
];

// Flat tool links for path-matching
const RESEARCH_LINKS: ToolLink[] = RESEARCH_GROUPS.flatMap((g) => g.links);
const AI_TOOL_LINKS: ToolLink[] = AI_TOOL_GROUPS.flatMap((g) => g.links);
const ALL_TOOL_LINKS: ToolLink[] = [...RESEARCH_LINKS, ...AI_TOOL_LINKS];

type DocsLink = {
  to: string;
  label: string;
  labelKey?: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
};

type DocsGroup = {
  heading: string;
  links: DocsLink[];
};

const DOCS_GROUPS: DocsGroup[] = [
  {
    heading: 'Learn',
    links: [
      {
        to: '/methodology',
        label: 'Methodology',
        labelKey: 'nav.methodology',
        icon: FlaskConical,
        color: 'text-[#ffd27a]',
      },
      { to: '/determinism', label: 'Determinism', icon: ShieldCheck, color: 'text-amber-300' },
      {
        to: '/api-docs',
        label: 'API Docs',
        labelKey: 'navItems.apiDocs',
        icon: Cpu,
        color: 'text-[#ffb830]',
      },
      {
        to: '/guide',
        label: 'Guide',
        labelKey: 'nav.guide',
        icon: BookOpen,
        color: 'text-[#c8ffd8]',
      },
      {
        to: '/blog',
        label: 'Blog',
        labelKey: 'sidebar.blog',
        icon: FileText,
        color: 'text-[#22ff6e]',
      },
    ],
  },
  {
    heading: 'Resources',
    links: [
      {
        to: '/help',
        label: 'Help Center',
        labelKey: 'navItems.helpCenter',
        icon: HelpCircle,
        color: 'text-emerald-300',
      },
      {
        to: '/changelog',
        label: 'Changelog',
        labelKey: 'navItems.changelog',
        icon: FileText,
        color: 'text-white/70',
      },
      {
        to: '/compliance',
        label: 'Compliance',
        labelKey: 'navItems.complianceSecurity',
        icon: Shield,
        color: 'text-rose-300',
      },
      { to: '/trust', label: 'How we verify results', icon: BadgeCheck, color: 'text-cyan-300' },
      {
        to: '/compare',
        label: 'Compare',
        labelKey: 'navItems.compare',
        icon: BarChart3,
        color: 'text-indigo-300',
      },
    ],
  },
];

// Keep flat list for active-route detection
const DOCS_LINKS: DocsLink[] = DOCS_GROUPS.flatMap((g) => g.links);

type UserMenuLink = {
  to: string;
  label: string;
  labelKey?: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
};

/** Extra links moved into the user menu for discoverability */
const USER_EXTRA_LINKS: UserMenuLink[] = [
  { to: '/about', label: 'About', labelKey: 'nav.about', icon: BookOpen, color: 'text-[#c8ffd8]' },
  { to: '/trust', label: 'How we verify results', icon: ShieldCheck, color: 'text-cyan-300' },
  {
    to: '/support',
    label: 'Support',
    labelKey: 'navItems.support',
    icon: Users,
    color: 'text-[#22ff6e]',
  },
  {
    to: '/integrations',
    label: 'Integrations',
    labelKey: 'sidebar.integrations',
    icon: Target,
    color: 'text-[#ffb830]',
  },
];

/* ── Compact workspace switcher ──────────────── */
function WorkspaceSwitcher() {
  const { workspaces, activeWorkspaceId, setActiveWorkspaceId } = useWorkspaceStore();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  if (!isAuthenticated || workspaces.length <= 1) return null;

  const active = workspaces.find((w) => w.workspaceId === activeWorkspaceId) || workspaces[0];

  return (
    <div className="relative hidden md:block" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 social-pill bg-[rgba(17,24,20,0.82)] hover:bg-[rgba(21,29,24,0.96)] transition-colors text-xs"
        title="Switch workspace"
        aria-label="Switch workspace"
        aria-expanded={open ? 'true' : 'false'}
      >
        <Layers className="w-3.5 h-3.5 text-[#22ff6e]/70" />
        <span className="text-[color:var(--text-dim)] truncate max-w-[100px]">
          {active?.workspaceName || 'Workspace'}
        </span>
        <ChevronDown
          className={`w-3 h-3 text-[color:var(--text-muted)] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="absolute right-0 mt-1.5 w-56 bg-[rgba(13,18,16,0.98)] border border-[color:var(--border)] rounded-xl shadow-2xl shadow-black/40 overflow-hidden z-[200]">
          <p className="px-3 pt-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-[color:var(--text-muted)]">
            Workspaces
          </p>
          {workspaces.map((w) => (
            <button
              key={w.workspaceId}
              onClick={() => {
                setActiveWorkspaceId(w.workspaceId);
                setOpen(false);
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 text-sm transition-colors ${
                w.workspaceId === activeWorkspaceId
                  ? 'text-[#dfffe9] bg-[#22ff6e]/10'
                  : 'text-[color:var(--text-dim)] hover:text-[color:var(--text)] hover:bg-[rgba(17,24,20,0.92)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="truncate">{w.workspaceName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TopNav() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const setTheme = useSettingsStore((s) => s.setTheme);
  const resolvedTheme = useResolvedTheme();
  const { user, token, isAuthenticated, logout } = useAuthStore();
  const featureStatusEnabled = location.pathname.startsWith('/app');
  const { status: featureStatus } = useFeatureStatus({ enabled: featureStatusEnabled });
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [researchOpen, setResearchOpen] = useState(false);
  const [aiToolsOpen, setAiToolsOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [mobileResearchOpen, setMobileResearchOpen] = useState(false);
  const [mobileAiToolsOpen, setMobileAiToolsOpen] = useState(false);
  const [mobileDocsOpen, setMobileDocsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const researchRef = useRef<HTMLDivElement>(null);
  const aiToolsRef = useRef<HTMLDivElement>(null);
  const docsRef = useRef<HTMLDivElement>(null);
  const researchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const aiToolsTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const docsTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const {
    notifications,
    unreadCount: unreadNotifications,
    markRead: markNotificationRead,
    markAllRead: markAllNotificationsRead,
    dismissAll: dismissAllNotifications,
  } = useNotifications();

  // Close user dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as globalThis.Node))
        setMenuOpen(false);
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(e.target as globalThis.Node)
      )
        setNotificationsOpen(false);
      if (researchRef.current && !researchRef.current.contains(e.target as globalThis.Node))
        setResearchOpen(false);
      if (aiToolsRef.current && !aiToolsRef.current.contains(e.target as globalThis.Node))
        setAiToolsOpen(false);
      if (docsRef.current && !docsRef.current.contains(e.target as globalThis.Node))
        setDocsOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Close menus on route change
  useEffect(() => {
    setMobileOpen(false);
    setResearchOpen(false);
    setAiToolsOpen(false);
    setDocsOpen(false);
    setMenuOpen(false);
    setMobileResearchOpen(false);
    setMobileAiToolsOpen(false);
    setMobileDocsOpen(false);
    setNotificationsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) {
      document.body.style.overflow = '';
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  const avatarUrl = getDisplayAvatarUrl(user);
  const initials = getIdentityInitials(user);
  const hasSession = isAuthenticated || !!token;
  const tierKey = uiTierFromCanonical(user?.tier || 'observer');
  const tierLimits = getClientTierLimits(tierKey);
  const monthlyScanTotal = Number(
    featureStatus?.usage?.monthlyLimit ?? tierLimits.auditsPerMonth ?? 0
  );
  const scansUsed = Math.max(0, Number(featureStatus?.usage?.usedThisMonth ?? 0));
  const scansRemaining = Math.max(
    0,
    Number(featureStatus?.usage?.remainingThisMonth ?? monthlyScanTotal)
  );
  const usagePercent =
    monthlyScanTotal > 0 ? Math.min(100, Math.round((scansUsed / monthlyScanTotal) * 100)) : 0;
  const packCreditsBalance = Math.max(0, Number(featureStatus?.credits?.packCreditsRemaining ?? 0));
  const referralCreditsTotal = Math.max(
    0,
    Number(featureStatus?.credits?.referralCreditsEarnedTotal ?? 0)
  );
  const formatCreditBalance = (value: number) =>
    Number.isInteger(value) ? String(value) : value.toFixed(2);
  const packCreditsLabel = formatCreditBalance(packCreditsBalance);

  const tierTheme = {
    observer: {
      label: 'Observer',
      className:
        'bg-[linear-gradient(135deg,rgba(17,24,20,0.96),rgba(13,18,16,0.98))] border border-[color:var(--border)] text-[color:var(--text)]',
      navActive: 'bg-[#22ff6e]/12 border border-[#22ff6e]/35 text-[#dfffe9]',
      navHover: 'hover:bg-[#22ff6e]/8 hover:text-[#dfffe9]',
      menuBorder: 'border-[#2d4038]',
      mobileMenuBorder: 'border-[#22ff6e]/45',
      tierImage: '/observer.png',
    },
    starter: {
      label: 'Starter',
      className:
        'bg-[linear-gradient(135deg,rgba(34,255,110,0.14),rgba(255,184,48,0.08))] border border-[#22ff6e]/20 text-[#f0ffed]',
      navActive: 'bg-[#22ff6e]/12 border border-[#22ff6e]/35 text-[#dfffe9]',
      navHover: 'hover:bg-[#22ff6e]/8 hover:text-[#dfffe9]',
      menuBorder: 'border-[#2d4038]',
      mobileMenuBorder: 'border-[#22ff6e]/45',
      tierImage: null,
    },
    alignment: {
      label: 'Alignment',
      className:
        'bg-[linear-gradient(135deg,rgba(255,184,48,0.18),rgba(34,255,110,0.12))] border border-[#ffb830]/25 text-[#f5ffef]',
      navActive: 'bg-[#ffb830]/14 border border-[#ffb830]/35 text-[#ffe0a3]',
      navHover: 'hover:bg-[#ffb830]/10 hover:text-[#ffe0a3]',
      menuBorder: 'border-[#2d4038]',
      mobileMenuBorder: 'border-[#ffb830]/45',
      tierImage: null,
    },
    signal: {
      label: 'Signal',
      className:
        'bg-[linear-gradient(135deg,rgba(34,255,110,0.18),rgba(13,107,47,0.34))] border border-[#22ff6e]/25 text-[#e8f0ea]',
      navActive: 'bg-[#22ff6e]/12 border border-[#22ff6e]/35 text-[#dfffe9]',
      navHover: 'hover:bg-[#22ff6e]/8 hover:text-[#dfffe9]',
      menuBorder: 'border-[#2d4038]',
      mobileMenuBorder: 'border-[#22ff6e]/45',
      tierImage: '/signal.png',
    },
    agency: {
      label: 'Agency',
      className:
        'bg-[linear-gradient(135deg,rgba(236,72,153,0.18),rgba(168,85,247,0.18))] border border-[#ec4899]/25 text-[#fff0f8]',
      navActive: 'bg-[#ec4899]/14 border border-[#ec4899]/35 text-[#ffd3ea]',
      navHover: 'hover:bg-[#ec4899]/10 hover:text-[#ffd3ea]',
      menuBorder: 'border-[#4a2540]',
      mobileMenuBorder: 'border-[#ec4899]/45',
      tierImage: null,
    },
    scorefix: {
      label: 'Score Fix',
      className:
        'bg-[linear-gradient(135deg,rgba(255,184,48,0.18),rgba(255,87,87,0.16))] border border-[#ffb830]/25 text-[#fff6dc]',
      navActive: 'bg-[#ffb830]/14 border border-[#ffb830]/35 text-[#ffe0a3]',
      navHover: 'hover:bg-[#ffb830]/10 hover:text-[#ffe0a3]',
      menuBorder: 'border-[#2d4038]',
      mobileMenuBorder: 'border-[#ffb830]/45',
      tierImage: '/scorefix.png',
    },
  }[tierKey];

  const navActiveClass = `${tierTheme.navActive}`;
  const navInactiveClass = `text-[color:var(--text-dim)] ${tierTheme.navHover}`;
  const menuPanelClass = `bg-[rgba(13,18,16,0.98)] border ${tierTheme.menuBorder} rounded-xl shadow-2xl shadow-black/25 overflow-hidden`;
  const dropdownScrollClass =
    'max-h-[min(70vh,calc(100vh-5.5rem))] overflow-y-auto overscroll-contain';

  const isToolLocked = useCallback(
    (link: ToolLink) => !meetsMinimumTier(tierKey, link.minTier),
    [tierKey]
  );

  // Check if current page is under a menu
  const isResearchActive = RESEARCH_LINKS.some((t) => location.pathname === t.to);
  const isAiToolActive = AI_TOOL_LINKS.some((t) => location.pathname === t.to);
  const isDocsActive = DOCS_LINKS.some((l) => location.pathname === l.to);

  const localize = useCallback(
    (key: string | undefined, fallback: string) => (key ? t(key, fallback) : fallback),
    [t]
  );

  const localizedResearchGroups = useMemo(
    () =>
      RESEARCH_GROUPS.map((group) => ({
        ...group,
        heading: localize(group.headingKey, group.heading),
        links: group.links.map((link) => ({
          ...link,
          label: localize(link.labelKey, link.label),
          desc: localize(link.descKey, link.desc),
        })),
      })),
    [localize]
  );

  const localizedAiToolGroups = useMemo(
    () =>
      AI_TOOL_GROUPS.map((group) => ({
        ...group,
        heading: localize(group.headingKey, group.heading),
        links: group.links.map((link) => ({
          ...link,
          label: localize(link.labelKey, link.label),
          desc: localize(link.descKey, link.desc),
        })),
      })),
    [localize]
  );

  const localizedUserExtraLinks = useMemo(
    () =>
      USER_EXTRA_LINKS.map((link) => ({
        ...link,
        label: localize(link.labelKey, link.label),
      })),
    [localize]
  );

  // Hover-intent handlers for desktop menus
  // Ensure only one desktop dropdown is open at a time to avoid overlap
  const openResearch = useCallback(() => {
    clearTimeout(researchTimeout.current);
    setResearchOpen(true);
    setAiToolsOpen(false);
    setDocsOpen(false);
    setMenuOpen(false);
  }, []);
  const closeResearch = useCallback(() => {
    researchTimeout.current = setTimeout(() => setResearchOpen(false), 150);
  }, []);
  const openAiTools = useCallback(() => {
    clearTimeout(aiToolsTimeout.current);
    setAiToolsOpen(true);
    setResearchOpen(false);
    setDocsOpen(false);
    setMenuOpen(false);
  }, []);
  const closeAiTools = useCallback(() => {
    aiToolsTimeout.current = setTimeout(() => setAiToolsOpen(false), 150);
  }, []);
  const openDocs = useCallback(() => {
    clearTimeout(docsTimeout.current);
    setDocsOpen(true);
    setResearchOpen(false);
    setAiToolsOpen(false);
    setMenuOpen(false);
  }, []);
  const closeDocs = useCallback(() => {
    docsTimeout.current = setTimeout(() => setDocsOpen(false), 150);
  }, []);

  const toggleTheme = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  // Signed-out visitors get the same menu as the homepage header, so the site
  // doesn't switch menus between the homepage and every other page.
  const publicNavLinks = [
    { to: '/methodology', label: t('nav.methodology', 'Methodology') },
    { to: '/guide', label: t('nav.guide', 'Guide') },
    { to: '/pricing', label: t('nav.publicPricing', 'Pricing') },
    { to: '/compare', label: t('nav.compare', 'Compare') },
    { to: '/blog', label: t('nav.blog', 'Blog') },
    { to: '/faq', label: t('nav.faq', 'FAQ') },
    { to: '/api-docs', label: t('nav.api', 'API') },
  ];
  const isPublicLinkActive = (to: string) =>
    location.pathname === to || location.pathname.startsWith(`${to}/`);
  // Signed-out menu has 7 short links, so it fits inline from lg; the app menu needs xl.
  const menuHiddenClass = hasSession ? 'xl:hidden' : 'lg:hidden';

  return (
    <nav
      aria-label="Main navigation"
      className="sticky top-0 z-[90] border-b border-[color:var(--border)] bg-[linear-gradient(180deg,rgba(13,18,16,0.97),rgba(10,14,12,0.93))] backdrop-blur-md overflow-visible shadow-[0_1px_0_0_rgba(34,255,110,0.07),inset_0_1px_0_0_rgba(34,255,110,0.05)]"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-nowrap items-center justify-between gap-2 px-3 py-2.5 max-[390px]:gap-1.5 max-[390px]:px-2.5 max-[390px]:py-2 sm:px-5 sm:py-3 lg:px-7 lg:py-4">
        <div className="flex min-w-0 items-center gap-2 shrink-0">
          {/* Logo + Beta badge */}
          <Link
            to="/"
            className="group relative flex h-10 min-w-0 max-w-[210px] shrink-0 items-center py-0 sm:h-12 sm:max-w-[270px] lg:h-14 lg:max-w-[340px]"
            aria-label="AiVIS Cite Ledger home"
          >
            <span className="pointer-events-none absolute -inset-1.5 rounded-lg opacity-0 transition-opacity duration-300 group-hover:opacity-100 bg-[radial-gradient(ellipse_60%_80%_at_30%_50%,rgba(34,255,110,0.09)_0%,transparent_70%)]" />
            <img
              src={LOGO_URL}
              alt={BRAND_LOCKUP_ALT}
              width={720}
              height={308}
              className="relative h-10 w-auto max-w-full shrink-0 rounded-md object-contain object-left max-[390px]:h-9 sm:h-12 lg:h-14"
            />
            <span className="absolute -bottom-1 right-0 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-widest bg-[#22ff6e]/10 text-[#22ff6e] border border-[#22ff6e]/20 leading-none pointer-events-none">
              Beta
            </span>
          </Link>

          {/* System Status removed from top nav to free space; available in footer */}
        </div>

        {/* Center nav - desktop, signed out: same links as the homepage header */}
        {!hasSession && (
          <div className="hidden lg:flex flex-1 min-w-0 items-center justify-center px-2">
            <div className="flex min-w-0 items-center gap-1 text-sm font-medium whitespace-nowrap">
              {publicNavLinks.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`shrink-0 px-2 py-1.5 rounded-lg transition-colors ${
                    isPublicLinkActive(link.to) ? navActiveClass : navInactiveClass
                  }`}
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Center nav - desktop, signed in */}
        {hasSession && (
          <div className="hidden xl:flex flex-1 min-w-0 items-center justify-center px-2 xl:px-4">
            <div className="flex min-w-0 max-w-full items-center gap-3 2xl:gap-4 text-sm font-medium overflow-visible sm:whitespace-nowrap">
              {/* Home */}
              <Link
                to="/"
                className={`shrink-0 px-2 2xl:px-2.5 py-1.5 rounded-lg transition-colors ${
                  location.pathname === '/' ? navActiveClass : navInactiveClass
                }`}
              >
                {t('nav.home')}
              </Link>

              {/* Research cascade */}
              <div
                ref={researchRef}
                className="relative shrink-0"
                onMouseEnter={openResearch}
                onMouseLeave={closeResearch}
              >
                <button
                  type="button"
                  onClick={openResearch}
                  className={`flex items-center gap-1 px-2 2xl:px-2.5 py-1.5 rounded-lg whitespace-nowrap transition-colors ${isResearchActive ? navActiveClass : navInactiveClass}`}
                  aria-expanded={researchOpen ? 'true' : 'false'}
                  aria-haspopup="menu"
                >
                  {t('nav.research')}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${researchOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {researchOpen && (
                  <AnimatePresence>
                    <motion.div
                      role="menu"
                      aria-hidden={researchOpen ? false : true}
                      initial={{ opacity: 0, y: -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      className={`absolute left-0 top-full pt-1.5 z-[200] origin-top`}
                    >
                      <div className={`w-72 ${menuPanelClass}`}>
                        <div className={`p-1.5 ${dropdownScrollClass}`}>
                          {localizedResearchGroups.map((group, gi) => (
                            <div key={group.heading}>
                              {gi > 0 && <div className="mx-3 my-1 border-t border-white/5" />}
                              <p
                                className={`px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider ${group.accent}`}
                              >
                                {group.heading}
                              </p>
                              {group.links.map((link) => {
                                const Icon = link.icon;
                                const isGated = isToolLocked(link);
                                const isActive = location.pathname === link.to;
                                return (
                                  <Link
                                    key={link.to}
                                    to={link.to}
                                    className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${isActive && !isGated ? navActiveClass : isGated ? 'text-white/45 hover:text-white/70 hover:bg-charcoal-light' : 'text-white/75 hover:text-white hover:bg-charcoal-light'}`}
                                    title={isGated ? `${link.label}: Upgrade required` : undefined}
                                  >
                                    <div
                                      className={`p-1.5 social-icon-chip transition-colors ${isActive && !isGated ? 'bg-charcoal text-white' : isGated ? 'bg-charcoal-light text-white/45' : `bg-charcoal-light ${link.color} group-hover:bg-charcoal group-hover:text-white`}`}
                                    >
                                      <Icon className="w-8 h-8" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-sm font-medium text-inherit">
                                          {link.label}
                                        </span>
                                        {isGated && (
                                          <span className="inline-flex items-center rounded-full border border-amber-300/35 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-amber-200">
                                            Locked
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-white/50 leading-tight">
                                        {link.desc}
                                      </p>
                                    </div>
                                  </Link>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                )}
              </div>

              {/* AI Tools cascade */}
              <div
                ref={aiToolsRef}
                className="relative shrink-0"
                onMouseEnter={openAiTools}
                onMouseLeave={closeAiTools}
              >
                <button
                  type="button"
                  onClick={openAiTools}
                  className={`flex items-center gap-1 px-2 2xl:px-2.5 py-1.5 rounded-lg whitespace-nowrap transition-colors ${isAiToolActive ? navActiveClass : navInactiveClass}`}
                  aria-expanded={aiToolsOpen ? 'true' : 'false'}
                  aria-haspopup="menu"
                >
                  {t('nav.aiTools')}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${aiToolsOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {aiToolsOpen && (
                  <AnimatePresence>
                    <motion.div
                      role="menu"
                      aria-hidden={aiToolsOpen ? false : true}
                      initial={{ opacity: 0, y: -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      className={`absolute left-0 top-full pt-1.5 z-[200] origin-top`}
                    >
                      <div className={`w-72 ${menuPanelClass}`}>
                        <div className={`p-1.5 ${dropdownScrollClass}`}>
                          {localizedAiToolGroups.map((group, gi) => (
                            <div key={group.heading}>
                              {gi > 0 && <div className="mx-3 my-1 border-t border-white/5" />}
                              <p
                                className={`px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider ${group.accent}`}
                              >
                                {group.heading}
                              </p>
                              {group.links.map((link) => {
                                const Icon = link.icon;
                                const isGated = isToolLocked(link);
                                const isActive = location.pathname === link.to;
                                return (
                                  <Link
                                    key={link.to}
                                    to={link.to}
                                    className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${isActive && !isGated ? navActiveClass : isGated ? 'text-white/45 hover:text-white/70 hover:bg-charcoal-light' : 'text-white/75 hover:text-white hover:bg-charcoal-light'}`}
                                    title={isGated ? `${link.label}: Upgrade required` : undefined}
                                  >
                                    <div
                                      className={`p-1.5 social-icon-chip transition-colors ${isActive && !isGated ? 'bg-charcoal text-white' : isGated ? 'bg-charcoal-light text-white/45' : `bg-charcoal-light ${link.color} group-hover:bg-charcoal group-hover:text-white`}`}
                                    >
                                      <Icon className="w-8 h-8" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-sm font-medium text-inherit">
                                          {link.label}
                                        </span>
                                        {isGated && (
                                          <span className="inline-flex items-center rounded-full border border-amber-300/35 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-amber-200">
                                            Locked
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-white/50 leading-tight">
                                        {link.desc}
                                      </p>
                                    </div>
                                  </Link>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                )}
              </div>

              {/* Docs cascade */}
              <div
                ref={docsRef}
                className="relative shrink-0"
                onMouseEnter={openDocs}
                onMouseLeave={closeDocs}
              >
                <button
                  type="button"
                  onClick={openDocs}
                  className={`flex items-center gap-1 px-2 2xl:px-2.5 py-1.5 rounded-lg whitespace-nowrap transition-colors ${isDocsActive ? navActiveClass : navInactiveClass}`}
                  aria-expanded={docsOpen ? 'true' : 'false'}
                  aria-haspopup="menu"
                >
                  {t('nav.docs')}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${docsOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {docsOpen && (
                  <AnimatePresence>
                    <motion.div
                      role="menu"
                      aria-hidden={docsOpen ? false : true}
                      initial={{ opacity: 0, y: -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      className={`absolute right-0 top-full pt-1.5 z-[200] origin-top`}
                    >
                      <div className={`w-64 ${menuPanelClass}`}>
                        <div className="p-1.5">
                          {DOCS_GROUPS.map((group, gi) => (
                            <div key={group.heading}>
                              {gi > 0 && <div className="mx-3 my-1 border-t border-white/5" />}
                              <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-white/35">
                                {group.heading}
                              </p>
                              {group.links.map((link) => {
                                const Icon = link.icon;
                                const isActive = location.pathname === link.to;
                                return (
                                  <Link
                                    key={link.to}
                                    to={link.to}
                                    className={`group flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${isActive ? navActiveClass : 'text-white/75 hover:text-white hover:bg-charcoal-light'}`}
                                  >
                                    <Icon
                                      className={`w-4 h-4 flex-shrink-0 ${isActive ? 'text-white' : link.color}`}
                                    />
                                    {link.label}
                                  </Link>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                )}
              </div>

              {/* Free Tools moved to footer only (removed from top nav to reduce header crowding) */}

              <Link
                to="/pricing"
                className={`shrink-0 px-2 2xl:px-2.5 py-1.5 rounded-lg whitespace-nowrap transition-colors ${location.pathname === '/pricing' ? navActiveClass : navInactiveClass}`}
              >
                {t('nav.pricing')}
              </Link>
            </div>
          </div>
        )}

        {/* Right side */}
        <div className="flex min-w-0 items-center gap-1.5 max-[390px]:gap-1 xl:gap-2">
          {hasSession && (
            <div
              className="md:hidden px-2 py-1 rounded-md border border-white/10 bg-charcoal-light/60"
              title="Current audit credit balance"
              aria-label={`Credit balance ${packCreditsLabel}`}
            >
              <span className="text-[10px] text-amber-300 font-medium">Bal {packCreditsLabel}</span>
            </div>
          )}

          {hasSession && tierTheme && (
            <div className="hidden xl:flex items-center gap-1.5 pl-1.5">
              <Link
                to="/app/billing"
                className={`relative inline-flex items-center gap-1.5 px-2.5 pr-3.5 py-1.5 rounded-lg text-[10px] font-semibold tracking-wide uppercase whitespace-nowrap transition-colors hover:opacity-90 ${tierTheme.className}`}
                title={`Current tier: ${tierTheme.label}`}
              >
                {tierTheme.tierImage && (
                  <img
                    src={tierTheme.tierImage}
                    alt={`${tierTheme.label} tier`}
                    className="w-4 h-4 rounded-full object-cover ring-1 ring-white/20"
                    loading="lazy"
                  />
                )}
                {tierTheme.label}
                <span className="absolute -top-1 -right-1 px-1.5 py-0.5 border border-white/20 bg-charcoal text-[8px] leading-none tracking-[0.12em] text-white/80 rounded-sm rotate-[-10deg] [clip-path:polygon(0_0,88%_0,100%_50%,88%_100%,0_100%)] shadow-sm shadow-black/30">
                  TIER
                </span>
              </Link>

              <div
                className="hidden 2xl:flex h-7 px-2.5 rounded-lg border border-white/12 bg-charcoal-light/50 items-center gap-2 min-w-[5rem]"
                title={`${scansUsed}/${monthlyScanTotal} audits used`}
                aria-label={`${scansRemaining} scans remaining`}
              >
                <div className="w-9 h-1.5 rounded-full bg-charcoal overflow-hidden flex-shrink-0">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-white/50 via-white/65 to-white/80"
                    style={{ width: `${usagePercent}%` }}
                  />
                </div>
                <span className="text-[10px] font-medium text-white/60 whitespace-nowrap leading-none">
                  {scansRemaining} left
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="hidden sm:inline-flex p-2 rounded-lg border border-[color:var(--border)] bg-[rgba(17,24,20,0.82)] text-[color:var(--text-dim)] hover:text-[color:var(--text)] hover:bg-[rgba(21,29,24,0.96)] transition-colors"
            title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Language switcher — always visible, any auth state, any breakpoint */}
          <LanguageSwitcher />

          {/* Mobile hamburger */}
          <button
            type="button"
            onClick={() => {
              const next = !mobileOpen;
              setMobileOpen(next);
              if (!next) {
                setMobileResearchOpen(false);
                setMobileAiToolsOpen(false);
                setMobileDocsOpen(false);
              }
            }}
            className={`${menuHiddenClass} p-2 text-white/65 hover:text-white transition-colors`}
            aria-label="Toggle menu"
            aria-expanded={mobileOpen ? 'true' : 'false'}
            aria-controls="mobile-nav-menu"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {mobileOpen ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16"
                />
              )}
            </svg>
          </button>

          {hasSession ? (
            <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
              <div className="hidden sm:block">
                <WhatsNewPanel />
              </div>
              <div className="relative" ref={notificationsRef}>
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((prev) => !prev)}
                  className="relative p-2 rounded-lg border border-[color:var(--border)] bg-[rgba(17,24,20,0.82)] text-[color:var(--text-dim)] hover:text-[color:var(--text)] hover:bg-[rgba(21,29,24,0.96)] transition-colors"
                  aria-label="Notifications"
                  title={
                    unreadNotifications > 0
                      ? `${unreadNotifications} unread notifications`
                      : 'Notifications'
                  }
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-cyan-500 text-[10px] font-semibold text-black flex items-center justify-center">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </span>
                  )}
                </button>

                {notificationsOpen && (
                  <div className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-1rem))] bg-[#323a4c] border border-white/10 rounded-xl shadow-xl shadow-black/30 overflow-hidden z-[220]">
                    <div className="px-3 py-2.5 border-b border-white/10 bg-charcoal-light/30 flex items-center justify-between">
                      <p className="text-sm font-medium text-white">Notifications</p>
                      <div className="flex items-center gap-2">
                        {notifications.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              dismissAllNotifications();
                            }}
                            className="text-[11px] text-white/50 hover:text-white/80"
                          >
                            Clear all
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void markAllNotificationsRead();
                          }}
                          className="text-[11px] text-cyan-200 hover:text-cyan-100"
                        >
                          Mark all read
                        </button>
                      </div>
                    </div>
                    <div className="max-h-80 overflow-y-auto p-1.5">
                      {notifications.length === 0 ? (
                        <p className="px-3 py-5 text-sm text-white/60">No notifications yet.</p>
                      ) : (
                        notifications.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              void markNotificationRead(item.id);
                              const dest = getNotificationDestination(item);
                              if (dest) {
                                setNotificationsOpen(false);
                                navigate(dest);
                              }
                            }}
                            className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                              item.is_read
                                ? 'text-white/65 hover:bg-charcoal-light'
                                : 'text-white bg-charcoal/70 hover:bg-charcoal'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] font-semibold truncate">
                                {item.title}
                              </span>
                              <span className="text-[10px] text-white/45 shrink-0">
                                {item.scope === 'platform' ? 'Platform' : 'Account'}
                              </span>
                            </div>
                            <p className="text-[11px] text-white/70 mt-0.5">{item.message}</p>
                          </button>
                        ))
                      )}
                    </div>
                    <div className="px-2 pb-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNotificationsOpen(false);
                          navigate('/app/notifications');
                        }}
                        className="w-full text-center text-xs px-3 py-2 rounded-lg border border-white/10 bg-charcoal-light text-cyan-200 hover:text-cyan-100"
                      >
                        View all notifications
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Workspace switcher - compact */}
              <WorkspaceSwitcher />

              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  aria-label="User menu"
                  aria-expanded={menuOpen ? 'true' : 'false'}
                  aria-haspopup="menu"
                  onClick={() => setMenuOpen(!menuOpen)}
                  className="flex items-center gap-2 p-1 pr-3 social-pill bg-[rgba(17,24,20,0.82)] hover:bg-[rgba(21,29,24,0.96)] transition-colors"
                >
                  <div className="w-7 h-7 social-icon-chip bg-gradient-to-br from-white/28 to-white/14 flex items-center justify-center">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt="User avatar"
                        className="h-full w-full rounded-full object-cover"
                      />
                    ) : (
                      <span className="text-[10px] font-bold text-white">{initials}</span>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-white/65 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                <AnimatePresence>
                  {menuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.96 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      className="absolute right-0 mt-2 w-64 bg-gradient-to-b from-[#2d3548] to-[#272f3e] border border-white/12 rounded-xl shadow-2xl shadow-black/40 overflow-hidden z-[200]"
                    >
                      {/* Identity header */}
                      <div className="px-4 py-3 border-b border-white/10 bg-gradient-to-r from-charcoal-light/50 to-charcoal-deep/60">
                        <p className="text-sm font-semibold text-white truncate">
                          {user?.email || 'Signed in'}
                        </p>
                        <p className="text-xs text-cyan-300/80 capitalize font-medium mt-0.5">
                          {user?.tier || 'Observer'} Plan
                        </p>
                        <div className="flex items-center gap-2 mt-1.5">
                          <span className="text-[10px] text-violet-300">
                            Referral +{referralCreditsTotal}
                          </span>
                          <span className="text-[10px] text-white/40">•</span>
                          <span className="text-[10px] text-amber-300">
                            Balance {packCreditsLabel}
                          </span>
                        </div>
                      </div>
                      {/* Account section */}
                      <div className="p-1.5">
                        <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-white/35">
                          Account
                        </p>
                        <button
                          onClick={() => {
                            setMenuOpen(false);
                            navigate('/app/profile');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-white/80 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                        >
                          <User className="w-4 h-4 text-cyan-400" /> Profile
                        </button>
                        <button
                          onClick={() => {
                            setMenuOpen(false);
                            navigate('/app/settings');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-white/80 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                        >
                          <Settings className="w-4 h-4 text-amber-400" /> Settings
                        </button>
                        <button
                          onClick={() => {
                            setMenuOpen(false);
                            navigate('/app/billing');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-white/80 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                        >
                          <CreditCard className="w-4 h-4 text-emerald-400" /> Billing
                        </button>
                        <button
                          onClick={() => {
                            setMenuOpen(false);
                            navigate('/app/referrals');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-white/80 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                        >
                          <Gift className="w-4 h-4 text-violet-400" /> Referrals
                        </button>
                      </div>
                      {/* Platform section */}
                      <div className="p-1.5 border-t border-white/8">
                        <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-white/35">
                          Platform
                        </p>
                        {localizedUserExtraLinks.map((link) => {
                          const Icon = link.icon;
                          return (
                            <button
                              key={link.to}
                              onClick={() => {
                                setMenuOpen(false);
                                navigate(link.to);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-white/80 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                            >
                              <Icon className={`w-4 h-4 ${link.color}`} /> {link.label}
                            </button>
                          );
                        })}
                      </div>
                      {/* Team / Workspace */}
                      <div className="p-1.5 border-t border-white/8">
                        <button
                          onClick={() => {
                            setMenuOpen(false);
                            navigate('/app/team');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-white/80 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                        >
                          <Users className="w-4 h-4 text-cyan-400" /> Team &amp; Workspaces
                        </button>
                      </div>
                      {/* Admin section - role-gated */}
                      {String(user?.role || '').toLowerCase() === 'admin' && (
                        <div className="p-1.5 border-t border-white/10">
                          <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-white/35">
                            Admin
                          </p>
                          <button
                            onClick={() => {
                              setMenuOpen(false);
                              navigate('/app/admin');
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-white/80 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                          >
                            <Shield className="w-4 h-4 text-rose-400" /> Admin Portal
                          </button>
                        </div>
                      )}
                      {/* Sign out */}
                      <div className="p-1.5 border-t border-white/10">
                        <button
                          onClick={() => {
                            logout();
                            setMenuOpen(false);
                            navigate('/auth?mode=signin');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-red-300/80 hover:text-red-200 hover:bg-red-500/10 rounded-lg transition-colors"
                        >
                          <LogOut className="w-4 h-4" /> {t('nav.signOut')}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          ) : (
            <>
              <div className="hidden sm:block">
                <WhatsNewPanel />
              </div>
              <Link
                to="/auth?mode=signin"
                className="hidden sm:inline-flex text-sm text-white/60 dark:text-white/75 hover:text-white dark:hover:text-white transition-colors font-medium"
              >
                {t('nav.logIn')}
              </Link>
              <Link
                to="/auth?mode=signup"
                className="cta-border-highlight text-xs sm:text-sm px-3 sm:px-4 py-2 rounded-2xl bg-orange-400 text-slate-950 font-semibold hover:bg-orange-300 transition whitespace-nowrap max-[390px]:px-2.5 max-[390px]:text-[11px]"
              >
                {t('nav.checkAiPresence', 'Run Free Audit')}
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div
          id="mobile-nav-menu"
          className={`${menuHiddenClass} border-t border-white/12 dark:border-white/10 bg-charcoal-deep dark:bg-charcoal-solid max-h-[calc(100vh-4.25rem)] overflow-y-auto overscroll-contain pb-[max(0.5rem,env(safe-area-inset-bottom))]`}
        >
          <div className="px-4 py-3 space-y-1">
            {hasSession && tierTheme && (
              <div className="px-3 pb-2">
                <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  <Link
                    to="/app/billing"
                    onClick={() => setMobileOpen(false)}
                    className={`relative inline-flex items-center gap-1.5 px-2.5 pr-4 py-1.5 rounded-lg text-[10px] font-semibold tracking-wide uppercase ${tierTheme.className}`}
                  >
                    {tierTheme.tierImage && (
                      <img
                        src={tierTheme.tierImage}
                        alt={`${tierTheme.label} tier`}
                        className="w-4 h-4 rounded-full object-cover ring-1 ring-white/20"
                        loading="lazy"
                      />
                    )}
                    {tierTheme.label}
                    <span className="absolute -top-1 -right-1 px-1.5 py-0.5 border border-white/20 bg-charcoal text-[8px] leading-none tracking-[0.12em] text-white/80 rounded-sm rotate-[-10deg] [clip-path:polygon(0_0,88%_0,100%_50%,88%_100%,0_100%)] shadow-sm shadow-black/30">
                      TIER
                    </span>
                  </Link>
                  <div
                    className="text-xs sm:text-sm px-3 sm:px-4 py-2 rounded-2xl bg-orange-400 text-slate-950 font-semibold hover:bg-orange-300 transition whitespace-nowrap"
                    title={`${scansUsed}/${monthlyScanTotal} audits used • ${scansRemaining} remaining`}
                    aria-label={`Usage ${usagePercent}% this month`}
                  >
                    <div className="w-full h-1.5 rounded-full bg-charcoal overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-white/50 via-white/65 to-white/80"
                        style={{ width: `${usagePercent}%` }}
                      />
                    </div>
                  </div>
                </div>
                <p
                  className="text-[11px] mt-1"
                  title="Referral audit credits and current credit balance"
                >
                  <span className="text-violet-300">Referral +{referralCreditsTotal}</span>
                  <span className="text-white/40"> • </span>
                  <span className="text-amber-300">Balance {packCreditsLabel}</span>
                </p>
              </div>
            )}

            {/* Home */}
            <Link
              to="/"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors ${
                location.pathname === '/' ? navActiveClass : navInactiveClass
              }`}
            >
              {t('nav.home')}
            </Link>

            {/* System Status removed from mobile menu — link retained in footer only */}

            {/* Signed out: same links as the homepage header */}
            {!hasSession &&
              publicNavLinks.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors ${
                    isPublicLinkActive(link.to) ? navActiveClass : navInactiveClass
                  }`}
                >
                  {link.label}
                </Link>
              ))}

            {hasSession && (
              <>
                {/* Research - collapsible group */}
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!mobileResearchOpen) {
                        setMobileResearchOpen(true);
                        setMobileAiToolsOpen(false);
                        setMobileDocsOpen(false);
                      } else setMobileResearchOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg border transition-colors ${
                      mobileResearchOpen || isResearchActive
                        ? navActiveClass
                        : `text-[color:var(--text)] bg-[rgba(17,24,20,0.82)] ${tierTheme.menuBorder} hover:text-[color:var(--text)] ${tierTheme.navHover}`
                    }`}
                    aria-expanded={mobileResearchOpen ? 'true' : 'false'}
                  >
                    <span className="font-semibold tracking-wide">{t('nav.research')}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-white/85 transition-transform duration-200 ${mobileResearchOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {mobileResearchOpen && (
                    <div
                      className={`mt-2 ml-3 pl-3 border-l-2 ${tierTheme.mobileMenuBorder} space-y-1`}
                    >
                      {localizedResearchGroups.map((group) => (
                        <div key={group.heading}>
                          <p
                            className={`px-3 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider ${group.accent}`}
                          >
                            {group.heading}
                          </p>
                          {group.links.map((link) => {
                            const Icon = link.icon;
                            const isGated = isToolLocked(link);
                            return (
                              <Link
                                key={link.to}
                                to={link.to}
                                onClick={() => setMobileOpen(false)}
                                className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg border transition-colors ${
                                  isGated
                                    ? 'text-white/75 bg-charcoal-light/65 border-white/10 hover:text-white hover:bg-charcoal-light/80'
                                    : location.pathname === link.to
                                      ? navActiveClass
                                      : `text-white/90 bg-charcoal-light/65 ${tierTheme.menuBorder} hover:text-white ${tierTheme.navHover}`
                                }`}
                              >
                                <Icon
                                  className={`w-8 h-8 ${isGated ? 'text-white/45' : link.color}`}
                                />
                                {link.label}
                                {isGated && (
                                  <span className="ml-auto inline-flex items-center rounded-full border border-amber-300/35 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-amber-200">
                                    Locked
                                  </span>
                                )}
                              </Link>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* AI Tools - collapsible group */}
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!mobileAiToolsOpen) {
                        setMobileAiToolsOpen(true);
                        setMobileResearchOpen(false);
                        setMobileDocsOpen(false);
                      } else setMobileAiToolsOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg border transition-colors ${
                      mobileAiToolsOpen || isAiToolActive
                        ? navActiveClass
                        : `text-[color:var(--text)] bg-[rgba(17,24,20,0.82)] ${tierTheme.menuBorder} hover:text-[color:var(--text)] ${tierTheme.navHover}`
                    }`}
                    aria-expanded={mobileAiToolsOpen ? 'true' : 'false'}
                  >
                    <span className="font-semibold tracking-wide">{t('nav.aiTools')}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-white/85 transition-transform duration-200 ${mobileAiToolsOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {mobileAiToolsOpen && (
                    <div
                      className={`mt-2 ml-3 pl-3 border-l-2 ${tierTheme.mobileMenuBorder} space-y-1`}
                    >
                      {localizedAiToolGroups.map((group) => (
                        <div key={group.heading}>
                          <p
                            className={`px-3 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider ${group.accent}`}
                          >
                            {group.heading}
                          </p>
                          {group.links.map((link) => {
                            const Icon = link.icon;
                            const isGated = isToolLocked(link);
                            return (
                              <Link
                                key={link.to}
                                to={link.to}
                                onClick={() => setMobileOpen(false)}
                                className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg border transition-colors ${
                                  isGated
                                    ? 'text-white/75 bg-charcoal-light/65 border-white/10 hover:text-white hover:bg-charcoal-light/80'
                                    : location.pathname === link.to
                                      ? navActiveClass
                                      : `text-white/90 bg-charcoal-light/65 ${tierTheme.menuBorder} hover:text-white ${tierTheme.navHover}`
                                }`}
                              >
                                <Icon
                                  className={`w-8 h-8 ${isGated ? 'text-white/45' : link.color}`}
                                />
                                {link.label}
                                {isGated && (
                                  <span className="ml-auto inline-flex items-center rounded-full border border-amber-300/35 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-amber-200">
                                    Locked
                                  </span>
                                )}
                              </Link>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Docs - collapsible group */}
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!mobileDocsOpen) {
                        setMobileDocsOpen(true);
                        setMobileResearchOpen(false);
                        setMobileAiToolsOpen(false);
                      } else setMobileDocsOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg border transition-colors ${
                      mobileDocsOpen || isDocsActive
                        ? navActiveClass
                        : `text-[color:var(--text-dim)] bg-[rgba(17,24,20,0.82)] border-[color:var(--border)] hover:text-[color:var(--text)] ${tierTheme.navHover}`
                    }`}
                    aria-expanded={mobileDocsOpen ? 'true' : 'false'}
                  >
                    <span className="font-semibold tracking-wide">{t('nav.docs')}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-white/85 transition-transform duration-200 ${mobileDocsOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {mobileDocsOpen && (
                    <div className="mt-2 ml-3 pl-3 border-l-2 border-white/25 space-y-1">
                      {DOCS_GROUPS.map((group, gi) => (
                        <div key={group.heading}>
                          {gi > 0 && <div className="mx-3 my-1 border-t border-white/5" />}
                          <p className="px-3 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/35">
                            {group.heading}
                          </p>
                          {group.links.map((link) => {
                            const Icon = link.icon;
                            return (
                              <Link
                                key={link.to}
                                to={link.to}
                                onClick={() => setMobileOpen(false)}
                                className={`flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors ${
                                  location.pathname === link.to
                                    ? navActiveClass
                                    : 'text-white/75 hover:text-white hover:bg-charcoal-light'
                                }`}
                              >
                                <Icon className={`w-4 h-4 ${link.color}`} />
                                {link.label}
                              </Link>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Free Tools moved to footer only (removed from mobile menu) */}

                <Link
                  to="/pricing"
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors ${
                    location.pathname === '/pricing' ? navActiveClass : navInactiveClass
                  }`}
                >
                  {t('nav.pricing')}
                </Link>
              </>
            )}

            {/* "Run Free Audit" is always in the header bar, so the menu doesn't repeat it.
                "Log in" is hidden in the header below sm, so it stays here for phones. */}
            {!hasSession && (
              <div className="sm:hidden pt-2 border-t border-white/10">
                <Link
                  to="/auth?mode=signin"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-center gap-2 px-3 py-2 text-sm text-white/60 hover:text-white rounded-lg transition-colors font-medium border border-white/10 hover:border-white/20"
                >
                  {t('nav.logIn')}
                </Link>
              </div>
            )}

            {/* Language footer — always visible in mobile menu */}
            <div className="pt-4 mt-2 border-t border-white/8 flex items-center justify-between">
              <p className="text-[10px] uppercase tracking-widest text-white/30">
                {t('language.change', 'Language')}
              </p>
              <LanguageSwitcher />
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
