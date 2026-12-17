import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Search,
  Bell,
  LogOut,
  User,
  BookOpen,
  ChevronDown,
  Menu,
  FileText,
  Globe,
  BarChart3,
  Sun,
  Moon,
  X,
  HelpCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import SiteSwitcher from './SiteSwitcher.js';
import { useAnalysisStore } from '../stores/analysisStore.js';
import { uiTierFromCanonical } from '@aivis/shared-types';
import { getClientTierLimits } from '../lib/clientTierLimits.js';
import useNotifications from '../hooks/useNotifications.js';
import { getDisplayAvatarUrl, getDisplayName, getIdentityInitials } from '../utils/userIdentity.js';
import useGlobalSearch, {
  type SearchResult,
  type SearchResultKind,
} from '../hooks/useGlobalSearch.js';
import { apiFetch } from '../utils/api.js';
import { useSettingsStore, useTheme } from '../stores/settingsStore.js';
import { useResolvedTheme } from '../hooks/useResolvedTheme.js';
import LanguageSwitcher from './LanguageSwitcher.js';

interface AppTopBarProps {
  onMenuClick?: () => void;
}

export default function AppTopBar({ onMenuClick }: AppTopBarProps) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const theme = useTheme();
  const setTheme = useSettingsStore((s) => s.setTheme);
  const navigate = useNavigate();
  const location = useLocation();
  const { unreadCount } = useNotifications();
  const { t } = useTranslation();
  const avatarUrl = getDisplayAvatarUrl(user);
  const displayName = getDisplayName(user);
  const initials = getIdentityInitials(user);
  const activeWorkspace = useWorkspaceStore((s) => s.activeWorkspace());
  const latestResult = useAnalysisStore((s) => s.result);
  const resolvedTheme = useResolvedTheme();
  const [themeAnnouncement, setThemeAnnouncement] = useState('');
  const [showOnboardingHint, setShowOnboardingHint] = useState(false);
  const lastThemeRef = useRef<'light' | 'dark'>(resolvedTheme);

  useEffect(() => {
    if (!user) return;
    try {
      const dismissed = window.localStorage.getItem('aivis.onboarding.hint.dismissed.v1') === '1';
      setShowOnboardingHint(!dismissed);
    } catch {
      setShowOnboardingHint(true);
    }
  }, [user]);

  const dismissOnboardingHint = useCallback(() => {
    setShowOnboardingHint(false);
    try {
      window.localStorage.setItem('aivis.onboarding.hint.dismissed.v1', '1');
    } catch {
      // ignore persistence errors
    }
  }, []);

  useEffect(() => {
    if (lastThemeRef.current !== resolvedTheme) {
      setThemeAnnouncement(resolvedTheme === 'dark' ? 'Dark theme enabled' : 'Light theme enabled');
      lastThemeRef.current = resolvedTheme;
    }
  }, [resolvedTheme]);

  const isLightTheme = resolvedTheme === 'light';
  const iconButtonClass = isLightTheme
    ? 'p-2 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 transition-colors'
    : 'p-2 rounded-xl text-[color:var(--text-muted)] hover:text-[color:var(--text)] hover:bg-[rgba(17,24,20,0.92)] transition-colors';
  const logoutButtonClass = isLightTheme
    ? 'p-2 rounded-xl text-slate-600 hover:text-red-700 hover:bg-slate-200/70 transition-colors'
    : 'p-2 rounded-xl text-[color:var(--text-muted)] hover:text-[#ff8a7a] hover:bg-[rgba(17,24,20,0.92)] transition-colors';
  const userButtonClass = isLightTheme
    ? 'flex items-center gap-2 p-1.5 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 transition-colors'
    : 'flex items-center gap-2 p-1.5 rounded-xl text-[color:var(--text-dim)] hover:text-[color:var(--text)] hover:bg-[rgba(17,24,20,0.92)] transition-colors';

  // ─── audits for global search ────────────────────────────────────
  const [audits, setAudits] = useState<
    { id: string; url: string; name?: string; score?: number }[]
  >([]);
  const auditsFetched = useRef(false);
  useEffect(() => {
    if (auditsFetched.current) return;
    const effectiveTier = uiTierFromCanonical(user?.tier || 'observer');
    if (!getClientTierLimits(effectiveTier).scoreHistory) return;
    auditsFetched.current = true;
    apiFetch('/api/audits?limit=100')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: any) => {
        const list = Array.isArray(d) ? d : (d?.audits ?? []);
        setAudits(
          list.map((a: any) => ({
            id: a.id ?? a.audit_id,
            url: a.url ?? a.target_url,
            name: a.name ?? a.url ?? a.target_url,
            score: a.score ?? a.visibility_score,
          }))
        );
      })
      .catch(() => {});
  }, [user?.tier]);

  const { query, setQuery, results, clear, isOpen } = useGlobalSearch({ audits });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIdx, setActiveIdx] = useState(-1);

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) clear();
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [clear]);

  // Close on route change
  useEffect(() => {
    clear();
  }, [location.pathname, clear]);

  const kindIcon = (kind: SearchResultKind) => {
    if (kind === 'blog') return <FileText className="w-3.5 h-3.5 text-[#ffb830] flex-shrink-0" />;
    if (kind === 'audit') return <BarChart3 className="w-3.5 h-3.5 text-[#22ff6e] flex-shrink-0" />;
    return <Globe className="w-3.5 h-3.5 text-[#c8ffd8] flex-shrink-0" />;
  };

  const kindLabel = (kind: SearchResultKind) => {
    if (kind === 'blog') return 'Blog';
    if (kind === 'audit') return 'Audit';
    return 'Page';
  };

  const goTo = useCallback(
    (r: SearchResult) => {
      clear();
      navigate(r.path);
    },
    [clear, navigate]
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && activeIdx >= 0 && results[activeIdx]) {
      e.preventDefault();
      goTo(results[activeIdx]);
    } else if (e.key === 'Escape') {
      clear();
      inputRef.current?.blur();
    }
  };

  // Reset active index when results change
  useEffect(() => {
    setActiveIdx(-1);
  }, [results]);

  const toggleTheme = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  const workspaceName = activeWorkspace?.workspaceName || user?.company || 'Workspace';
  const workspaceOrg = activeWorkspace?.organizationName || 'Personal';
  const targetHint = latestResult?.url
    ? latestResult.url.replace(/^https?:\/\//, '').replace(/\/$/, '')
    : null;

  return (
    <header
      className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 bg-[linear-gradient(180deg,rgba(13,18,16,0.94),rgba(8,12,10,0.88))] backdrop-blur-xl border-b border-[color:var(--border)] shadow-[0_1px_0_0_rgba(34,255,110,0.08),0_16px_36px_rgba(0,0,0,0.24)]"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
      role="banner"
      aria-label="App toolbar"
    >
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {themeAnnouncement}
      </span>

      {/* Left - hamburger (mobile) + search */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {/* Mobile menu button */}
        <button
          className="aurora-menu-btn"
          onClick={onMenuClick}
          aria-label={t('topbar.openMenu', 'Open navigation menu')}
        >
          <Menu className="w-4 h-4" />
        </button>

        {/* Search */}
        <div className="relative hidden min-w-0 flex-1 max-w-md md:block" ref={wrapperRef}>
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[color:var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('topbar.searchAudits', 'Search audits, pages, blogs...')}
            aria-label={t('topbar.searchAudits', 'Search audits, pages, blogs')}
            aria-expanded={isOpen ? 'true' : 'false'}
            aria-controls="global-search-results"
            aria-activedescendant={activeIdx >= 0 ? `gsr-${activeIdx}` : undefined}
            role="combobox"
            autoComplete="off"
            className="w-full h-10 pl-9 pr-3 rounded-2xl bg-[rgba(17,24,20,0.78)] border border-[color:var(--border)] text-sm text-[color:var(--text)] placeholder:text-[color:var(--text-muted)] focus:outline-none focus:border-[#22ff6e]/40 focus:bg-[rgba(21,29,24,0.96)] focus:ring-2 focus:ring-[#22ff6e]/10 transition-all"
          />
          {isOpen && results.length > 0 && (
            <ul
              id="global-search-results"
              role="listbox"
              className="absolute top-full left-0 right-0 mt-2 max-h-80 overflow-y-auto rounded-2xl bg-[rgba(13,18,16,0.98)] border border-[color:var(--border)] shadow-xl shadow-black/40 z-50"
            >
              {results.map((r, i) => (
                <li
                  key={`${r.kind}-${r.path}`}
                  id={`gsr-${i}`}
                  role="option"
                  aria-selected={i === activeIdx ? 'true' : 'false'}
                  className={`flex items-center gap-2.5 px-3 py-2.5 cursor-pointer text-sm transition-colors ${i === activeIdx ? 'bg-[rgba(34,255,110,0.08)] text-[color:var(--text)]' : 'text-[color:var(--text-dim)] hover:bg-[rgba(17,24,20,0.92)] hover:text-[color:var(--text)]'}`}
                  onMouseDown={() => goTo(r)}
                  onMouseEnter={() => setActiveIdx(i)}
                >
                  {kindIcon(r.kind)}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{r.label}</div>
                    {r.description && (
                      <div className="truncate text-xs text-[color:var(--text-muted)]">
                        {r.description}
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] uppercase tracking-wider text-[color:var(--text-muted)] flex-shrink-0">
                    {kindLabel(r.kind)}
                  </span>
                  {r.score != null && (
                    <span
                      className={`text-xs font-mono flex-shrink-0 ${r.score >= 70 ? 'text-[#22ff6e]' : r.score >= 40 ? 'text-[#ffb830]' : 'text-[#ff8a7a]'}`}
                    >
                      {r.score}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {isOpen && results.length === 0 && (
            <div className="absolute top-full left-0 right-0 mt-2 rounded-2xl bg-[rgba(13,18,16,0.98)] border border-[color:var(--border)] shadow-xl shadow-black/40 z-50 px-4 py-3 text-sm text-[color:var(--text-muted)]">
              No results for &ldquo;{query}&rdquo;
            </div>
          )}
        </div>
      </div>

      {/* Right - actions */}
      <div className="relative ml-auto flex items-center gap-1.5 max-[390px]:gap-1">
        <SiteSwitcher />
        <button
          type="button"
          onClick={() => navigate('/app/team')}
          className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[color:var(--border)] bg-[rgba(17,24,20,0.78)] text-[11px] text-[color:var(--text-dim)] hover:text-[color:var(--text)] hover:bg-[rgba(21,29,24,0.96)] transition-colors"
          title="Active tenant workspace"
          aria-label="Open team workspace settings"
        >
          <span className="font-semibold text-[color:var(--text)] truncate max-w-[10rem]">
            {workspaceName}
          </span>
          <span className="text-[color:var(--text-muted)]">·</span>
          <span className="truncate max-w-[8rem]">{targetHint || workspaceOrg}</span>
        </button>

        {/* Quick audit */}
        <div className="relative hidden sm:block">
          <button
            onClick={() => {
              if (location.pathname === '/app/analyze') {
                const urlInput = document.getElementById('url-input');
                if (urlInput) {
                  urlInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  urlInput.focus();
                }
              } else {
                navigate('/app/analyze');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[linear-gradient(135deg,#22ff6e,#b3ff61)] text-[#08110c] text-xs font-semibold hover:brightness-110 transition-colors border border-[#dfffe9]/30 shadow-[0_10px_24px_rgba(34,255,110,0.16)]"
          >
            <Search className="w-3.5 h-3.5" />
            {t('topbar.runAudit', 'Run Audit')}
          </button>

          {showOnboardingHint && location.pathname !== '/app/analyze' && (
            <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-[#22ff6e]/30 bg-[rgba(10,18,14,0.96)] p-3 shadow-xl shadow-black/35">
              <button
                type="button"
                onClick={dismissOnboardingHint}
                className="absolute right-2 top-2 text-white/50 hover:text-white transition-colors"
                aria-label="Dismiss onboarding hint"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <p className="text-[10px] uppercase tracking-wider text-[#22ff6e]/85 font-semibold">
                Paste a URL to see what AI gets wrong
              </p>
              <p className="mt-1 text-xs leading-relaxed text-white/78">
                Run your first audit by pasting a URL. You will immediately see what AI understood,
                missed, and got wrong.
              </p>
              <button
                type="button"
                onClick={() => {
                  dismissOnboardingHint();
                  navigate('/app/analyze');
                }}
                className="mt-2 text-[11px] font-semibold text-[#22ff6e] hover:text-[#b3ff61] transition-colors"
              >
                Open first audit
              </button>
            </div>
          )}
        </div>

        {/* Language switcher — always visible */}
        <LanguageSwitcher />

        {/* Theme toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          className={iconButtonClass}
          title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-pressed={resolvedTheme === 'dark' ? 'true' : 'false'}
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Moon className="w-4 h-4" aria-hidden="true" />
          )}
        </button>

        {/* Documentation */}
        <Link
          to="/app/api-docs"
          className={`${iconButtonClass} max-[390px]:hidden`}
          title={t('topbar.documentation', 'Documentation')}
          aria-label={t('topbar.documentation', 'Documentation')}
        >
          <BookOpen className="w-4 h-4" aria-hidden="true" />
        </Link>

        {/* Help & Support */}
        <Link
          to="/app/help?tab=new-ticket"
          className={`${iconButtonClass} max-[390px]:hidden`}
          title="Help & Support"
          aria-label="Help & Support"
        >
          <HelpCircle className="w-4 h-4" aria-hidden="true" />
        </Link>

        {/* Notifications */}
        <Link
          to="/app/notifications"
          className={`relative ${iconButtonClass}`}
          aria-label={
            unreadCount > 0
              ? t('topbar.notificationsUnread', 'Notifications ({{count}} unread)', {
                  count: unreadCount,
                })
              : t('topbar.notifications', 'Notifications')
          }
        >
          <Bell className="w-4 h-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#ffb830] ring-2 ring-[#0b100d]" />
          )}
        </Link>

        {/* Divider */}
        <div
          className="w-px h-6 bg-[color:var(--border)] mx-1 max-[390px]:hidden"
          aria-hidden="true"
        />

        {/* User */}
        <Link
          to="/app/settings"
          className={userButtonClass}
          aria-label={t('settings.title', 'User settings')}
          title={t('settings.title', 'User settings')}
        >
          <div className="w-8 h-8 rounded-xl bg-[rgba(17,24,20,0.96)] border border-[color:var(--border)] flex items-center justify-center text-[11px] font-bold text-[color:var(--text)]">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt="User avatar"
                className="h-full w-full rounded-lg object-cover"
              />
            ) : (
              initials
            )}
          </div>
          <span className="hidden md:inline text-xs font-medium truncate max-w-[100px]">
            {displayName}
          </span>
        </Link>

        {/* Logout */}
        <button
          onClick={() => {
            logout();
            navigate('/');
          }}
          className={logoutButtonClass}
          title={t('topbar.signOut', 'Sign out')}
          aria-label={t('topbar.signOut', 'Sign out')}
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
