import React from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  Search,
  BarChart3,
  FileText,
  Target,
  Users,
  FlaskConical,
  Brain,
  Wrench,
  Globe,
  Shield,
  Settings,
  CreditCard,
  Zap,
  Cpu,
  ArrowLeftRight,
  Eye,
  Layers,
  HelpCircle,
  X,
  Building2,
  Network,
  Code2,
  TrendingUp,
  Award,
  FileSearch,
  BookOpen,
  Map,
  Bot,
  Package,
  Languages,
  Database,
  Activity,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';
import { hasPlanAccess, SCOREFIX_ACCOUNT_ROUTES } from '../utils/planAccess.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import { getDisplayAvatarUrl, getDisplayName, getIdentityInitials } from '../utils/userIdentity.js';
import { type CanonicalTier, uiTierFromCanonical } from '@aivis/shared-types';
import { APP_NAV_GROUPS, formatTierGateLabel, type NavItem } from '../config/routeIntelligence.js';
import { isRouteNavigable } from '../navigation/routeVisibility.js';
const LOGO_URL = '/aivis-logo.webp';

interface AppSidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

const ICON_BY_NAME = {
  LayoutDashboard,
  Search,
  BarChart3,
  FileText,
  Target,
  Users,
  FlaskConical,
  Brain,
  Wrench,
  Globe,
  Shield,
  Settings,
  CreditCard,
  Zap,
  Cpu,
  ArrowLeftRight,
  Eye,
  Layers,
  HelpCircle,
  Network,
  Code2,
  TrendingUp,
  Award,
  FileSearch,
  BookOpen,
  Map,
  Bot,
  Package,
  Languages,
  Database,
  Activity,
} as const;

function NavSection({
  sectionKey,
  title,
  items,
  onClose,
  iconClass,
  iconBg,
}: {
  sectionKey: string;
  title: string;
  items: NavItem[];
  onClose?: () => void;
  iconClass: string;
  iconBg: string;
}) {
  const user = useAuthStore((s) => s.user);
  const tier = uiTierFromCanonical((user?.tier ?? 'observer') as CanonicalTier);
  const { t } = useTranslation();

  return (
    <div className={`aurora-sidebar-section aurora-sidebar-section--${sectionKey}`}>
      <p className="aurora-sidebar-heading">{title}</p>
      {items
        .filter((item) => isRouteNavigable(item.to))
        .map((item) => {
          const locked = item.minTier
            ? !(
                hasPlanAccess(tier, item.minTier) ||
                (tier === 'scorefix' && SCOREFIX_ACCOUNT_ROUTES.has(item.to))
              )
            : false;
          const Icon = ICON_BY_NAME[item.iconName];
          return (
            <NavLink
              key={item.to}
              to={locked ? '#' : item.to}
              end={item.to === '/app'}
              title={
                locked
                  ? `${t(item.labelKey)} — requires ${item.minTier ? formatTierGateLabel(item.minTier) : 'higher tier'}`
                  : item.tooltipKey
                    ? t(item.tooltipKey)
                    : t(item.labelKey)
              }
              onClick={(e: React.MouseEvent) => {
                if (locked) {
                  e.preventDefault();
                  return;
                }
                onClose?.();
              }}
              aria-disabled={locked || undefined}
              tabIndex={locked ? -1 : undefined}
              className={({ isActive }: { isActive: boolean }) =>
                `aurora-sidebar-link ${isActive ? 'is-active' : ''} ${locked ? 'pointer-events-none opacity-40' : ''}`
              }
            >
              <span className="aurora-nav-icon">
                <Icon className={`w-[15px] h-[15px] ${iconClass}`} />
              </span>
              <span className="aurora-nav-label">{t(item.labelKey)}</span>
              {locked && (
                <span className="aurora-sidebar-lock">
                  {item.minTier ? formatTierGateLabel(item.minTier) : null}
                </span>
              )}
            </NavLink>
          );
        })}
    </div>
  );
}

export default function AppSidebar({ isOpen = false, onClose }: AppSidebarProps) {
  const user = useAuthStore((s) => s.user);
  const activeWorkspace = useWorkspaceStore((s) => s.activeWorkspace());
  const { t } = useTranslation();
  const avatarUrl = getDisplayAvatarUrl(user);
  const displayName = getDisplayName(user);
  const initials = getIdentityInitials(user);
  const workspaceTitle = activeWorkspace?.workspaceName || user?.company || 'Workspace';
  const workspaceSubtitle =
    activeWorkspace?.organizationName ||
    user?.website?.replace(/^https?:\/\//, '').replace(/\/$/, '') ||
    'Multitenant Evidence Ops';

  return (
    <aside
      className={`aurora-sidebar ${isOpen ? 'is-open' : ''}`}
      aria-label="Main navigation"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && isOpen) onClose?.();
      }}
    >
      {/* Brand */}
      <div className="aurora-sidebar-brand">
        <NavLink to="/landing" className="flex items-center gap-2 min-w-0 flex-1" onClick={onClose}>
          <img
            src={LOGO_URL}
            alt="Workspace"
            width={28}
            height={28}
            className="h-7 w-7 shrink-0 rounded-lg object-contain"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="aurora-sidebar-title truncate">{workspaceTitle}</p>
              <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-widest bg-[#22ff6e]/10 text-[#22ff6e] border border-[#22ff6e]/20 leading-none">
                Beta
              </span>
            </div>
            <span className="aurora-sidebar-subtitle truncate">{workspaceSubtitle}</span>
          </div>
        </NavLink>
        {/* Mobile close button */}
        <button
          className="lg:hidden ml-auto p-1 rounded-md text-white/50 hover:text-white hover:bg-white/08 transition-colors"
          onClick={onClose}
          aria-label="Close menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="aurora-sidebar-nav">
        <div className="px-4 pb-2">
          <p className="aurora-sidebar-heading !px-0 !pt-1 !pb-2">Workspace Quick Actions</p>
          <div className="flex flex-wrap gap-2">
            <NavLink
              to="/app/scan"
              onClick={onClose}
              className="rounded-full border border-[color:var(--border-bright)] bg-[color:var(--bg-panel)] px-2.5 py-1 text-xs font-semibold text-[color:var(--text-dim)] transition hover:border-[#c8a96e]/35 hover:text-[#f0e4c8]"
            >
              Audit
            </NavLink>
            <NavLink
              to="/app/evidence"
              onClick={onClose}
              className="rounded-full border border-[color:var(--border-bright)] bg-[color:var(--bg-panel)] px-2.5 py-1 text-xs font-semibold text-[color:var(--text-dim)] transition hover:border-[#c8a96e]/35 hover:text-[#f0e4c8]"
            >
              Evidence
            </NavLink>
            <NavLink
              to="/app/score-fix"
              onClick={onClose}
              className="rounded-full border border-[color:var(--border-bright)] bg-[color:var(--bg-panel)] px-2.5 py-1 text-xs font-semibold text-[color:var(--text-dim)] transition hover:border-[#c8a96e]/35 hover:text-[#f0e4c8]"
            >
              Fixes
            </NavLink>
          </div>
        </div>

        {APP_NAV_GROUPS.map((group) => (
          <NavSection
            key={group.key}
            sectionKey={group.key}
            title={t(group.titleKey)}
            items={group.items}
            onClose={onClose}
            iconClass={group.iconClass}
            iconBg={group.iconBg}
          />
        ))}
      </nav>

      <p className="aurora-sidebar-heading aurora-sidebar-heading--utilities px-4 pt-2">
        {t('sidebar.systemUtilities')}
      </p>

      {/* User pill */}
      {user && (
        <div className="aurora-user-pill">
          <div className="aurora-user-pill-inner">
            <div className="aurora-user-avatar">
              {avatarUrl ? (
                <img src={avatarUrl} alt="User avatar" className="h-full w-full object-cover" />
              ) : (
                initials
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="aurora-user-name">{user.company || displayName}</p>
              <p className="aurora-user-tier truncate">
                {user.website
                  ? user.website.replace(/^https?:\/\//, '').replace(/\/$/, '')
                  : user.tier || 'observer'}
                {user.website && (
                  <span className="ml-1.5 opacity-60">· {user.tier || 'observer'}</span>
                )}
              </p>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
