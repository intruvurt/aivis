import React, { useEffect, useState, useMemo } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import {
  Shield,
  Zap,
  Calendar,
  BarChart3,
  Settings,
  CreditCard,
  LogOut,
  Copy,
  Share2,
  BookOpen,
  Terminal,
  Link2,
  ChevronRight,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { API_URL } from '../config';
import useFeatureStatus from '../hooks/useFeatureStatus';
import ThemeScope from '../components/ThemeScope';
import { buildReferralInviteLink, shareReferralInvite } from '../utils/referralShare';
import { getDisplayAvatarUrl, getIdentityInitials } from '../utils/userIdentity';
import {
  getTierDisplayName,
  getTierPositioning,
  getTierAudience,
  uiTierFromCanonical,
} from '@shared/types';
import type { CanonicalTier } from '@shared/types';
import { getClientTierLimits } from '../lib/clientTierLimits';
import LiveActivityPanel from '../components/LiveActivityPanel';
import BrandCompletenessCard from '../components/BrandCompletenessCard';

interface ReferralSummaryData {
  code: string;
  stats: {
    pending: number;
    granted: number;
    totalReferrals: number;
    totalCreditsEarned: number;
  };
  constants: {
    creditsToReferrer: number;
    creditsToReferred: number;
    requiredAuditsForReward?: number;
    paidRewardMultiplier?: number;
  };
}

export default function ProfilePage() {
  const { isAuthenticated, user, token, logout } = useAuthStore();
  const location = useLocation();
  const [referralSummary, setReferralSummary] = useState<ReferralSummaryData | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteCopyMessage, setInviteCopyMessage] = useState('');
  const { status: featureStatus, updatedAtLabel: featureStatusUpdatedAt } = useFeatureStatus();

  const handleShareInvite = async () => {
    if (!referralSummary) return;
    const result = await shareReferralInvite({
      referralCode: referralSummary.code,
      creditsToReferrer: referralSummary.constants.creditsToReferrer,
      creditsToReferred: referralSummary.constants.creditsToReferred,
      requiredAuditsForReward: referralSummary.constants.requiredAuditsForReward,
      paidRewardMultiplier: referralSummary.constants.paidRewardMultiplier,
    });

    if (result === 'failed') {
      window.alert('Sharing is unavailable on this device right now.');
    }
  };

  const handleCopyInviteLink = async () => {
    if (!referralSummary) return;
    const inviteLink = buildReferralInviteLink(referralSummary.code);

    try {
      await navigator.clipboard.writeText(inviteLink);
      setInviteCopied(true);
      setInviteCopyMessage('Invite link copied - thanks for sharing AiVIS Cite Ledger.');
      window.setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      setInviteCopied(false);
      window.alert(
        'We couldn’t copy automatically on this browser. Please copy the invite link manually from your profile.'
      );
    }
  };

  useEffect(() => {
    let cancelled = false;

    const fetchReferralSummary = async () => {
      try {
        const base = (API_URL || '').replace(/\/+$/, '');
        const res = await fetch(`${base}/api/auth/referral/me`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: 'include',
        });

        if (!res.ok) return;
        const raw = await res.json().catch(() => ({}));
        const payload = raw?.data ?? raw;
        if (!payload || typeof payload !== 'object') return;

        if (!cancelled) {
          setReferralSummary(payload as ReferralSummaryData);
        }
      } catch {
        if (!cancelled) {
          setReferralSummary(null);
        }
      }
    };

    fetchReferralSummary();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const tierKey = uiTierFromCanonical(
    ((user?.tier as CanonicalTier) || 'observer') as CanonicalTier
  );
  const tierDisplay = getTierDisplayName(tierKey);
  const tierPositioning = getTierPositioning(tierKey);
  const tierAudience = getTierAudience(tierKey);
  const limits = getClientTierLimits(tierKey);

  const TIER_COLORS: Record<
    CanonicalTier,
    { bg: string; border: string; text: string; badge: string; ring: string }
  > = {
    observer: {
      bg: 'from-stone-400/18 to-amber-600/8',
      border: 'border-amber-300/20',
      text: 'text-amber-200',
      badge: 'bg-amber-500/12 text-amber-100 border-amber-300/20',
      ring: 'text-amber-300',
    },
    starter: {
      bg: 'from-emerald-400/16 to-teal-600/8',
      border: 'border-emerald-300/20',
      text: 'text-emerald-200',
      badge: 'bg-emerald-500/12 text-emerald-100 border-emerald-300/20',
      ring: 'text-emerald-300',
    },
    alignment: {
      bg: 'from-orange-400/16 to-rose-500/8',
      border: 'border-orange-300/20',
      text: 'text-orange-200',
      badge: 'bg-orange-500/12 text-orange-100 border-orange-300/20',
      ring: 'text-orange-300',
    },
    signal: {
      bg: 'from-rose-400/16 to-red-500/8',
      border: 'border-rose-300/20',
      text: 'text-rose-200',
      badge: 'bg-rose-500/12 text-rose-100 border-rose-300/20',
      ring: 'text-rose-300',
    },
    agency: {
      bg: 'from-fuchsia-400/16 to-pink-500/8',
      border: 'border-fuchsia-300/20',
      text: 'text-fuchsia-200',
      badge: 'bg-fuchsia-500/12 text-fuchsia-100 border-fuchsia-300/20',
      ring: 'text-fuchsia-300',
    },
    scorefix: {
      bg: 'from-amber-400/18 to-orange-500/10',
      border: 'border-amber-300/20',
      text: 'text-amber-200',
      badge: 'bg-amber-500/12 text-amber-100 border-amber-300/20',
      ring: 'text-amber-300',
    },
  };
  const tc = TIER_COLORS[tierKey];

  const usageUsed = featureStatus?.usage?.usedThisMonth ?? 0;
  const rawLimit =
    featureStatus?.usage?.monthlyLimit ??
    (typeof limits.auditsPerMonth === 'number' ? limits.auditsPerMonth : null);
  const usageLimit = rawLimit ?? null;
  const usageRemaining =
    featureStatus?.usage?.remainingThisMonth ??
    (usageLimit !== null ? Math.max(0, usageLimit - usageUsed) : null);
  const usagePct =
    usageLimit && usageLimit > 0 ? Math.min(100, Math.round((usageUsed / usageLimit) * 100)) : 0;

  // Real lifetime pages audited (actual crawled pages, not URLs) and audits completed
  const totalPagesAudited = featureStatus?.usage?.totalPagesAudited ?? null;
  const totalAuditsCompleted = featureStatus?.usage?.totalAuditsCompleted ?? null;
  const pagesPerScanCap = typeof limits.pagesPerScan === 'number' ? limits.pagesPerScan : null;

  const memberDays = useMemo(() => {
    if (!user?.created_at) return null;
    const diff = new Date().getTime() - new Date(user.created_at).getTime();
    return Math.max(1, Math.floor(diff / 86400000));
  }, [user?.created_at]);

  const initials = useMemo(() => {
    return user ? getIdentityInitials(user) : 'A';
  }, [user]);
  const avatarUrl = useMemo(() => (user ? getDisplayAvatarUrl(user) : null), [user]);

  if (!isAuthenticated || !user) {
    const redirectTarget = `${location.pathname}${location.search}${location.hash}`;
    return (
      <Navigate to={`/auth?mode=signin&redirect=${encodeURIComponent(redirectTarget)}`} replace />
    );
  }

  return (
    <ThemeScope scope="profile-page" className="space-y-6 text-white">
      {/* ──── Profile Hero Card ──── */}
      <div
        className={`relative overflow-hidden rounded-[30px] border ${tc.border} bg-[linear-gradient(145deg,rgba(27,21,18,0.96),rgba(12,10,9,0.98))] shadow-[0_24px_70px_rgba(0,0,0,0.28)]`}
      >
        <div
          className={`absolute inset-0 bg-gradient-to-r ${tc.bg} opacity-60 pointer-events-none`}
        />
        <div className="relative px-6 py-6">
          <div className="flex items-start gap-5">
            {/* Avatar */}
            <div className="relative flex-shrink-0">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt="Profile photo"
                  className={`h-20 w-20 rounded-2xl object-cover ring-2 ${tc.ring} ring-offset-2 ring-offset-charcoal-deep`}
                />
              ) : (
                <div
                  className={`flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br ${tc.bg} ring-2 ${tc.ring} ring-offset-2 ring-offset-charcoal-deep text-2xl font-bold ${tc.text}`}
                >
                  {initials}
                </div>
              )}
              <span
                className={`absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-lg border ${tc.badge}`}
              >
                <Shield className="h-3.5 w-3.5" />
              </span>
            </div>

            {/* Identity */}
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight truncate">
                {user.full_name || user.display_name || user.email.split('@')[0]}
              </h1>
              <p className="mt-0.5 text-sm text-white/55 truncate">{user.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tc.badge}`}
                >
                  <Zap className="h-3 w-3" /> {tierDisplay}
                </span>
                {memberDays && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs text-white/60">
                    <Calendar className="h-3 w-3" /> Member for{' '}
                    {memberDays > 365
                      ? `${Math.floor(memberDays / 365)}y ${Math.floor((memberDays % 365) / 30)}mo`
                      : memberDays > 30
                        ? `${Math.floor(memberDays / 30)} months`
                        : `${memberDays} days`}
                  </span>
                )}
              </div>
              <p className="mt-2 text-xs text-white/45 leading-relaxed max-w-md">
                {tierPositioning}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-6">
        {/* ──── Usage & Quick Stats ──── */}
        <div className="grid gap-4 sm:grid-cols-3">
          {/* Usage ring card */}
          <div className={`sm:col-span-2 rounded-2xl border ${tc.border} bg-charcoal-deep/50 p-5`}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-white/80 flex items-center gap-1.5">
                <BarChart3 className={`h-4 w-4 ${tc.text}`} /> Monthly Usage
              </h2>
              <span className="text-xs text-white/45">
                {usageUsed} / {usageLimit !== null ? usageLimit : '∞'} scans
              </span>
            </div>
            <div className="relative h-3 rounded-full bg-white/8 overflow-hidden">
              <div
                className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${
                  usagePct >= 90
                    ? 'bg-red-500'
                    : usagePct >= 70
                      ? 'bg-amber-500'
                      : `bg-gradient-to-r ${tc.bg.replace('/15', '/60').replace('/5', '/40')}`
                }`}
                style={{ width: `${usagePct}%` }}
              />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-white/8 bg-charcoal-light/40 px-3 py-2 text-center">
                <p className="text-lg font-bold">
                  {usageRemaining !== null ? usageRemaining : '∞'}
                </p>
                <p className="text-[10px] uppercase tracking-wide text-white/50">Remaining</p>
              </div>
              <div className="rounded-lg border border-white/8 bg-charcoal-light/40 px-3 py-2 text-center">
                <p className="text-lg font-bold">
                  {typeof limits.competitors === 'number' && limits.competitors > 0
                    ? limits.competitors
                    : limits.competitors === 0
                      ? ','
                      : '∞'}
                </p>
                <p className="text-[10px] uppercase tracking-wide text-white/50">Competitors</p>
              </div>
              <div className="rounded-lg border border-white/8 bg-charcoal-light/40 px-3 py-2 text-center">
                <p className="text-lg font-bold">
                  {totalPagesAudited !== null
                    ? totalPagesAudited.toLocaleString()
                    : (pagesPerScanCap ?? '∞')}
                </p>
                <p className="text-[10px] uppercase tracking-wide text-white/50">
                  {totalPagesAudited !== null ? 'Pages Audited' : 'Pages/Scan'}
                </p>
                {totalPagesAudited !== null && (
                  <p className="text-[9px] text-white/35 mt-0.5">
                    {totalAuditsCompleted ?? 0} audits · up to {pagesPerScanCap ?? '∞'}/scan
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Tier summary card */}
          <div
            className={`rounded-2xl border ${tc.border} bg-gradient-to-br ${tc.bg} p-5 flex flex-col justify-between`}
          >
            <div>
              <p className={`text-[10px] font-semibold uppercase tracking-[0.18em] ${tc.text}`}>
                Running Plan
              </p>
              <p className="mt-1 text-lg font-bold">{tierDisplay}</p>
              <p className="mt-1.5 text-xs text-white/55 leading-relaxed">{tierAudience}</p>
            </div>
            {tierKey === 'scorefix' || tierKey === 'agency' ? (
              <p className={`mt-4 text-xs font-medium ${tc.text} opacity-70`}>
                Max tier, full pipeline active
              </p>
            ) : tierKey === 'signal' ? (
              <Link
                to="/pricing"
                className={`mt-4 inline-flex items-center gap-1 text-xs font-medium ${tc.text} hover:underline`}
              >
                View plan details <ChevronRight className="h-3 w-3" />
              </Link>
            ) : (
              <Link
                to="/pricing"
                className={`mt-4 inline-flex items-center gap-1 text-xs font-medium ${tc.text} hover:underline`}
              >
                Upgrade plan <ChevronRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>

        {/* ──── Quick Actions ──── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { to: '/app/settings', icon: Settings, label: 'Settings', color: 'text-white/70' },
            { to: '/app/billing', icon: CreditCard, label: 'Billing', color: 'text-white/70' },
            { to: '/app/reports', icon: BookOpen, label: 'Reports', color: 'text-white/70' },
            { to: '/app/analytics', icon: BarChart3, label: 'Analytics', color: 'text-white/70' },
          ].map((action) => (
            <Link
              key={action.to}
              to={action.to}
              className="flex flex-col items-center gap-2 rounded-2xl border border-[#f4b860]/12 bg-[linear-gradient(180deg,rgba(27,21,18,0.88),rgba(16,13,11,0.96))] px-3 py-4 text-center hover:bg-[#201712] transition-colors group"
            >
              <action.icon
                className={`h-5 w-5 ${action.color} group-hover:text-white transition-colors`}
              />
              <span className="text-xs font-medium text-white/70 group-hover:text-white transition-colors">
                {action.label}
              </span>
            </Link>
          ))}
        </div>

        {/* ──── Brand profile guidance ──── */}
        <BrandCompletenessCard branding={featureStatus?.branding} />

        {/* ──── Live pipeline activity (real-time worker/queue surface) ──── */}
        <LiveActivityPanel accentClass={tc.text} borderClass={tc.border} />

        {/* ──── Automation & API ──── */}
        <div className="rounded-2xl border border-white/12 bg-charcoal-deep/50 p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Terminal className="h-4 w-4 text-violet-400" /> Platform Automation & API
            </h2>
            <Link
              to="/app/settings?section=advanced"
              className="px-3 py-1 rounded-full border border-white/12 hover:bg-charcoal-light text-white text-xs transition"
            >
              Advanced Settings
            </Link>
          </div>

          <div className="rounded-xl border border-violet-300/20 bg-gradient-to-br from-violet-500/10 via-transparent to-cyan-500/10 p-4 mb-4">
            <p className="text-[11px] uppercase tracking-[0.16em] text-violet-200/90">
              Executive automation layer
            </p>
            <p className="mt-2 text-sm text-white/70 leading-relaxed">
              API keys, scheduled rescans, delivery workflows and developer ready docs for
              production integrations.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <Link
                to="/api-docs"
                className="rounded-xl border border-cyan-300/20 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:border-cyan-200/40 text-center"
              >
                API Docs
              </Link>
              <Link
                to="/integrations"
                className="rounded-xl border border-violet-300/20 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-100 transition hover:border-violet-200/40 text-center"
              >
                Integrations
              </Link>
              <Link
                to="/app/settings?section=advanced"
                className="rounded-xl border border-emerald-300/20 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:border-emerald-200/40 text-center"
              >
                API Access
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-white/10 bg-charcoal-light/40 px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wide text-white/50">Scheduled Rescans</p>
              <p className="text-sm font-semibold mt-0.5">
                {featureStatus?.features?.scheduledRescans?.available
                  ? `${Number(featureStatus?.features?.scheduledRescans?.count || 0)} active`
                  : ['signal', 'agency', 'scorefix', 'alignment'].includes(tierKey)
                    ? '0 active'
                    : 'Not on this plan'}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-charcoal-light/40 px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wide text-white/50">API Keys</p>
              <p className="text-sm font-semibold mt-0.5">
                {featureStatus?.features?.apiAccess?.available
                  ? `${Number(featureStatus?.features?.apiAccess?.keyCount || 0)} active`
                  : ['signal', 'agency', 'scorefix', 'alignment'].includes(tierKey)
                    ? '0 active'
                    : 'Not on this plan'}
              </p>
            </div>
          </div>
          {featureStatusUpdatedAt && (
            <p className="text-[11px] text-white/40 mt-2">Updated {featureStatusUpdatedAt}</p>
          )}
        </div>

        {/* ──── Referral Program ──── */}
        <div className="rounded-2xl border border-white/12 bg-charcoal-deep/50 p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Link2 className="h-4 w-4 text-cyan-400" /> Referral Program
            </h2>
            <Link
              to="/app/referrals"
              className="px-3 py-1 rounded-full border border-white/12 hover:bg-charcoal-light text-white text-xs transition"
            >
              View All
            </Link>
          </div>

          {referralSummary ? (
            <>
              <div className="rounded-xl border border-cyan-300/20 bg-gradient-to-br from-cyan-500/10 via-transparent to-violet-500/10 p-4 mb-4">
                <p className="text-[11px] uppercase tracking-[0.16em] text-cyan-200/90">
                  Referral growth engine
                </p>
                <p className="mt-2 text-sm text-white/70 leading-relaxed">
                  Your code is{' '}
                  <span className="font-semibold text-white">{referralSummary.code}</span> - you get
                  +{referralSummary.constants.creditsToReferrer} credits and they get +
                  {referralSummary.constants.creditsToReferred} once referral eligibility is met (
                  {referralSummary.constants.requiredAuditsForReward || 5}+ audits), with{' '}
                  {referralSummary.constants.paidRewardMultiplier || 3}x rewards if they upgrade.
                </p>
                <div className="mt-3 rounded-xl border border-white/10 bg-[#101726] px-3 py-2 text-xs break-all text-cyan-200 font-mono">
                  {buildReferralInviteLink(referralSummary.code)}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleShareInvite}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-cyan-300/25 bg-cyan-500/10 hover:bg-cyan-500/15 text-cyan-100 text-xs transition"
                  >
                    <Share2 className="h-3 w-3" /> Invite a Teammate
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-charcoal-light hover:bg-charcoal text-white text-xs transition"
                  >
                    <Copy className="h-3 w-3" /> Copy Invite Link
                  </button>
                  {inviteCopied && (
                    <span className="inline-flex items-center px-2 py-1 rounded-full border border-emerald-300/25 bg-emerald-500/10 text-emerald-200 text-[11px]">
                      {inviteCopyMessage || 'Copied!'}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Referrals', value: referralSummary.stats.totalReferrals },
                  { label: 'Granted', value: referralSummary.stats.granted },
                  { label: 'Pending', value: referralSummary.stats.pending },
                  { label: 'Credits Earned', value: referralSummary.stats.totalCreditsEarned },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-lg border border-white/10 bg-charcoal-light/40 px-3 py-2.5 text-center"
                  >
                    <p className="text-lg font-bold">{stat.value}</p>
                    <p className="text-[10px] uppercase tracking-wide text-white/50">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-white/50">Referral data unavailable right now.</p>
          )}
        </div>

        {/* ──── Sign Out ──── */}
        <div className="flex justify-center pt-2 pb-8">
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-white/10 text-white/60 hover:text-white hover:bg-red-500/15 hover:border-red-400/30 transition-colors text-sm"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>
      </div>
    </ThemeScope>
  );
}
