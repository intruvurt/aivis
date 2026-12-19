import React, { useState, useRef, useCallback, useEffect, useId } from 'react';
import { UrlInputWithPaste } from '../components/ui/UrlInputWithPaste.js';
import { useSwipeGesture } from '../hooks/useSwipeGesture.js';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore.js';
import { useSettingsStore } from '../stores/settingsStore.js';
import useFeatureStatus from '../hooks/useFeatureStatus.js';
import AdvancedFeaturesPanel from '../components/AdvancedFeaturesPanel.js';
import { hasConsent, revokeConsent, setConsentValue } from '../components/CookieConsent.js';
import { API_URL } from '../config.js';
import { apiFetch } from '../utils/api.js';
import { getDisplayAvatarUrl, getDisplayName, getIdentityInitials } from '../utils/userIdentity.js';
import NotificationPreferencesPanel from '../components/NotificationPreferencesPanel.js';
import MonitoringPausePanel from '../components/MonitoringPausePanel.js';
import AppPageFrame from '../components/AppPageFrame.js';
import toast from 'react-hot-toast';
import { persistAnalyticsConsentWithRetry } from '../lib/consentRetryQueue.js';
import { setOnboardingStep } from '../utils/onboardingTour.js';
import {
  Zap,
  Shield,
  Download,
  Trash2,
  Settings as SettingsIcon,
  Moon,
  Sun,
  Monitor,
  ChevronLeft,
  User,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Activity,
  RotateCcw,
  Upload,
  Loader2,
  Link2,
  Play,
  Trophy,
  Target,
  Gift,
  CreditCard,
  Globe,
  type LucideIcon,
} from 'lucide-react';
import SiteProfileForm from '../components/SiteProfileForm.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';

/* ================================================================== */
/*  Onboarding helper (inlined - OnboardingModal removed)              */
/* ================================================================== */
function resetOnboarding() {
  // The tour step lives on the user row (users.onboarding_step) with a
  // localStorage fallback; reset both, and the in-memory user, so the
  // Dashboard sees 'analyze' right away instead of the stored 'done'.
  setOnboardingStep('analyze');
  const auth = useAuthStore.getState();
  if (auth.user) auth.setUser({ ...auth.user, onboarding_step: 'analyze' });
}

/* ================================================================== */
/*  Toggle switch                                                      */
/* ================================================================== */
const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void }> = ({
  checked,
  onChange,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 focus-visible:ring-offset-2 focus-visible:ring-offset-white/0 ${
      checked ? 'bg-gradient-to-r from-white/28 to-white/15' : 'bg-charcoal/80'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-charcoal shadow-lg ring-0 transition duration-200 ease-in-out ${
        checked ? 'translate-x-5' : 'translate-x-0'
      }`}
    />
  </button>
);

/* ================================================================== */
/*  Styled building blocks                                             */
/* ================================================================== */

const SettingsPanel: React.FC<{
  children: React.ReactNode;
  className?: string;
  glow?: boolean;
}> = ({ children, className = '', glow = false }) => (
  <div
    className={`rounded-3xl border border-white/10 bg-white/[0.03] p-6 shadow-[0_20px_50px_rgba(0,0,0,0.2)] transition-all duration-200 md:p-8 ${
      glow ? 'shadow-[0_24px_60px_rgba(0,0,0,0.28)]' : ''
    } ${className}`}
  >
    {children}
  </div>
);

const SettingsSectionHeader: React.FC<{
  title: string;
  description: string;
  icon?: LucideIcon;
}> = ({ title, description, icon: Icon }) => (
  <div className="mb-6 flex items-start gap-3">
    {Icon && (
      <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
        <Icon className="h-5 w-5 text-orange-300" />
      </div>
    )}
    <div>
      <h2 className="text-lg font-semibold text-white tracking-tight">{title}</h2>
      <p className="text-sm text-white/60 mt-0.5">{description}</p>
    </div>
  </div>
);

const SettingRow: React.FC<{
  label: string;
  description?: string;
  children: React.ReactNode;
}> = ({ label, description, children }) => (
  <div className="flex items-center justify-between py-3.5 border-b border-white/10 last:border-0">
    <div className="pr-4">
      <div className="text-sm font-medium text-white">{label}</div>
      {description && <div className="text-xs text-white/60 mt-0.5">{description}</div>}
    </div>
    {children}
  </div>
);

const Divider: React.FC = () => <div className="my-5 h-px bg-white/10" />;

const SteelInput: React.FC<
  React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }
> = ({ label, hint, className = '', ...props }) => (
  <div>
    <label className="block text-sm font-medium text-white/80 mb-1.5">{label}</label>
    {props.type === 'url' ? (
      <UrlInputWithPaste
        {...props}
        className={`w-full px-4 py-2.5 rounded-xl border border-white/12 bg-charcoal text-white placeholder:text-white/55 focus:ring-2 focus:ring-white/35/40 focus:border-white/12 transition-all duration-200 text-sm ${className}`}
      />
    ) : (
      <input
        {...props}
        className={`w-full px-4 py-2.5 rounded-xl border border-white/12 bg-charcoal text-white placeholder:text-white/55 focus:ring-2 focus:ring-white/35/40 focus:border-white/12 transition-all duration-200 text-sm ${className}`}
      />
    )}
    {hint && <p className="text-xs text-white/55 mt-1">{hint}</p>}
  </div>
);

const SteelSelect: React.FC<React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }> = ({
  label,
  children,
  className = '',
  ...props
}) => (
  <div>
    <label className="block text-sm font-medium text-white/80 mb-1.5">{label}</label>
    <select
      {...props}
      className={`w-full px-4 py-2.5 rounded-xl border border-white/12 bg-charcoal text-white focus:ring-2 focus:ring-white/35/40 focus:border-white/12 transition-all duration-200 text-sm ${className}`}
    >
      {children}
    </select>
  </div>
);

/* ================================================================== */
/*  Sections - only what actually works                                */
/* ================================================================== */
const sections = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'site_profile', label: 'Site Profile', icon: Globe },
  { id: 'usage', label: 'Usage & Plan', icon: Activity },
  { id: 'appearance', label: 'Appearance', icon: Monitor },
  { id: 'privacy', label: 'Privacy & Data', icon: Shield },
  { id: 'advanced', label: 'Operator Mode', icon: Zap },
] as const;

type SectionId = (typeof sections)[number]['id'];

const SECTION_TOOLTIPS: Record<SectionId, string> = {
  profile: 'Identity, avatar, timezone, and account details',
  site_profile: 'Brand name, site type, and query generation settings',
  usage: 'Plan limits, milestones, and operational usage data',
  appearance: 'Theme, fonts, and visual interface preferences',
  privacy: 'Data retention, exports, and consent controls',
  advanced: 'Operator tools, integrations, and power-user actions',
};

const MAX_PROFILE_IMAGE_BYTES = 400 * 1024;

const GDPR_DATA_TABLE = [
  {
    dataClass: 'Profile identity',
    source: 'users, user_branding',
    retention: 'Until account deletion',
    action: 'Included in export, removed on account deletion',
  },
  {
    dataClass: 'Audit and citation history',
    source: 'audits, citation_tests, usage_daily',
    retention: 'Tier dependent history window',
    action: 'Included in export, removed on account deletion',
  },
  {
    dataClass: 'Automation configuration',
    source: 'api_keys, webhooks, scheduled_rescans',
    retention: 'Until revoked or account deletion',
    action: 'Included in export, revoked/removed on deletion',
  },
  {
    dataClass: 'Consent and compliance log',
    source: 'user_consents, security_audit_log',
    retention: 'Policy + legal retention rules',
    action: 'Consent exported; security log actor identity is scrubbed on deletion',
  },
  {
    dataClass: 'Account deletion dependency sweep',
    source: '35 cleanup tables + users row delete (auth deletion flow)',
    retention: 'Executed immediately on confirmed deletion request',
    action:
      'Explicit cleanup runs before final user delete; remaining linked data removed by cascade',
  },
] as const;

/* ================================================================== */
/*  MAIN COMPONENT                                                     */
/* ================================================================== */
const SettingsPage: React.FC = () => {
  const { user, token, logout, setUser } = useAuthStore();
  const s = useSettingsStore();
  const activeWorkspaceId = useWorkspaceStore((state) => state.activeWorkspaceId);
  const { status: featureStatus, loading: featureStatusLoading } = useFeatureStatus();
  const [searchParams] = useSearchParams();
  const [activeSection, setActiveSection] = useState<SectionId>('profile');
  const settingsContentRef = useRef<HTMLDivElement>(null);
  const sectionIds = sections.map((sec) => sec.id);
  const swipeSectionNext = useCallback(
    () =>
      setActiveSection((cur) => {
        const i = sectionIds.indexOf(cur);
        return i >= 0 && i < sectionIds.length - 1 ? sectionIds[i + 1] : cur;
      }),
    []
  );
  const swipeSectionPrev = useCallback(
    () =>
      setActiveSection((cur) => {
        const i = sectionIds.indexOf(cur);
        return i > 0 ? sectionIds[i - 1] : cur;
      }),
    []
  );
  useSwipeGesture(settingsContentRef, {
    onSwipeLeft: swipeSectionNext,
    onSwipeRight: swipeSectionPrev,
  });
  const settingsImportInputRef = useRef<HTMLInputElement>(null);
  const avatarUploadInputRef = useRef<HTMLInputElement>(null);
  const orgLogoUploadInputRef = useRef<HTMLInputElement>(null);
  const [gdprLoading, setGdprLoading] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState<boolean>(hasConsent());
  const themePickerLabelId = useId();
  const [clearAvatar, setClearAvatar] = useState(false);
  const [clearOrgLogo, setClearOrgLogo] = useState(false);

  // Local draft for profile fields - only committed on explicit Save
  const [profileDraft, setProfileDraft] = useState(() => ({ ...s.profile }));
  const updateDraft = (patch: Partial<typeof s.profile>) => {
    setProfileDirty(true);
    setProfileDraft((prev) => ({ ...prev, ...patch }));
  };

  const profileIdentity = {
    display_name: profileDraft.displayName,
    email: user?.email,
    avatarUrl: profileDraft.avatarUrl,
    orgLogoUrl: profileDraft.orgLogoUrl,
    orgFaviconUrl: profileDraft.orgFaviconUrl,
  };
  const settingsIdentity = {
    display_name: s.profile.displayName,
    email: user?.email,
    avatarUrl: s.profile.avatarUrl,
    orgLogoUrl: s.profile.orgLogoUrl,
    orgFaviconUrl: s.profile.orgFaviconUrl,
  };
  const profileDisplayAvatar = getDisplayAvatarUrl(profileIdentity);
  const settingsDisplayAvatar = getDisplayAvatarUrl(settingsIdentity);
  const profileInitials = getIdentityInitials(profileIdentity);
  const settingsDisplayName = getDisplayName(settingsIdentity);

  const isUploadedImageDataUrl = (value: string | null | undefined): boolean =>
    typeof value === 'string' && /^data:image\/(png|jpe?g|webp);base64,/i.test(value.trim());

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });

  const handleProfileImageUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    target: 'avatar' | 'orgLogo'
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      toast.error('Use a PNG, JPG, or WebP image');
      return;
    }

    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      toast.error('Images must be 400KB or smaller');
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (target === 'avatar') {
        setClearAvatar(false);
        updateDraft({ avatarUrl: dataUrl });
      } else {
        setClearOrgLogo(false);
        updateDraft({ orgLogoUrl: dataUrl });
      }
      toast.success(
        target === 'avatar' ? 'Avatar ready to save' : 'Organization logo ready to save'
      );
    } catch (error: any) {
      toast.error(error?.message || 'Failed to read image file');
    }
  };

  // Re-sync draft when store profile changes from external source (e.g. server load)
  const storeProfileRef = useRef(s.profile);
  useEffect(() => {
    if (storeProfileRef.current !== s.profile) {
      storeProfileRef.current = s.profile;
      setProfileDraft((prev) => ({ ...s.profile, ...prev }));
    }
  }, [s.profile]);

  useEffect(() => {
    const requested = (searchParams.get('section') || '').toLowerCase();
    if (requested === 'advanced') {
      setActiveSection('advanced');
    }
  }, [searchParams]);

  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === 'cookie-consent') {
        setAnalyticsConsent(hasConsent());
      }
    };

    const onConsentChanged = (): void => {
      setAnalyticsConsent(hasConsent());
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('aivis-consent-change', onConsentChanged);

    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('aivis-consent-change', onConsentChanged);
    };
  }, []);

  useEffect(() => {
    if (!token) return;

    const loadServerProfile = async () => {
      try {
        const base = (API_URL || '').replace(/\/+$/, '');
        const response = await apiFetch(`${base}/api/auth/profile`, {
          credentials: 'include',
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) return;

        const profile = payload?.data || {};
        const nextProfile: Partial<typeof s.profile> = {};

        if (typeof profile.name === 'string' && profile.name.trim()) {
          nextProfile.displayName = profile.name.trim();
        }
        if (Object.prototype.hasOwnProperty.call(profile, 'company')) {
          nextProfile.company = typeof profile.company === 'string' ? profile.company : '';
        }
        if (Object.prototype.hasOwnProperty.call(profile, 'business_type')) {
          nextProfile.businessType =
            typeof profile.business_type === 'string' ? profile.business_type : '';
        }
        if (Object.prototype.hasOwnProperty.call(profile, 'website')) {
          nextProfile.website = typeof profile.website === 'string' ? profile.website : '';
        }
        if (Object.prototype.hasOwnProperty.call(profile, 'bio')) {
          nextProfile.bio = typeof profile.bio === 'string' ? profile.bio : '';
        }
        if (Object.prototype.hasOwnProperty.call(profile, 'timezone')) {
          nextProfile.timezone = typeof profile.timezone === 'string' ? profile.timezone : 'UTC';
        }
        if (Object.prototype.hasOwnProperty.call(profile, 'language')) {
          nextProfile.language = typeof profile.language === 'string' ? profile.language : 'en-US';
        }

        nextProfile.avatarUrl =
          typeof profile.avatar_url === 'string' && profile.avatar_url.trim()
            ? profile.avatar_url
            : null;
        nextProfile.orgLogoUrl =
          typeof profile.org_logo_url === 'string' && profile.org_logo_url.trim()
            ? profile.org_logo_url
            : null;
        nextProfile.orgFaviconUrl =
          typeof profile.org_favicon_url === 'string' && profile.org_favicon_url.trim()
            ? profile.org_favicon_url
            : null;

        if (Object.keys(nextProfile).length > 0) {
          const state = useSettingsStore.getState();
          state.updateProfile(nextProfile);
          // Never clobber in-progress edits with background profile hydration.
          if (!profileDirty && !savingProfile) {
            setProfileDraft((prev) => ({ ...prev, ...nextProfile }));
          }
          setClearAvatar(false);
          setClearOrgLogo(false);
        }

        if (typeof profile.email_notifications === 'boolean') {
          useSettingsStore.getState().setEmailNotifications(profile.email_notifications);
        }

        // Brand and accent colors are stored in the workspace branding record
        // (plans with white-label). Read them back so this browser shows the
        // saved values and a profile save does not overwrite them with stale
        // local ones. Other plans get 403 here and keep the local values.
        try {
          const brandingRes = await apiFetch(`${base}/api/features/branding`, {
            credentials: 'include',
          });
          if (brandingRes.ok) {
            const brandingPayload = await brandingRes.json().catch(() => ({}));
            const branding = brandingPayload?.data;
            const colors: Partial<typeof s.profile> = {};
            if (typeof branding?.primary_color === 'string' && branding.primary_color) {
              colors.primaryColor = branding.primary_color;
            }
            if (typeof branding?.accent_color === 'string' && branding.accent_color) {
              colors.accentColor = branding.accent_color;
            }
            if (Object.keys(colors).length > 0) {
              useSettingsStore.getState().updateProfile(colors);
              if (!profileDirty && !savingProfile) {
                setProfileDraft((prev) => ({ ...prev, ...colors }));
              }
            }
          }
        } catch {
          // Non-blocking: keep local colors if branding is unavailable.
        }
        if (typeof profile.share_link_expiration_days === 'number') {
          useSettingsStore
            .getState()
            .setShareLinkExpirationDays(profile.share_link_expiration_days);
        }
      } catch {
        // Non-blocking: keep local preferences if profile fetch fails.
      }
    };

    void loadServerProfile();
  }, [token, profileDirty, savingProfile]);

  /* Debounced "saved" toast */
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifySaved = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      toast.success('Preferences saved', {
        icon: '',
        style: {
          background: 'rgba(22,26,38,0.92)',
          color: '#e2e8f0',
          border: '1px solid rgba(255,255,255,0.22)',
        },
      });
    }, 700);
  }, []);

  /* Export / Import - only real settings */
  const exportSettings = (): void => {
    const state = useSettingsStore.getState();
    const exportData = {
      theme: state.theme,
      fontSize: state.fontSize,
      compactMode: state.compactMode,
      touchMode: state.touchMode,
      showAnimations: state.showAnimations,
      profile: state.profile,
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aivis-settings-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Settings exported');
  };

  const importSettings = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target?.result as string);
        if (parsed.theme !== undefined) s.setTheme(parsed.theme);
        if (parsed.fontSize !== undefined) s.setFontSize(parsed.fontSize);
        if (parsed.compactMode !== undefined) s.setCompactMode(parsed.compactMode);
        if (parsed.touchMode !== undefined) s.setTouchMode(parsed.touchMode);
        if (parsed.showAnimations !== undefined) s.setShowAnimations(parsed.showAnimations);
        if (parsed.profile && typeof parsed.profile === 'object') {
          // Profile fields live on the server. Load them into the form and
          // let the user review and press Save, instead of changing only this
          // browser's copy (which the server value replaced on next load).
          updateDraft(parsed.profile);
          setActiveSection('profile');
          toast.success(
            'Display settings imported. Review your profile and press Save to keep it.'
          );
        } else {
          toast.success('Settings imported');
        }
      } catch {
        toast.error('Invalid settings file');
      }
    };
    reader.readAsText(file);
    // Reset input so same file can be re-imported
    event.target.value = '';
  };

  /* GDPR: Download all user data */
  const handleDataExport = async () => {
    setGdprLoading('export');
    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await apiFetch(`${base}/api/auth/data-export`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error(await res.text().catch(() => 'Export failed'));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aivis-data-export-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Data exported. Check your downloads.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to export data');
    } finally {
      setGdprLoading(null);
    }
  };

  const handleAccountDelete = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      toast.error('You must type "DELETE" exactly to confirm');
      return;
    }
    setGdprLoading('delete');
    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await apiFetch(`${base}/api/auth/account`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        let msg = 'Deletion failed';
        try {
          const parsed = JSON.parse(body);
          msg = parsed.error || parsed.message || msg;
        } catch {
          if (body) msg = body;
        }
        throw new Error(msg);
      }
      toast.success('Account deleted. Goodbye.');
      logout();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete account');
      setGdprLoading(null);
      setShowDeleteConfirm(false);
      setDeleteConfirmText('');
    }
  };

  const syncBrandingPreferences = async (): Promise<boolean> => {
    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const response = await apiFetch(`${base}/api/features/branding`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          company_name: (profileDraft.company || '').trim() || null,
          logo_url: (profileDraft.orgLogoUrl || '').trim() || null,
          primary_color: (profileDraft.primaryColor || '').trim() || '#f97316',
          accent_color: (profileDraft.accentColor || '').trim() || '#0ea5e9',
          tagline: (profileDraft.businessType || '').trim() || null,
          website_url: (profileDraft.website || '').trim() || null,
        }),
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  const saveProfileToServer = async (): Promise<void> => {
    if (!token) {
      toast.error('You must be signed in to save profile changes');
      return;
    }

    const name = (profileDraft.displayName || '').trim();
    if (!name) {
      toast.error('Display Name is required');
      return;
    }

    setSavingProfile(true);
    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const response = await apiFetch(`${base}/api/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          name,
          email: user?.email,
          company: (profileDraft.company || '').trim() || null,
          business_type: (profileDraft.businessType || '').trim() || null,
          website: (profileDraft.website || '').trim() || null,
          bio: (profileDraft.bio || '').trim() || null,
          avatar_url: isUploadedImageDataUrl(profileDraft.avatarUrl)
            ? null
            : (profileDraft.avatarUrl || '').trim() || null,
          avatar_data_url: isUploadedImageDataUrl(profileDraft.avatarUrl)
            ? profileDraft.avatarUrl
            : null,
          org_logo_url: isUploadedImageDataUrl(profileDraft.orgLogoUrl)
            ? null
            : (profileDraft.orgLogoUrl || '').trim() || null,
          org_logo_data_url: isUploadedImageDataUrl(profileDraft.orgLogoUrl)
            ? profileDraft.orgLogoUrl
            : null,
          clear_avatar: clearAvatar,
          clear_org_logo: clearOrgLogo,
          timezone: (profileDraft.timezone || '').trim() || null,
          language: (profileDraft.language || '').trim() || null,
          auto_enrich: true,
          email_notifications: s.emailNotifications,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = response.headers.get('retry-after') || '60';
          throw new Error(`Rate limited - please wait ${retryAfter}s and try again`);
        }
        throw new Error(payload?.error || 'Failed to save profile');
      }

      const updatedProfile = payload?.data || {};
      const updatedName = typeof updatedProfile?.name === 'string' ? updatedProfile.name : name;
      const mergedProfile: Partial<typeof s.profile> = {
        displayName: updatedName,
        company: typeof updatedProfile?.company === 'string' ? updatedProfile.company : '',
        businessType:
          typeof updatedProfile?.business_type === 'string'
            ? updatedProfile.business_type
            : profileDraft.businessType || '',
        website: typeof updatedProfile?.website === 'string' ? updatedProfile.website : '',
        bio: typeof updatedProfile?.bio === 'string' ? updatedProfile.bio : '',
        primaryColor: (profileDraft.primaryColor || '').trim() || '#f97316',
        accentColor: (profileDraft.accentColor || '').trim() || '#0ea5e9',
        timezone:
          typeof updatedProfile?.timezone === 'string'
            ? updatedProfile.timezone
            : profileDraft.timezone || 'UTC',
        language:
          typeof updatedProfile?.language === 'string'
            ? updatedProfile.language
            : profileDraft.language || 'en-US',
        avatarUrl:
          typeof updatedProfile?.avatar_url === 'string' && updatedProfile.avatar_url.trim()
            ? updatedProfile.avatar_url
            : null,
        orgLogoUrl:
          typeof updatedProfile?.org_logo_url === 'string' && updatedProfile.org_logo_url.trim()
            ? updatedProfile.org_logo_url
            : null,
        orgFaviconUrl:
          typeof updatedProfile?.org_favicon_url === 'string' &&
          updatedProfile.org_favicon_url.trim()
            ? updatedProfile.org_favicon_url
            : null,
      };
      s.updateProfile(mergedProfile);
      setProfileDraft((prev) => ({ ...prev, ...mergedProfile }));
      setProfileDirty(false);
      setClearAvatar(false);
      setClearOrgLogo(false);

      if (user) {
        setUser({
          ...user,
          name: updatedName,
          full_name: updatedName,
          display_name: updatedName,
          avatar_url: mergedProfile.avatarUrl || undefined,
          org_logo_url: mergedProfile.orgLogoUrl || undefined,
          org_favicon_url: mergedProfile.orgFaviconUrl || undefined,
          company: typeof updatedProfile?.company === 'string' ? updatedProfile.company : undefined,
          website: typeof updatedProfile?.website === 'string' ? updatedProfile.website : undefined,
        });
      }

      const enrichment = updatedProfile?.enrichment;
      const compSuggestions = updatedProfile?.competitor_suggestions;
      const brandingSynced = await syncBrandingPreferences();

      if (enrichment?.verified === true) {
        toast.success(
          `Profile saved and business verified (${enrichment.confidence_score}% confidence)`
        );
      } else if (brandingSynced) {
        toast.success('Profile and branding saved');
      } else {
        toast.success('Profile saved');
      }

      if (compSuggestions && compSuggestions.new_count > 0) {
        toast.success(
          `Found ${compSuggestions.new_count} potential competitor${compSuggestions.new_count === 1 ? '' : 's'} from your audit history! Check Competitor Tracking to review.`,
          { duration: 6000 }
        );
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const saveEmailNotificationPreference = async (enabled: boolean): Promise<void> => {
    if (!token) {
      toast.error('You must be signed in to update notification settings');
      return;
    }

    const fallbackName = (
      user?.display_name ||
      user?.full_name ||
      user?.email?.split('@')[0] ||
      'User'
    ).trim();
    const name = (s.profile.displayName || fallbackName).trim();

    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const response = await apiFetch(`${base}/api/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          name,
          email: user?.email,
          email_notifications: enabled,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'Failed to save notification preference');

      s.setEmailNotifications(enabled);
      toast.success(enabled ? 'Email updates enabled' : 'Email updates paused');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save notification preference');
    }
  };

  const saveShareLinkExpirationPreference = async (days: number): Promise<void> => {
    if (!token) {
      toast.error('You must be signed in to update share-link settings');
      return;
    }

    const fallbackName = (
      user?.display_name ||
      user?.full_name ||
      user?.email?.split('@')[0] ||
      'User'
    ).trim();
    const name = (s.profile.displayName || fallbackName).trim();
    const previousDays = s.shareLinkExpirationDays;
    s.setShareLinkExpirationDays(days);

    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const response = await apiFetch(`${base}/api/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          name,
          email: user?.email,
          share_link_expiration_days: days,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(payload?.error || 'Failed to save share-link expiration setting');

      const resolvedDays =
        typeof payload?.data?.share_link_expiration_days === 'number'
          ? payload.data.share_link_expiration_days
          : days;
      s.setShareLinkExpirationDays(resolvedDays);
      toast.success('Share-link expiration updated');
    } catch (err: any) {
      s.setShareLinkExpirationDays(previousDays);
      toast.error(err?.message || 'Failed to save share-link expiration setting');
    }
  };

  const navigate = useNavigate();

  /* ================================================================ */
  /*  RENDER                                                           */
  /* ================================================================ */
  return (
    <AppPageFrame
      icon={<SettingsIcon className="h-5 w-5 text-orange-300" />}
      title="Settings"
      subtitle="Profile, privacy, usage, and advanced platform configuration in one workspace."
      maxWidthClass="max-w-[96rem]"
    >
      <div className="flex flex-col gap-6 lg:flex-row">
        {/* ─── LEFT: Nav sidebar ─── */}
        <div className="lg:w-56 flex-shrink-0">
          <div className="sticky top-8 rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            {/* User mini-card */}
            <div className="mb-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.05] text-white text-sm font-bold">
                {settingsDisplayAvatar ? (
                  <img
                    src={settingsDisplayAvatar}
                    alt="Profile photo"
                    className="h-full w-full rounded-full object-cover"
                  />
                ) : (
                  getIdentityInitials(settingsIdentity)
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">{settingsDisplayName}</p>
                <p className="text-xs text-white/55 truncate">{user?.email}</p>
              </div>
            </div>

            <nav className="space-y-0.5">
              {sections.map((section) => {
                const Icon = section.icon;
                const active = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => setActiveSection(section.id)}
                    title={SECTION_TOOLTIPS[section.id]}
                    aria-current={active ? 'page' : undefined}
                    aria-label={`${section.label}. ${SECTION_TOOLTIPS[section.id]}`}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-200 text-left text-sm ${
                      active
                        ? 'border border-orange-300/30 bg-orange-400/10 text-white font-semibold'
                        : 'border border-transparent text-white/70 hover:bg-white/[0.04] hover:text-white'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-orange-300' : ''}`} />
                    {section.label}
                  </button>
                );
              })}
            </nav>

            {/* Utility actions */}
            <div className="mt-5 space-y-1 border-t border-white/10 pt-5">
              <Link
                to="/app/profile"
                title="Profile Home: account identity and profile settings"
                className="w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm text-white/70 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                <User className="w-4 h-4" /> Profile Home
              </Link>
              <Link
                to="/app/billing"
                title="Billing: plan, payment methods, and invoices"
                className="w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm text-white/70 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                <CreditCard className="w-4 h-4" /> Billing
              </Link>
              <button
                onClick={exportSettings}
                className="w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm text-white/70 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                <Download className="w-4 h-4" /> Export Settings
              </button>
              <button
                onClick={() => settingsImportInputRef.current?.click()}
                className="w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm text-white/70 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                <Upload className="w-4 h-4" /> Import Settings
                <input
                  ref={settingsImportInputRef}
                  type="file"
                  accept=".json"
                  onChange={importSettings}
                  className="hidden"
                />
              </button>
              <button
                onClick={() => {
                  if (
                    confirm(
                      'Reset display settings on this browser (theme, font size, layout, animations) to defaults? Your profile, notifications and account settings are not changed.'
                    )
                  ) {
                    const keepProfile = useSettingsStore.getState().profile;
                    s.resetSettings();
                    // Profile is server-backed; keep the loaded copy.
                    useSettingsStore.getState().updateProfile(keepProfile);
                    toast.success('Display settings reset to defaults');
                  }
                }}
                className="w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm text-white/80 transition-colors hover:bg-white/[0.04]"
              >
                <RotateCcw className="w-4 h-4" /> Reset All
              </button>
            </div>
          </div>
        </div>

        {/* ─── RIGHT: Content ─── */}
        <div ref={settingsContentRef} className="flex-1 min-w-0 space-y-6">
          {/* ============================== USAGE & PLAN ============================== */}
          {activeSection === 'usage' && (
            <>
              <MonitoringPausePanel />
              <p className="text-xs text-white/60">
                Add, edit or remove each monitor, choose quick check or full audit, and pick email, in-app, Slack or webhook alerts on the{' '}
                <Link to="/app/monitors" className="text-cyan-200 underline">Monitors page</Link>.
              </p>
              <SettingsPanel glow>
                <SettingsSectionHeader
                  icon={Activity}
                  title="Usage & Plan"
                  description="Your current plan, monthly scan usage, and available credits"
                />

                {/* Current plan */}
                <div className="mb-6 flex items-center justify-between rounded-xl border border-white/10 bg-charcoal-deep px-5 py-4">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-white/45 mb-1">
                      Current Plan
                    </p>
                    <p className="text-base font-semibold text-white capitalize">
                      {featureStatus?.tier ?? user?.tier ?? 'observer'}
                    </p>
                  </div>
                  <Link
                    to="/app/billing"
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                  >
                    <Zap className="h-3.5 w-3.5 text-amber-400" />
                    Manage Plan
                  </Link>
                </div>

                {/* Monthly scan usage */}
                <div className="mb-5">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-medium text-white/80">Monthly Scans</p>
                    <p className="text-sm font-semibold text-white">
                      {featureStatus?.usage?.usedThisMonth ?? 0}
                      <span className="text-white/45 font-normal">
                        /{featureStatus?.usage?.monthlyLimit ?? '-'}
                      </span>
                    </p>
                  </div>
                  <div className="h-2 rounded-full bg-charcoal-deep overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-white/40 to-white/20 transition-all duration-500"
                      style={{
                        width: `${
                          featureStatus?.usage?.monthlyLimit
                            ? Math.min(
                                100,
                                Math.round(
                                  ((featureStatus.usage.usedThisMonth ?? 0) /
                                    featureStatus.usage.monthlyLimit) *
                                    100
                                )
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-white/45">
                    {featureStatus?.usage?.remainingThisMonth ?? '-'} scans remaining this month
                  </p>
                </div>

                {/* Pack credits */}
                <div className="rounded-xl border border-white/10 bg-charcoal px-5 py-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-white/45 mb-1">
                      Pack Credits
                    </p>
                    <p className="text-2xl font-bold text-white">
                      {featureStatus?.credits?.packCreditsRemaining ?? 0}
                    </p>
                    <p className="text-xs text-white/45 mt-0.5">Roll over - never expire</p>
                  </div>
                  <Link
                    to="/pricing?intent=credits"
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-xs font-medium text-amber-200 hover:bg-amber-400/20 transition-colors"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Buy Credits
                  </Link>
                </div>

                {/* Referral credits */}
                {(featureStatus?.credits?.referralCreditsEarnedTotal ?? 0) > 0 && (
                  <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-5 py-3 flex items-center gap-3">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0" />
                    <p className="text-sm text-white/75">
                      <span className="font-semibold text-emerald-300">
                        {featureStatus?.credits?.referralCreditsEarnedTotal}
                      </span>{' '}
                      referral credits earned in total
                    </p>
                  </div>
                )}
              </SettingsPanel>

              {/* ── Milestones ── */}
              <SettingsPanel>
                <SettingsSectionHeader
                  icon={Trophy}
                  title="Milestones"
                  description="Earn free credits by reaching platform milestones"
                />

                {/* Unlocked milestones */}
                {(featureStatus?.milestones?.unlocked?.length ?? 0) > 0 && (
                  <div className="mb-5">
                    <p className="text-xs uppercase tracking-wider text-white/45 mb-3">Unlocked</p>
                    <div className="space-y-2">
                      {featureStatus!.milestones!.unlocked!.map((m) => {
                        const def = featureStatus?.milestones?.next?.find((n) => n.key === m.key);
                        return (
                          <div
                            key={m.key}
                            className="flex items-center gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-2.5"
                          >
                            <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {def?.label || m.key.replace(/_/g, ' ')}
                              </p>
                            </div>
                            <span className="text-xs font-semibold text-emerald-300">
                              +{m.creditsAwarded} credits
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    {(featureStatus?.milestones?.totalCreditsEarned ?? 0) > 0 && (
                      <p className="mt-2 text-xs text-emerald-300/70">
                        Total milestone credits earned:{' '}
                        <span className="font-semibold">
                          {featureStatus?.milestones?.totalCreditsEarned}
                        </span>
                      </p>
                    )}
                  </div>
                )}

                {/* Next milestones */}
                {(featureStatus?.milestones?.next?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-xs uppercase tracking-wider text-white/45 mb-3">
                      {(featureStatus?.milestones?.unlocked?.length ?? 0) > 0
                        ? 'Up Next'
                        : 'Available Milestones'}
                    </p>
                    <div className="space-y-2">
                      {featureStatus!.milestones!.next!.slice(0, 5).map((m) => (
                        <div
                          key={m.key}
                          className="flex items-center gap-3 rounded-lg border border-white/8 bg-charcoal-deep px-4 py-2.5"
                        >
                          <Target className="h-4 w-4 text-white/30 flex-shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-white/80 truncate">{m.label}</p>
                            <p className="text-xs text-white/40 truncate">{m.description}</p>
                          </div>
                          <span className="flex items-center gap-1 text-xs font-semibold text-amber-300/80">
                            <Gift className="h-3 w-3" />+{m.creditReward}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!featureStatus?.milestones?.unlocked?.length &&
                  !featureStatus?.milestones?.next?.length && (
                    <p className="text-sm text-white/40 text-center py-4">
                      {featureStatusLoading
                        ? 'Loading milestones\u2026'
                        : 'No milestones unlocked yet. Keep using the platform to earn credits!'}
                    </p>
                  )}
              </SettingsPanel>

              {/* ── Tool Credit Costs ── */}
              {featureStatus?.toolUsage && (
                <SettingsPanel>
                  <SettingsSectionHeader
                    icon={Zap}
                    title="Tool Credits"
                    description="Free monthly allowances and per-use credit costs"
                  />
                  <div className="space-y-2">
                    {Object.entries(featureStatus.toolUsage).map(([action, info]) => {
                      const label = action
                        .replace(/_/g, ' ')
                        .replace(/\b\w/g, (c) => c.toUpperCase());
                      const pctUsed =
                        info.freeAllowance > 0
                          ? Math.min(100, Math.round((info.used / info.freeAllowance) * 100))
                          : 100;
                      return (
                        <div
                          key={action}
                          className="rounded-lg border border-white/8 bg-charcoal-deep px-4 py-3"
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <p className="text-sm font-medium text-white/80">{label}</p>
                            <div className="flex items-center gap-3 text-xs">
                              {info.freeAllowance > 0 && (
                                <span className="text-white/50">
                                  {info.freeRemaining}/{info.freeAllowance} free
                                </span>
                              )}
                              <span className="text-amber-300/80 font-semibold">
                                {info.creditCost} credit{info.creditCost !== 1 ? 's' : ''}/use
                              </span>
                            </div>
                          </div>
                          {info.freeAllowance > 0 && (
                            <div className="h-1.5 rounded-full bg-charcoal overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  pctUsed >= 100 ? 'bg-amber-400/60' : 'bg-white/25'
                                }`}
                                style={{ width: `${pctUsed}%` }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-xs text-white/40">
                    Free uses reset monthly. After exhaustion, credits are deducted per use.
                  </p>
                </SettingsPanel>
              )}
            </>
          )}

          {/* ============================== PROFILE ============================== */}
          {activeSection === 'profile' && (
            <>
              <SettingsPanel glow>
                <SettingsSectionHeader
                  icon={User}
                  title="Profile"
                  description="Your identity across the platform"
                />

                <div className="mb-6 flex justify-end">
                  <button
                    onClick={() => {
                      void saveProfileToServer();
                    }}
                    disabled={savingProfile}
                    className="text-sm px-4 py-2.5 rounded-full bg-charcoal border border-white/10 text-white/80 hover:bg-charcoal-deep hover:text-white transition-colors font-medium flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {savingProfile ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    Save Profile
                  </button>
                </div>

                <div className="flex flex-col items-start gap-6 mb-6">
                  {/* Avatar */}
                  <div className="flex flex-col items-center gap-2 w-full">
                    <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-white/28 to-white/15 text-white text-2xl font-bold shadow-xl shadow-white/20 ring-2 ring-white/10 overflow-hidden">
                      {profileDisplayAvatar ? (
                        <img
                          src={profileDisplayAvatar}
                          alt="Profile avatar"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        profileInitials
                      )}
                    </div>
                    <div className="mt-3 grid w-full gap-3 sm:grid-cols-2">
                      <div className="rounded-2xl border border-white/10 bg-charcoal-deep/70 p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/45">
                          Personal Avatar
                        </p>
                        <p className="mt-1 text-xs text-white/55">
                          Used first. PNG, JPG, or WebP. Max 400KB.
                        </p>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() => avatarUploadInputRef.current?.click()}
                            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                          >
                            <Upload className="h-3.5 w-3.5" /> Upload Avatar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              updateDraft({ avatarUrl: null });
                              setClearAvatar(true);
                            }}
                            className="rounded-full border border-white/10 px-3 py-2 text-xs font-medium text-white/55 hover:text-white transition-colors"
                          >
                            Use Org Logo
                          </button>
                        </div>
                        <input
                          ref={avatarUploadInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(event) => {
                            void handleProfileImageUpload(event, 'avatar');
                          }}
                        />
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-charcoal-deep/70 p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/45">
                          Organization Logo
                        </p>
                        <p className="mt-1 text-xs text-white/55">
                          Used whenever no personal avatar exists. Separate from workspace branding.
                        </p>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() => orgLogoUploadInputRef.current?.click()}
                            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                          >
                            <Upload className="h-3.5 w-3.5" /> Upload Logo
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              updateDraft({ orgLogoUrl: null });
                              setClearOrgLogo(true);
                            }}
                            className="rounded-full border border-white/10 px-3 py-2 text-xs font-medium text-white/55 hover:text-white transition-colors"
                          >
                            Clear Logo
                          </button>
                        </div>
                        <input
                          ref={orgLogoUploadInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(event) => {
                            void handleProfileImageUpload(event, 'orgLogo');
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 w-full">
                    <SteelInput
                      label="Display Name"
                      placeholder="Your name"
                      value={profileDraft.displayName}
                      onChange={(e) => updateDraft({ displayName: e.target.value })}
                    />
                    <SteelInput
                      label="Organization"
                      placeholder="Company or brand"
                      value={profileDraft.company}
                      onChange={(e) => updateDraft({ company: e.target.value })}
                    />
                    <SteelSelect
                      label="Business Type"
                      value={profileDraft.businessType || ''}
                      onChange={(e) => updateDraft({ businessType: e.target.value })}
                    >
                      <option value="">Select business type</option>
                      <option value="SaaS">SaaS</option>
                      <option value="Agency">Agency</option>
                      <option value="Ecommerce">Ecommerce</option>
                      <option value="Marketplace">Marketplace</option>
                      <option value="Media">Media / Publisher</option>
                      <option value="LocalBusiness">Local Business</option>
                      <option value="Enterprise">Enterprise</option>
                      <option value="Other">Other</option>
                    </SteelSelect>
                    <div className="grid grid-cols-2 gap-3">
                      <SteelInput
                        label="Brand Color"
                        type="color"
                        value={profileDraft.primaryColor || '#f97316'}
                        onChange={(e) => updateDraft({ primaryColor: e.target.value })}
                      />
                      <SteelInput
                        label="Accent Color"
                        type="color"
                        value={profileDraft.accentColor || '#0ea5e9'}
                        onChange={(e) => updateDraft({ accentColor: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-white/80 mb-1.5">Bio</label>
                    <textarea
                      value={profileDraft.bio}
                      onChange={(e) => updateDraft({ bio: e.target.value })}
                      placeholder="A brief bio about yourself or your brand…"
                      rows={3}
                      className="w-full px-4 py-2.5 rounded-xl border border-white/12 bg-charcoal text-white placeholder:text-white/55 focus:ring-2 focus:ring-white/35/40 focus:border-white/12 transition-all duration-200 text-sm resize-none"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <SteelInput
                      label="Website"
                      placeholder="https://yoursite.com"
                      type="url"
                      value={profileDraft.website}
                      onChange={(e) => updateDraft({ website: e.target.value })}
                    />
                    <div className="rounded-2xl border border-white/10 bg-charcoal-deep/60 px-4 py-3">
                      <p className="text-sm font-medium text-white">Display Image Routing</p>
                      <p className="mt-1 text-xs text-white/55">
                        The app now resolves identity as personal avatar, then organization logo,
                        then site favicon, then initials. Billing confirmation is tracked separately
                        from team and workspace administration.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <SteelSelect
                      label="Timezone"
                      value={profileDraft.timezone}
                      onChange={(e) => updateDraft({ timezone: e.target.value })}
                    >
                      {[
                        'UTC',
                        'America/New_York',
                        'America/Chicago',
                        'America/Denver',
                        'America/Los_Angeles',
                        'America/Anchorage',
                        'Pacific/Honolulu',
                        'Europe/London',
                        'Europe/Berlin',
                        'Europe/Paris',
                        'Europe/Moscow',
                        'Asia/Dubai',
                        'Asia/Kolkata',
                        'Asia/Shanghai',
                        'Asia/Tokyo',
                        'Asia/Seoul',
                        'Australia/Sydney',
                        'Pacific/Auckland',
                      ].map((tz) => (
                        <option key={tz} value={tz}>
                          {tz.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </SteelSelect>
                    <SteelSelect
                      label="Language"
                      value={profileDraft.language}
                      onChange={(e) => updateDraft({ language: e.target.value })}
                    >
                      {[
                        { code: 'en-US', name: 'English (US)' },
                        { code: 'en-GB', name: 'English (UK)' },
                        { code: 'es-ES', name: 'Español' },
                        { code: 'fr-FR', name: 'Français' },
                        { code: 'de-DE', name: 'Deutsch' },
                        { code: 'pt-BR', name: 'Português (BR)' },
                        { code: 'ja-JP', name: '日本語' },
                        { code: 'zh-CN', name: '中文 (简体)' },
                        { code: 'ko-KR', name: '한국어' },
                      ].map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.name}
                        </option>
                      ))}
                    </SteelSelect>
                  </div>
                </div>
              </SettingsPanel>

              {/* Account Info */}
              <SettingsPanel>
                <SettingsSectionHeader
                  icon={Shield}
                  title="Account"
                  description="Your account details and subscription"
                />
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="flex items-center gap-3 p-4 rounded-xl bg-charcoal-light border border-white/10">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-charcoal">
                      <Sparkles className="w-5 h-5 text-white/85" />
                    </div>
                    <div>
                      <p className="text-xs text-white/60 uppercase tracking-wider font-medium">
                        Email
                      </p>
                      <p className="text-sm font-medium text-white truncate max-w-[160px]">
                        {user?.email || 'N/A'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-4 rounded-xl bg-charcoal-light border border-white/10">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-charcoal">
                      <Sparkles className="w-5 h-5 text-white/80" />
                    </div>
                    <div>
                      <p className="text-xs text-white/60 uppercase tracking-wider font-medium">
                        Plan
                      </p>
                      <p className="text-sm font-semibold text-white capitalize">
                        {user?.tier || 'Observer'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-4 rounded-xl bg-charcoal-light border border-white/10">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-charcoal">
                      <Activity className="w-5 h-5 text-white/80" />
                    </div>
                    <div>
                      <p className="text-xs text-white/60 uppercase tracking-wider font-medium">
                        Status
                      </p>
                      <p className="text-sm font-medium text-white flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-white/80" /> Active
                      </p>
                    </div>
                  </div>
                </div>
              </SettingsPanel>
            </>
          )}

          {/* ============================== APPEARANCE ============================== */}
          {activeSection === 'appearance' && (
            <SettingsPanel glow>
              <SettingsSectionHeader
                icon={Monitor}
                title="Appearance"
                description="Theme, font size, and visual preferences"
              />

              {/* Theme picker */}
              <div className="mb-6">
                <label
                  id={themePickerLabelId}
                  className="block text-sm font-medium text-white/80 mb-3"
                >
                  Theme
                </label>
                <div
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                  role="radiogroup"
                  aria-labelledby={themePickerLabelId}
                >
                  {(
                    [
                      {
                        value: 'light' as const,
                        label: 'Light',
                        icon: Sun,
                        desc: 'Bright & clean',
                      },
                      { value: 'dark' as const, label: 'Dark', icon: Moon, desc: 'Easy on eyes' },
                      {
                        value: 'system' as const,
                        label: 'System',
                        icon: Monitor,
                        desc: 'Light on public, dark in app',
                      },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = s.theme === t.value;
                    const themeOrder = ['light', 'dark', 'system'] as const;
                    const currentIndex = themeOrder.indexOf(t.value);

                    const selectThemeAtIndex = (nextIndex: number) => {
                      const wrapped = (nextIndex + themeOrder.length) % themeOrder.length;
                      const nextTheme = themeOrder[wrapped];
                      s.setTheme(nextTheme);
                      notifySaved();
                      const target = document.querySelector<HTMLButtonElement>(
                        `[data-theme-option="${nextTheme}"]`
                      );
                      target?.focus();
                    };

                    return (
                      <button
                        key={t.value}
                        type="button"
                        data-theme-option={t.value}
                        onClick={() => {
                          s.setTheme(t.value);
                          notifySaved();
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                            event.preventDefault();
                            selectThemeAtIndex(currentIndex + 1);
                          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                            event.preventDefault();
                            selectThemeAtIndex(currentIndex - 1);
                          } else if (event.key === 'Home') {
                            event.preventDefault();
                            selectThemeAtIndex(0);
                          } else if (event.key === 'End') {
                            event.preventDefault();
                            selectThemeAtIndex(themeOrder.length - 1);
                          }
                        }}
                        role="radio"
                        aria-checked={active ? 'true' : 'false'}
                        aria-label={`${t.label} theme`}
                        tabIndex={active ? 0 : -1}
                        title={
                          t.value === 'system'
                            ? 'Match your operating system appearance preference'
                            : `Use ${t.label.toLowerCase()} mode`
                        }
                        className={`relative flex flex-col items-center gap-2 p-5 rounded-xl border-2 transition-all duration-200 ${
                          active
                            ? 'border-white/12 bg-gradient-to-b from-white/28 to-white/15 ring-1 ring-white/35/30 shadow-md shadow-white/20'
                            : 'border-white/14 hover:border-white/12 hover:bg-charcoal-light'
                        }`}
                      >
                        {active && (
                          <div className="absolute top-2 right-2">
                            <CheckCircle2 className="w-4 h-4 text-white/85" />
                          </div>
                        )}
                        <Icon className={`w-7 h-7 ${active ? 'text-white/85' : 'text-white/55'}`} />
                        <span
                          className={`text-sm font-semibold ${active ? 'text-white/85' : 'text-white/70'}`}
                        >
                          {t.label}
                        </span>
                        <span className="text-xs text-white/55">{t.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <Divider />

              {/* Font size */}
              <div className="mb-6">
                <label className="block text-sm font-medium text-white/80 mb-3">Font Size</label>
                <div className="flex gap-2">
                  {(
                    [
                      { size: 'small' as const, label: 'Sm', sample: 'Aa' },
                      { size: 'medium' as const, label: 'Md', sample: 'Aa' },
                      { size: 'large' as const, label: 'Lg', sample: 'Aa' },
                    ] as const
                  ).map((f) => {
                    const active = s.fontSize === f.size;
                    return (
                      <button
                        key={f.size}
                        onClick={() => {
                          s.setFontSize(f.size);
                          notifySaved();
                        }}
                        className={`flex flex-col items-center gap-1 px-5 py-3 rounded-xl text-sm font-medium transition-all duration-200 ${
                          active
                            ? 'bg-gradient-to-r from-white/28 to-white/15 text-white shadow-md shadow-white/20'
                            : 'bg-charcoal-light text-white/70 hover:bg-charcoal-light/60 border border-transparent hover:border-white/12'
                        }`}
                      >
                        <span
                          className={
                            f.size === 'small'
                              ? 'text-xs'
                              : f.size === 'large'
                                ? 'text-lg'
                                : 'text-sm'
                          }
                        >
                          {f.sample}
                        </span>
                        <span className="text-xs opacity-80">{f.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <Divider />

              <SettingRow label="Compact Mode" description="Reduce spacing for denser layouts">
                <Toggle
                  checked={s.compactMode}
                  onChange={(v) => {
                    s.setCompactMode(v);
                    notifySaved();
                  }}
                />
              </SettingRow>
              <SettingRow
                label="Touch Mode"
                description="Enlarge tap targets and spacing for tablet/touch devices"
              >
                <select
                  value={s.touchMode}
                  onChange={(e) => {
                    s.setTouchMode(e.target.value as 'auto' | 'on' | 'off');
                    notifySaved();
                  }}
                  className="h-9 rounded-lg border border-white/10 bg-charcoal px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="on">Always on</option>
                  <option value="off">Always off</option>
                </select>
              </SettingRow>
              <SettingRow
                label="Show Animations"
                description="Enable smooth transitions and effects"
              >
                <Toggle
                  checked={s.showAnimations}
                  onChange={(v) => {
                    s.setShowAnimations(v);
                    notifySaved();
                  }}
                />
              </SettingRow>
              <SettingRow
                label="Evidence Widget"
                description="Show the floating evidence/context widget overlay. Off by default (it does not cover page content unless you enable it)."
              >
                <Toggle
                  checked={s.showEvidenceWidget}
                  onChange={(v) => {
                    s.setShowEvidenceWidget(v);
                    notifySaved();
                  }}
                />
              </SettingRow>
            </SettingsPanel>
          )}

          {/* ============================== PRIVACY & DATA ============================== */}
          {activeSection === 'privacy' && (
            <SettingsPanel glow>
              <SettingsSectionHeader
                icon={Shield}
                title="Privacy & Data"
                description="Data management, export, and account controls"
              />

              <div className="p-5 rounded-xl bg-gradient-to-r from-white/5 to-white/[0.02] border border-white/10 mb-6">
                <div className="flex items-center gap-2 mb-3">
                  <Shield className="w-4 h-4 text-white/80" />
                  <h3 className="text-sm font-semibold text-white">Analytics Consent</h3>
                </div>
                <p className="text-xs text-white/60 mb-4 leading-relaxed">
                  Consent status:{' '}
                  {analyticsConsent
                    ? 'Accepted (analytics enabled)'
                    : 'Essential only (analytics disabled)'}
                  .
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={() => {
                      setConsentValue('accepted');
                      void persistAnalyticsConsentWithRetry({
                        status: 'accepted',
                        surface: 'settings_privacy',
                      });
                      setAnalyticsConsent(true);
                      s.setShareAnalytics(true);
                      toast.success('Analytics consent enabled');
                    }}
                    className="text-sm px-4 py-2.5 rounded-full bg-charcoal border border-white/10 text-white/80 hover:bg-charcoal-deep hover:text-white transition-colors font-medium"
                  >
                    Enable Analytics
                  </button>
                  <button
                    onClick={() => {
                      setConsentValue('dismissed');
                      void persistAnalyticsConsentWithRetry({
                        status: 'declined',
                        surface: 'settings_privacy',
                      });
                      setAnalyticsConsent(false);
                      s.setShareAnalytics(false);
                      toast.success('Analytics disabled (essential only)');
                    }}
                    className="text-sm px-4 py-2.5 rounded-full bg-charcoal border border-white/10 text-white/80 hover:bg-charcoal-deep hover:text-white transition-colors font-medium"
                  >
                    Essential Only
                  </button>
                  <button
                    onClick={() => {
                      revokeConsent();
                      void persistAnalyticsConsentWithRetry({
                        status: 'revoked',
                        surface: 'settings_privacy',
                      });
                      setAnalyticsConsent(false);
                      s.setShareAnalytics(false);
                      window.AiVisConsent?.open?.();
                      toast.success('Consent reset. Choose again from the banner.');
                    }}
                    className="text-sm px-4 py-2.5 rounded-full bg-charcoal border border-white/10 text-white/80 hover:bg-charcoal-deep hover:text-white transition-colors font-medium"
                  >
                    Reset Consent
                  </button>
                </div>
              </div>

              {/* GDPR Actions */}
              <div className="p-5 rounded-xl bg-gradient-to-r from-white/5 to-white/[0.02] border border-white/10 mb-6">
                <div className="flex items-center gap-2 mb-4">
                  <Link2 className="w-4 h-4 text-white/80" />
                  <h3 className="text-sm font-semibold text-white">Public Share Link Expiration</h3>
                </div>
                <p className="text-xs text-white/60 mb-4 leading-relaxed">
                  Each time you copy a public share link, a new link is generated and the previous
                  one is superseded. Choose how long previously issued links remain accessible
                  before they expire.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {(
                    [
                      { label: 'Never expire', value: 0 },
                      { label: '7 days', value: 7 },
                      { label: '14 days', value: 14 },
                      { label: '30 days', value: 30 },
                      { label: '90 days', value: 90 },
                    ] as const
                  ).map((opt) => {
                    const active = s.shareLinkExpirationDays === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          void saveShareLinkExpirationPreference(opt.value);
                        }}
                        className={`text-sm px-3.5 py-2 rounded-full border font-medium transition-colors ${
                          active
                            ? 'border-white/30 bg-white/15 text-white shadow-sm'
                            : 'border-white/10 bg-charcoal text-white/65 hover:text-white hover:bg-charcoal-deep'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-[11px] text-white/45">
                  {s.shareLinkExpirationDays === 0
                    ? 'Previously issued links will remain valid indefinitely until you generate a new one.'
                    : `Previously issued links will expire ${s.shareLinkExpirationDays} days after being superseded by a new copy.`}
                </p>
              </div>

              {/* GDPR Actions (legacy label kept for existing DOM structure) */}
              <div className="p-5 rounded-xl bg-gradient-to-r from-white/5 to-white/[0.02] border border-white/10 mb-6">
                <div className="mb-5">
                  <p className="mb-3 text-xs text-white/60">
                    These are account-wide switches. Alerts from each monitor (rescans, competitors, citation checks,
                    Brand Check) are chosen per monitor on the{' '}
                    <Link to="/app/monitors" className="text-cyan-200 underline">Monitors page</Link>.
                  </p>
                  <NotificationPreferencesPanel />
                </div>
                <div className="flex items-center gap-2 mb-3">
                  <AlertCircle className="w-4 h-4 text-white/80" />
                  <h3 className="text-sm font-semibold text-white">Data Management (GDPR)</h3>
                </div>
                <p className="text-xs text-white/60 mb-4 leading-relaxed">
                  Download a complete copy of all your data (audits, analytics, competitors,
                  citations, settings), or permanently delete your account and all associated data.
                  Account deletion cannot be undone.
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={handleDataExport}
                    disabled={gdprLoading === 'export'}
                    className="text-sm px-4 py-2.5 rounded-full bg-charcoal border border-white/10 text-white/80 hover:bg-charcoal-deep hover:text-white transition-colors font-medium flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {gdprLoading === 'export' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    Download My Data
                  </button>
                  {!showDeleteConfirm ? (
                    <button
                      onClick={() => setShowDeleteConfirm(true)}
                      disabled={gdprLoading === 'delete'}
                      className="text-sm px-4 py-2.5 rounded-full bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 transition-colors font-medium flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete Account & All Data
                    </button>
                  ) : (
                    <div className="w-full mt-3 p-4 rounded-xl bg-red-500/10 border border-red-500/30">
                      <p className="text-xs text-red-400 font-semibold mb-2">
                        This will permanently delete your account and ALL data. This cannot be
                        undone.
                      </p>
                      <p className="text-xs text-white/60 mb-3">
                        Type <span className="font-mono font-bold text-white">DELETE</span> to
                        confirm:
                      </p>
                      <input
                        type="text"
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAccountDelete();
                        }}
                        placeholder="Type DELETE here"
                        autoFocus
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        className="w-full mb-3 px-3 py-2 rounded-lg bg-charcoal border border-white/10 text-white text-sm placeholder-white/30 focus:outline-none focus:border-red-500/50"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            setShowDeleteConfirm(false);
                            setDeleteConfirmText('');
                          }}
                          disabled={gdprLoading === 'delete'}
                          className="text-xs px-3 py-1.5 rounded-full border border-white/10 text-white/60 hover:text-white transition-colors disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={handleAccountDelete}
                          disabled={
                            gdprLoading === 'delete' ||
                            deleteConfirmText.trim().toUpperCase() !== 'DELETE'
                          }
                          className="text-xs px-3 py-1.5 rounded-full bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                        >
                          {gdprLoading === 'delete' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-5 rounded-xl bg-gradient-to-r from-white/5 to-white/[0.02] border border-white/10 mb-6">
                <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                  <h3 className="text-sm font-semibold text-white">
                    GDPR Data Map Consistency Table
                  </h3>
                  <a
                    href="/api/compliance/policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-white/70 underline decoration-white/20 underline-offset-2 hover:text-white"
                    title="Live compliance policy contract exposed by the API"
                  >
                    Open policy contract
                  </a>
                </div>
                <div className="overflow-x-auto rounded-lg border border-white/10">
                  <table className="min-w-full text-xs text-white/80">
                    <thead className="bg-white/5 text-white/55 uppercase tracking-[0.12em]">
                      <tr>
                        <th className="px-3 py-2 text-left">Data Class</th>
                        <th className="px-3 py-2 text-left">Primary Source</th>
                        <th className="px-3 py-2 text-left">Retention</th>
                        <th className="px-3 py-2 text-left">User Action Path</th>
                      </tr>
                    </thead>
                    <tbody>
                      {GDPR_DATA_TABLE.map((row) => (
                        <tr key={row.dataClass} className="border-t border-white/10 align-top">
                          <td className="px-3 py-2 font-medium text-white">{row.dataClass}</td>
                          <td className="px-3 py-2">{row.source}</td>
                          <td className="px-3 py-2">{row.retention}</td>
                          <td className="px-3 py-2">{row.action}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <Divider />

              <p className="text-xs text-white/50 leading-relaxed">
                Visual preferences (theme, font size, compact mode, animations) are stored locally
                in your browser. Audit history, account data, and feature configurations are stored
                server-side and included in GDPR data exports. Your email preferences and share-link
                expiry settings are saved to your account.
              </p>
            </SettingsPanel>
          )}

          {/* ============================== SITE PROFILE ============================== */}
          {activeSection === 'site_profile' && (
            <SettingsPanel>
              <SettingsSectionHeader
                icon={Globe}
                title="Site Profile"
                description="Tell the pipeline who you are so it generates the right queries, recognises your brand in AI answers, and stops misclassifying your site type."
              />
              {activeWorkspaceId ? (
                <SiteProfileForm workspaceId={activeWorkspaceId} />
              ) : (
                <p className="text-sm text-white/40">
                  No active workspace. Switch to a workspace to configure its site profile.
                </p>
              )}
            </SettingsPanel>
          )}

          {/* ============================== ADVANCED ============================== */}
          {activeSection === 'advanced' && (
            <SettingsPanel glow>
              <SettingsSectionHeader
                icon={Zap}
                title="Operator Mode"
                description="Programmatic access to citation ledger and registry outputs: API keys, webhooks, scheduled rescans, and MCP connector."
              />
              <p className="mb-4 text-xs text-white/60">
                All monitors, including the scheduled rescans below, are also listed on the{' '}
                <Link to="/app/monitors" className="text-cyan-200 underline">Monitors page</Link>.
              </p>
              <AdvancedFeaturesPanel />

              <div className="mt-6 p-5 rounded-xl bg-gradient-to-r from-white/5 to-white/[0.02] border border-white/10">
                <h3 className="text-sm font-semibold text-white">Marketing Multi-Agent Toolset</h3>
                <p className="text-xs text-white/60 mt-2 leading-relaxed">
                  Community is currently in closed beta. Open it below to run discovery, draft
                  review, publishing and citation checks.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href="/app/community"
                    className="text-xs px-3 py-1.5 rounded-full border border-white/10 bg-charcoal text-white/75 hover:text-white hover:bg-charcoal-deep transition-colors"
                    title="Open Community"
                  >
                    Open Community
                  </a>
                  <a
                    href="/api-docs"
                    className="text-xs px-3 py-1.5 rounded-full border border-white/10 bg-charcoal text-white/75 hover:text-white hover:bg-charcoal-deep transition-colors"
                    title="Public API documentation for integration paths"
                  >
                    API Integration Docs
                  </a>
                  <a
                    href="/compliance"
                    className="text-xs px-3 py-1.5 rounded-full border border-white/10 bg-charcoal text-white/75 hover:text-white hover:bg-charcoal-deep transition-colors"
                    title="Compliance and policy documentation"
                  >
                    Compliance Policies
                  </a>
                </div>
              </div>

              <Divider />

              <SettingsSectionHeader
                icon={Play}
                title="Onboarding Tour"
                description="Replay the platform walkthrough to discover all features"
              />
              <button
                onClick={() => {
                  resetOnboarding();
                  toast.success('Tour reset - navigate to the Dashboard to start it');
                  navigate('/');
                }}
                className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-white/12 bg-charcoal hover:bg-charcoal-light text-sm text-white/80 hover:text-white transition-all"
              >
                <Play className="w-4 h-4" />
                Replay Onboarding Tour
              </button>
            </SettingsPanel>
          )}
        </div>
      </div>
    </AppPageFrame>
  );
};

export default SettingsPage;
