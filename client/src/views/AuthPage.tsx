import React, { useState, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams, Link, Navigate } from 'react-router-dom';
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Shield,
  Zap,
  BarChart3,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../stores/authStore.js';
import { useEffectiveTheme } from '../stores/settingsStore.js';
import { useAuthSessionRestore } from '../hooks/useAuthSessionRestore.js';
import { API_URL } from '../config.js';
import apiFetch from '../utils/api.js';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';
import { posthog } from '../lib/posthog.js';

type AuthMode = 'login' | 'signup' | 'reset';

/** Sanitise ?redirect= to prevent open-redirect attacks.
 *  Only allows relative paths starting with / (no protocol, no //).
 */
function safeRedirect(raw: string | null): string {
  const val = (raw || '/').trim();
  // Block absolute URLs, protocol-relative URLs, and data/javascript URIs
  if (/^[a-z][a-z0-9+.-]*:/i.test(val) || val.startsWith('//')) return '/';
  // Must start with /
  if (!val.startsWith('/')) return '/';
  return val;
}

function clearOauthParamsFromUrl(redirect: string | null) {
  const next = new URLSearchParams();
  next.set('mode', 'login');
  const safe = safeRedirect(redirect);
  if (safe && safe !== '/') next.set('redirect', safe);
  const query = next.toString();
  window.history.replaceState({}, document.title, query ? `/auth?${query}` : '/auth');
}

function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: '', color: 'bg-white/10' };
  let s = 0;
  if (pw.length >= 10) s++;
  if (pw.length >= 14) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^a-zA-Z0-9]/.test(pw)) s++;
  if (s <= 1) return { score: 1, label: 'Weak', color: 'bg-red-500' };
  if (s <= 2) return { score: 2, label: 'Fair', color: 'bg-orange-500' };
  if (s <= 3) return { score: 3, label: 'Good', color: 'bg-yellow-500' };
  if (s <= 4) return { score: 4, label: 'Strong', color: 'ui-accent-bg-bar' };
  return { score: 5, label: 'Excellent', color: 'bg-[#c8a96e]' };
}

const TRUST_FEATURES = [
  { icon: Shield, text: '256-bit encrypted' },
  { icon: Zap, text: 'Citation ledger engine' },
  { icon: BarChart3, text: 'Free tier included' },
] as const;

function unwrapPayload(raw: any) {
  // supports:
  // { success, data: { user, token, entitlements } }
  // { user, token, entitlements }
  // { data: {...} }
  return raw?.data ?? raw;
}

async function fetchJsonWithTimeout(input: string, init: RequestInit, timeoutMs = 20000) {
  const runFetch = async (target: string) => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await apiFetch(target, {
        ...init,
        signal: controller.signal,
        timeoutMs,
      });
      const body = await response.json().catch(() => ({}));
      return { response, body };
    } finally {
      window.clearTimeout(timeout);
    }
  };

  return await runFetch(input);
}

export default function AuthPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const requestedInitialMode = String(searchParams.get('mode') || '')
    .trim()
    .toLowerCase();
  const authMode =
    requestedInitialMode === 'signup'
      ? 'signup'
      : requestedInitialMode === 'reset'
        ? 'reset'
        : 'login';
  const redirectTo = safeRedirect(searchParams.get('redirect') || '/app/scan');
  const isSignup = authMode === 'signup';
  const initialMode: AuthMode = authMode;
  const apiBase = API_URL.replace(/\/+$/, '');
  const redirectTarget = redirectTo;

  // selectors (don’t destructure whole store)
  const login = useAuthStore((s) => s.login);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { restoreSession } = useAuthSessionRestore({ enabled: true, autoRun: true });

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [referralCode, setReferralCode] = useState(() =>
    String(searchParams.get('ref') || '')
      .trim()
      .toUpperCase()
  );
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [showResend, setShowResend] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(true);
  const [marketingOptIn, setMarketingOptIn] = useState(true);

  const pwStrength = useMemo(() => getPasswordStrength(password), [password]);

  const getCaptchaToken = useCallback(async (action: string): Promise<string> => {
    try {
      const turnstileSiteKey = String((window as any).__AIVIS_TURNSTILE_SITE_KEY || '').trim();
      const turnstileApi = (window as any).turnstile;
      if (turnstileSiteKey && turnstileApi && typeof turnstileApi.execute === 'function') {
        const token = await turnstileApi.execute(turnstileSiteKey, { action });
        return String(token || '');
      }

      const siteKey = String((window as any).__AIVIS_RECAPTCHA_SITE_KEY || '').trim();
      const grecaptchaApi = (window as any).grecaptcha;
      if (!siteKey || !grecaptchaApi || typeof grecaptchaApi.execute !== 'function') {
        return '';
      }

      if (typeof grecaptchaApi.ready === 'function') {
        await new Promise<void>((resolve) => grecaptchaApi.ready(resolve));
      }

      const token = await grecaptchaApi.execute(siteKey, { action });
      return String(token || '');
    } catch {
      return '';
    }
  }, []);

  const startGoogleOAuth = useCallback(() => {
    if (mode === 'signup' && (!acceptedTerms || !acceptedPrivacy)) {
      setError('You must accept Terms of Service and Privacy Policy before creating an account.');
      return;
    }
    const params = new URLSearchParams();
    params.set('mode', mode === 'signup' ? 'signup' : 'login');
    if (referralCode.trim()) params.set('ref', referralCode.trim());
    const redirect = safeRedirect(searchParams.get('redirect'));
    params.set('redirect', redirect);
    window.location.href = `${API_URL}/api/auth/google?${params.toString()}`;
  }, [mode, referralCode, searchParams, acceptedTerms, acceptedPrivacy]);

  const startGithubOAuth = useCallback(() => {
    if (mode === 'signup' && (!acceptedTerms || !acceptedPrivacy)) {
      setError('You must accept Terms of Service and Privacy Policy before creating an account.');
      return;
    }
    const params = new URLSearchParams();
    params.set('mode', mode === 'signup' ? 'signup' : 'login');
    if (referralCode.trim()) params.set('ref', referralCode.trim());
    const redirect = safeRedirect(searchParams.get('redirect'));
    params.set('redirect', redirect);
    window.location.href = `${API_URL}/api/auth/github?${params.toString()}`;
  }, [mode, referralCode, searchParams, acceptedTerms, acceptedPrivacy]);
  const globalFieldStyle: React.CSSProperties = isLightTheme
    ? {
        WebkitTextFillColor: '#0f172a',
        WebkitBoxShadow: '0 0 0px 1000px rgba(255,255,255,0.98) inset',
        caretColor: '#0f172a',
        transition: 'background-color 9999s ease-in-out 0s',
      }
    : {
        WebkitTextFillColor: '#ffffff',
        WebkitBoxShadow: '0 0 0px 1000px rgba(20,16,18,0.96) inset',
        caretColor: '#ffffff',
        transition: 'background-color 9999s ease-in-out 0s',
      };
  const vividFieldClass = isLightTheme
    ? 'field-vivid w-full border border-slate-300 rounded-xl bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#ff7a45]/65 focus:ring-1 focus:ring-[#ff9a64]/45 transition-all'
    : 'field-vivid w-full border border-white/12 rounded-xl bg-[rgba(20,16,18,0.96)] text-white placeholder-white/45 focus:outline-none focus:border-[#ff7a45]/60 focus:ring-1 focus:ring-[#ff9a64]/45 transition-all';
  const primaryButtonClass =
    'w-full py-3 px-4 bg-gradient-to-r from-[#f54e5e] via-[#ff7a45] to-[#ffb347] text-white font-semibold rounded-full hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 shadow-[0_14px_34px_rgba(245,78,94,0.28)]';
  const socialButtonClass = isLightTheme
    ? 'w-full py-3 px-4 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold rounded-full transition-all flex items-center justify-center gap-2'
    : 'w-full py-3 px-4 border border-white/15 bg-[#1a1210]/70 hover:bg-[#241714] text-white font-semibold rounded-full transition-all flex items-center justify-center gap-2';
  const fieldLabelClass = `block text-sm font-medium mb-2 ${isLightTheme ? 'text-slate-700' : 'text-white/85'}`;
  const fieldIconClass = `absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 ${isLightTheme ? 'text-slate-500' : 'text-white/55'}`;

  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  React.useEffect(() => {
    const requestedMode = String(searchParams.get('mode') || '')
      .trim()
      .toLowerCase();
    const normalizedMode: AuthMode =
      requestedMode === 'login' || requestedMode === 'signup' || requestedMode === 'reset'
        ? (requestedMode as AuthMode)
        : 'login';

    setMode((current) => (current === normalizedMode ? current : normalizedMode));
  }, [searchParams]);

  React.useEffect(() => {
    const ref = String(searchParams.get('ref') || '')
      .trim()
      .toUpperCase();
    if (!ref) return;
    setReferralCode(ref);
    setMode((current) => (current === 'signup' ? current : 'signup'));
  }, [searchParams]);

  React.useEffect(() => {
    const oauthError = String(searchParams.get('oauth_error') || '').trim();
    const oauthPending =
      String(searchParams.get('oauth_pending_verification') || '').trim() === '1';
    const oauthEmail = String(searchParams.get('oauth_email') || '').trim();
    const verifyWindow = String(searchParams.get('verification_expires_minutes') || '').trim();
    const oauthSuccess = String(searchParams.get('oauth_success') || '').trim() === '1';
    const redirect = redirectTarget;

    if (oauthError) {
      setError(oauthError);
      clearOauthParamsFromUrl(redirect);
      return;
    }

    if (oauthPending) {
      if (oauthEmail) setEmail(oauthEmail);
      setMode('login');
      setShowResend(true);
      setSuccess(
        `Verification email sent${verifyWindow ? ` (expires in ${verifyWindow} minutes)` : ''}. Please verify before signing in.`
      );
      clearOauthParamsFromUrl(redirect);
      return;
    }

    if (!oauthSuccess) return;

    void restoreSession().then((ok) => {
      clearOauthParamsFromUrl(redirect);
      if (ok) {
        navigate(redirect, { replace: true });
        return;
      }
      setError(
        'OAuth sign-in completed, but the session could not be restored. Please sign in again.'
      );
    });
  }, [searchParams, restoreSession, navigate, redirectTarget]);

  const handleResendVerification = useCallback(async () => {
    if (!email || resendCooldown > 0) return;
    setResendLoading(true);
    setError(null);

    try {
      const { response: res, body: data } = await fetchJsonWithTimeout(
        `${apiBase}/api/auth/resend-verification`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email }),
        }
      );

      if (!res.ok)
        throw new Error(data?.error || data?.details || 'Failed to resend verification email');

      setSuccess('Verification email resent! Please check your inbox (and spam folder).');
      setResendCooldown(60);
    } catch (err: any) {
      setError(err?.message || 'Could not resend verification email. Please try again.');
    } finally {
      setResendLoading(false);
    }
  }, [apiBase, email, resendCooldown, getCaptchaToken]);

  const handleSignIn = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);
      setSuccess(null);
      setShowResend(false);
      setIsLoading(true);

      try {
        const form = e.currentTarget as HTMLFormElement;
        const formData = new FormData(form);
        const submittedEmail = String(formData.get('email') || email || '').trim();
        const submittedPassword = String(formData.get('password') || password || '');
        if (submittedEmail && submittedEmail !== email) setEmail(submittedEmail);
        if (submittedPassword && submittedPassword !== password) setPassword(submittedPassword);

        if (!submittedEmail || !submittedPassword) {
          throw new Error('Email and password are required');
        }

        const { response: res, body: raw } = await fetchJsonWithTimeout(
          `${apiBase}/api/auth/login`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({ email: submittedEmail, password: submittedPassword }),
          }
        );
        if (!res.ok) {
          const requiresVerification =
            raw?.code === 'EMAIL_NOT_VERIFIED' ||
            raw?.requiresVerification ||
            /verify|verification/i.test(String(raw?.error || ''));

          if (requiresVerification) {
            setShowResend(true);
            setSuccess('Your email isn’t verified yet. Check inbox/spam, or resend below.');
            return;
          }
          throw new Error(raw?.error || 'Sign in failed');
        }

        const payload = unwrapPayload(raw);

        const user = payload?.user;
        const token = payload?.token;
        const entitlements = payload?.entitlements ?? null;

        if (!user) {
          throw new Error('Invalid server response: missing user');
        }

        login(
          {
            id: user.id,
            email: user.email,
            role: user.role,
            tier: user.tier || 'observer',
            full_name: user.name || user.full_name,
            display_name: user.display_name,
            created_at: user.created_at,
            avatar_url: user.avatar_url,
            is_verified: user.is_verified === true,
            verification_grace_active:
              payload?.verification_grace_active === true ||
              user?.verification_grace_active === true,
            verification_grace_until:
              payload?.verification_grace_until || user?.verification_grace_until || null,
          },
          token
        );

        if (payload?.verification_grace_active && payload?.verification_grace_until) {
          setSuccess(
            `Signed in with temporary access. Verify your email before ${new Date(payload.verification_grace_until).toLocaleString()} to keep access.`
          );
        } else {
          setSuccess('Successfully signed in!');
        }
        // Use redirectTarget (defaults to /app/scan) rather than re-deriving
        // from the query string, which falls back to "/" (home) when no
        // ?redirect= param is present and bounces users back to the landing page.
        window.setTimeout(() => navigate(redirectTarget), 350);
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        const isUserMissing =
          msg.includes('user not found') ||
          msg.includes('invalid') ||
          msg.includes('no account') ||
          msg.includes('not exist');
        if (isUserMissing) {
          setError('Invalid email or password. Please try again or create a new account.');
        } else if (
          err?.name === 'AbortError' ||
          msg.includes('failed to fetch') ||
          msg.includes('networkerror') ||
          msg.includes('load failed')
        ) {
          setError('Could not reach the AiVIS Cite Ledger API in time. Please try again.');
        } else {
          setError(err?.message || 'Sign in failed. Please try again.');
        }
      } finally {
        setIsLoading(false);
      }
    },
    [apiBase, email, password, login, navigate, searchParams, redirectTarget, getCaptchaToken]
  );

  const handleSignUp = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);
      setSuccess(null);
      setIsLoading(true);
      posthog.capture('signup_started', { source: 'auth_form' });

      if (password !== confirmPassword) {
        setError('Passwords do not match');
        setIsLoading(false);
        return;
      }

      if (password.length < 10) {
        setError('Password must be at least 10 characters');
        setIsLoading(false);
        return;
      }

      if (!acceptedTerms || !acceptedPrivacy) {
        setError('You must accept Terms of Service and Privacy Policy to create an account.');
        setIsLoading(false);
        return;
      }

      try {
        const { response: res, body: raw } = await fetchJsonWithTimeout(
          `${apiBase}/api/auth/signup`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              email,
              password,
              name,
              referralCode: referralCode ? referralCode.trim().toUpperCase() : undefined,
              termsAccepted: acceptedTerms,
              privacyAccepted: acceptedPrivacy,
              marketingOptIn,
              policyVersion: '2026-03-12',
              consentSource: 'auth_signup_form',
            }),
          }
        );

        if (!res.ok) throw new Error(raw?.error || 'Sign up failed');

        const payload = unwrapPayload(raw);

        if (payload?.requiresVerification) {
          setSuccess(
            raw?.message || 'Account created! Check your email to verify before signing in.'
          );
          setShowResend(true);
          setMode('login');
          // Track signup even when email verification is required — user account exists
          sessionStorage.setItem('aivis_pending_signup_event', '1');
          return;
        }

        if (payload?.user && payload?.token) {
          login(
            {
              id: payload.user.id,
              email: payload.user.email,
              role: payload.user.role,
              tier: payload.user.tier || 'observer',
              full_name: payload.user.name || payload.user.full_name,
              display_name: payload.user.display_name,
              created_at: payload.user.created_at,
              avatar_url: payload.user.avatar_url,
              is_verified: payload.user.is_verified === true,
              verification_grace_active: payload.user.verification_grace_active === true,
              verification_grace_until: payload.user.verification_grace_until || null,
            },
            payload.token
          );
          void emitGrowthBrainEvent({
            eventType: 'signup_completed',
            source: 'auth_form',
            tier: payload.user.tier || 'observer',
            metadata: { referralCode: referralCode || undefined },
          });
          setSuccess('Account created successfully!');
          // Use redirectTarget (defaults to /app/scan) so a missing ?redirect=
          // param does not bounce the user back to the home/landing page.
          window.setTimeout(() => navigate(redirectTarget), 350);
          return;
        }

        setSuccess(raw?.message || 'Account created! You can now sign in.');
        setMode('login');
      } catch (err: any) {
        setError(err?.message || 'Sign up failed. Please try again.');
      } finally {
        setIsLoading(false);
      }
    },
    [
      apiBase,
      email,
      password,
      confirmPassword,
      name,
      login,
      navigate,
      searchParams,
      redirectTarget,
      acceptedTerms,
      acceptedPrivacy,
      marketingOptIn,
      referralCode,
      getCaptchaToken,
    ]
  );

  const handleResetPassword = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);
      setSuccess(null);
      setIsLoading(true);

      try {
        const captchaToken = await getCaptchaToken('reset_password');
        const { response: res, body: raw } = await fetchJsonWithTimeout(
          `${apiBase}/api/auth/reset-password`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email, captchaToken }),
          }
        );
        if (!res.ok) throw new Error(raw?.error || 'Password reset failed');

        setResetSent(true);
      } catch (err: any) {
        setError(err?.message || 'Password reset failed. Please try again.');
      } finally {
        setIsLoading(false);
      }
    },
    [apiBase, email, getCaptchaToken]
  );

  if (isAuthenticated) {
    return <Navigate to={redirectTarget} replace />;
  }

  return (
    <div
      className={`flex flex-1 items-center justify-center p-4 ${
        isLightTheme
          ? 'bg-[radial-gradient(circle_at_12%_10%,rgba(255,122,69,0.10),transparent_36%),radial-gradient(circle_at_88%_0%,rgba(245,78,94,0.08),transparent_34%),linear-gradient(160deg,#fafbfc_0%,#f2f5f7_56%,#ebeff3_100%)]'
          : 'bg-[radial-gradient(circle_at_12%_10%,rgba(255,122,69,0.20),transparent_34%),radial-gradient(circle_at_88%_0%,rgba(245,78,94,0.18),transparent_30%),linear-gradient(160deg,#120f10_0%,#1a1111_52%,#120d0d_100%)]'
      }`}
    >
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center mb-8">
          <div className="flex items-center gap-3">
            <img
              src="/aivis-logo.webp"
              alt="AiVIS Cite Ledger"
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-lg object-contain"
            />
            <span
              className={`text-xl font-bold tracking-tight ${isLightTheme ? 'text-slate-900' : 'text-white'}`}
            >
              AiVIS Cite Ledger
            </span>
          </div>
        </div>

        <div className="relative">
          <div
            className={`rounded-3xl p-8 ${
              isLightTheme
                ? 'border border-slate-300/70 bg-[linear-gradient(165deg,rgba(255,255,255,0.98),rgba(248,250,252,0.96))] shadow-[0_20px_44px_rgba(15,23,42,0.12)]'
                : 'border border-white/[0.10] bg-[linear-gradient(165deg,rgba(28,18,18,0.96),rgba(18,12,12,0.98))] shadow-[0_30px_70px_rgba(0,0,0,0.42)]'
            }`}
          >
            <div className="text-center mb-6">
              <h1
                className={`text-2xl font-bold mb-2 ${isLightTheme ? 'text-slate-900' : 'text-white'}`}
              >
                {mode === 'login' && t('auth.titleSignIn', 'Access Evidence History')}
                {isSignup && t('auth.titleSignUp', 'Create Your Cite Ledger')}
                {mode === 'reset' && t('auth.titleReset', 'Reset Password')}
              </h1>
              <p className={`text-sm ${isLightTheme ? 'text-slate-600' : 'text-white/72'}`}>
                {mode === 'login' &&
                  t('auth.subtitleSignIn', 'Sign in to resume your citation ledger session')}
                {isSignup &&
                  t(
                    'auth.subtitleSignUp',
                    'Create your account to start your citation ledger session'
                  )}
                {mode === 'reset' && t('auth.subtitleReset', "We'll send you reset instructions")}
              </p>
            </div>

            {error && (
              <div
                className={`mb-4 p-3 rounded-lg flex items-center gap-2 ${isLightTheme ? 'bg-red-50 border border-red-200' : 'card-charcoal'}`}
              >
                <AlertCircle
                  className={`w-4 h-4 flex-shrink-0 ${isLightTheme ? 'text-red-600' : 'text-white/80'}`}
                />
                <p className={`text-sm ${isLightTheme ? 'text-red-800' : 'text-white/80'}`}>
                  {error}
                </p>
              </div>
            )}
            {success && (
              <div
                className={`mb-4 p-3 rounded-lg ${isLightTheme ? 'bg-amber-50' : 'card-charcoal/30'}`}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle
                    className={`w-4 h-4 flex-shrink-0 ${isLightTheme ? 'ui-accent-text' : 'text-white/80'}`}
                  />
                  <p
                    className={`text-sm ${isLightTheme ? 'ui-accent-text-strong' : 'text-white/80'}`}
                  >
                    {success}
                  </p>
                </div>

                {showResend && email && (
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={resendLoading || resendCooldown > 0}
                    className={`mt-2 ml-6 text-xs flex items-center gap-1.5 transition-colors disabled:cursor-not-allowed ${isLightTheme ? 'ui-accent-text hover:text-[color:var(--accent-text-strong)] disabled:text-[color:var(--accent-text-strong)]' : 'text-white/75 hover:text-white disabled:text-white/35'}`}
                  >
                    {resendLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                    {resendCooldown > 0
                      ? `Resend available in ${resendCooldown}s`
                      : t('auth.resendInline', "Didn't get the email? Resend verification")}
                  </button>
                )}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <label htmlFor="signin-email" className={fieldLabelClass}>
                    {t('auth.email', 'Email')}
                  </label>
                  <div className="relative">
                    <Mail className={fieldIconClass} />
                    <input
                      id="signin-email"
                      name="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="you@example.com"
                      autoComplete="email"
                      className={`${vividFieldClass} pl-11 pr-4 py-3`}
                      style={globalFieldStyle}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="signin-password" className={fieldLabelClass}>
                    {t('auth.password', 'Password')}
                  </label>
                  <div className="relative">
                    <Lock className={fieldIconClass} />
                    <input
                      id="signin-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="••••••••••"
                      autoComplete="current-password"
                      className={`${vividFieldClass} pl-11 pr-16 py-3`}
                      style={globalFieldStyle}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      onMouseDown={(e) => e.preventDefault()}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute z-20 right-10 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-charcoal-light/70 p-1 text-white/70 hover:text-white transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <button type="submit" disabled={isLoading} className={primaryButtonClass}>
                  {isLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    t('auth.signIn', 'Sign In')
                  )}
                </button>

                <button type="button" onClick={startGoogleOAuth} className={socialButtonClass}>
                  <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.89c2.28-2.1 3.53-5.2 3.53-8.67z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.89-3.01c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.76-2.11-6.7-4.95H1.27v3.11A12 12 0 0 0 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.3 14.28A7.2 7.2 0 0 1 4.93 12c0-.8.13-1.58.37-2.28V6.61H1.27A12.03 12.03 0 0 0 0 12c0 1.93.46 3.76 1.27 5.39l4.03-3.11z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.77c1.76 0 3.34.61 4.58 1.79l3.43-3.43C17.96 1.2 15.24 0 12 0A12 12 0 0 0 1.27 6.61L5.3 9.72C6.24 6.88 8.88 4.77 12 4.77z"
                    />
                  </svg>
                  {t('auth.continueGoogle', 'Continue with Google')}
                </button>

                <button type="button" onClick={startGithubOAuth} className={socialButtonClass}>
                  <svg
                    className="w-5 h-5"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.44 9.8 8.2 11.38.6.11.82-.26.82-.58 0-.28-.01-1.04-.01-2.04-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.74.08-.73.08-.73 1.21.09 1.85 1.24 1.85 1.24 1.07 1.84 2.81 1.3 3.5 1c.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 3-.4c1.02.005 2.04.14 3 .4 2.28-1.55 3.29-1.23 3.29-1.23.66 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22 0 1.6-.01 2.9-.01 3.29 0 .32.22.7.83.58C20.57 21.8 24 17.3 24 12c0-6.63-5.37-12-12-12z" />
                  </svg>
                  {t('auth.continueGithub', 'Continue with GitHub')}
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={handleSignUp} className="space-y-4">
                <div>
                  <label htmlFor="signup-name" className={fieldLabelClass}>
                    {t('auth.name', 'Name')}
                  </label>
                  <div className="relative">
                    <User className={fieldIconClass} />
                    <input
                      id="signup-name"
                      name="name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name (optional)"
                      autoComplete="name"
                      className={`${vividFieldClass} pl-11 pr-4 py-3`}
                      style={globalFieldStyle}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-email" className={fieldLabelClass}>
                    {t('auth.email', 'Email')}
                  </label>
                  <div className="relative">
                    <Mail className={fieldIconClass} />
                    <input
                      id="signup-email"
                      name="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="you@example.com"
                      autoComplete="email"
                      className={`${vividFieldClass} pl-11 pr-4 py-3`}
                      style={globalFieldStyle}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-password" className={fieldLabelClass}>
                    {t('auth.password', 'Password')}
                  </label>
                  <div className="relative">
                    <Lock className={fieldIconClass} />
                    <input
                      id="signup-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="Min 10 characters"
                      autoComplete="new-password"
                      className={`${vividFieldClass} pl-11 pr-16 py-3`}
                      style={globalFieldStyle}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      onMouseDown={(e) => e.preventDefault()}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute z-20 right-10 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-charcoal-light/70 p-1 text-white/70 hover:text-white transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                  {password && mode === 'signup' && (
                    <div className="mt-2 space-y-1">
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map((i) => (
                          <div
                            key={i}
                            className={`h-1 flex-1 rounded-full transition-colors ${
                              i <= pwStrength.score ? pwStrength.color : 'bg-white/10'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-xs text-white/50">
                        {pwStrength.label}
                        {password.length < 10 ? ' - min 10 characters' : ''}
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="signup-confirm-password" className={fieldLabelClass}>
                    {t('auth.confirmPassword', 'Confirm Password')}
                  </label>
                  <div className="relative">
                    <Lock className={fieldIconClass} />
                    <input
                      id="signup-confirm-password"
                      name="confirmPassword"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      placeholder="••••••••••"
                      autoComplete="new-password"
                      className={`${vividFieldClass} pl-11 pr-4 py-3`}
                      style={globalFieldStyle}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-referral-code" className={fieldLabelClass}>
                    Referral Code (optional)
                  </label>
                  <input
                    id="signup-referral-code"
                    name="referralCode"
                    type="text"
                    value={referralCode}
                    onChange={(e) =>
                      setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="ABC12345"
                    autoComplete="off"
                    className={`${vividFieldClass} px-4 py-3`}
                    style={globalFieldStyle}
                    maxLength={24}
                  />
                </div>

                <div
                  className={`space-y-3 rounded-xl border p-4 ${isLightTheme ? 'border-slate-300/70 bg-slate-100/40' : 'border-white/10 bg-charcoal-light/60'}`}
                >
                  <label
                    className={`flex items-start gap-3 text-sm ${isLightTheme ? 'text-slate-800' : 'text-white/85'}`}
                  >
                    <input
                      name="termsAccepted"
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-white/25 bg-charcoal-light"
                      required
                    />
                    <span>
                      I agree to the{' '}
                      <Link
                        to="/terms"
                        className={`underline underline-offset-2 ${isLightTheme ? 'ui-accent-text hover:text-[color:var(--accent-text-strong)]' : 'text-white'}`}
                      >
                        Terms of Service
                      </Link>
                      .
                    </span>
                  </label>
                  <label
                    className={`flex items-start gap-3 text-sm ${isLightTheme ? 'text-slate-800' : 'text-white/85'}`}
                  >
                    <input
                      name="privacyAccepted"
                      type="checkbox"
                      checked={acceptedPrivacy}
                      onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-white/25 bg-charcoal-light"
                      required
                    />
                    <span>
                      I agree to the{' '}
                      <Link
                        to="/privacy"
                        className={`underline underline-offset-2 ${isLightTheme ? 'ui-accent-text hover:text-[color:var(--accent-text-strong)]' : 'text-white'}`}
                      >
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>
                  <label
                    className={`flex items-start gap-3 text-sm ${isLightTheme ? 'text-slate-700' : 'text-white/75'}`}
                  >
                    <input
                      name="marketingOptIn"
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={(e) => setMarketingOptIn(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-white/25 bg-charcoal-light"
                    />
                    <span>
                      Keep me subscribed to promotional and product update emails. Account, billing,
                      and security alerts are always sent when required.
                    </span>
                  </label>
                </div>

                <button type="submit" disabled={isLoading} className={primaryButtonClass}>
                  {isLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    t('auth.createAccount', 'Sign Up')
                  )}
                </button>

                <button type="button" onClick={startGoogleOAuth} className={socialButtonClass}>
                  <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.89c2.28-2.1 3.53-5.2 3.53-8.67z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.89-3.01c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.76-2.11-6.7-4.95H1.27v3.11A12 12 0 0 0 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.3 14.28A7.2 7.2 0 0 1 4.93 12c0-.8.13-1.58.37-2.28V6.61H1.27A12.03 12.03 0 0 0 0 12c0 1.93.46 3.76 1.27 5.39l4.03-3.11z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.77c1.76 0 3.34.61 4.58 1.79l3.43-3.43C17.96 1.2 15.24 0 12 0A12 12 0 0 0 1.27 6.61L5.3 9.72C6.24 6.88 8.88 4.77 12 4.77z"
                    />
                  </svg>
                  {t('auth.continueGoogle', 'Continue with Google')}
                </button>

                <button type="button" onClick={startGithubOAuth} className={socialButtonClass}>
                  <svg
                    className="w-5 h-5"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.44 9.8 8.2 11.38.6.11.82-.26.82-.58 0-.28-.01-1.04-.01-2.04-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.74.08-.73.08-.73 1.21.09 1.85 1.24 1.85 1.24 1.07 1.84 2.81 1.3 3.5 1c.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 3-.4c1.02.005 2.04.14 3 .4 2.28-1.55 3.29-1.23 3.29-1.23.66 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22 0 1.6-.01 2.9-.01 3.29 0 .32.22.7.83.58C20.57 21.8 24 17.3 24 12c0-6.63-5.37-12-12-12z" />
                  </svg>
                  {t('auth.continueGithub', 'Continue with GitHub')}
                </button>
              </form>
            )}

            {mode === 'reset' && !resetSent && (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <div>
                  <label htmlFor="reset-email" className={fieldLabelClass}>
                    {t('auth.email', 'Email')}
                  </label>
                  <div className="relative">
                    <Mail className={fieldIconClass} />
                    <input
                      id="reset-email"
                      name="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="you@example.com"
                      autoComplete="email"
                      className={`${vividFieldClass} pl-11 pr-4 py-3`}
                      style={globalFieldStyle}
                    />
                  </div>
                </div>

                <button type="submit" disabled={isLoading} className={primaryButtonClass}>
                  {isLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    t('auth.sendResetLink', 'Send Reset Link')
                  )}
                </button>
              </form>
            )}

            {mode === 'reset' && resetSent && (
              <div className="text-center space-y-4 py-2">
                <div className="flex justify-center">
                  <div
                    className={`w-14 h-14 rounded-full flex items-center justify-center ${isLightTheme ? 'bg-amber-50' : 'bg-white/[0.07]'}`}
                  >
                    <Mail
                      className={`w-7 h-7 ${isLightTheme ? 'text-[#ff7a45]' : 'text-[#ff9a64]'}`}
                    />
                  </div>
                </div>
                <div>
                  <p
                    className={`font-semibold text-base mb-1 ${isLightTheme ? 'text-slate-900' : 'text-white'}`}
                  >
                    {t('auth.checkYourEmail', 'Check your email')}
                  </p>
                  <p className={`text-sm ${isLightTheme ? 'text-slate-600' : 'text-white/65'}`}>
                    {t('auth.resetSentTo', 'We sent reset instructions to')}{' '}
                    <span
                      className={`font-medium ${isLightTheme ? 'text-slate-800' : 'text-white/85'}`}
                    >
                      {email}
                    </span>
                    . {t('auth.checkSpam', "Check your spam folder if you don't see it.")}
                  </p>
                </div>
              </div>
            )}

            <div
              className={`mt-6 pt-6 border-t ${isLightTheme ? 'border-slate-300/70' : 'border-white/10/70'}`}
            >
              {mode === 'login' && (
                <div className="space-y-3 text-center">
                  <button
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                      setSuccess(null);
                    }}
                    className={`inline-flex min-h-10 items-center justify-center rounded-full border px-4 py-2.5 text-sm transition-colors ${isLightTheme ? 'border-slate-300 bg-slate-100 text-slate-700 hover:text-slate-900' : 'border-white/10 bg-charcoal-light/35 text-white/70 hover:text-white'}`}
                    type="button"
                  >
                    {t('auth.noAccount', "Don't have an account?")}{' '}
                    <span className="font-semibold">{t('auth.signUp', 'Sign Up')}</span>
                  </button>
                  <br />
                  <button
                    onClick={() => {
                      setMode('reset');
                      setResetSent(false);
                      setError(null);
                      setSuccess(null);
                    }}
                    className={`inline-flex min-h-10 items-center justify-center rounded-full border px-4 py-2.5 text-sm transition-colors ${isLightTheme ? 'border-slate-300 bg-slate-100 text-slate-600 hover:text-slate-800' : 'border-white/10 bg-charcoal-light/35 text-white/75 hover:text-[rgba(255,255,255,0.28)]'}`}
                    type="button"
                  >
                    {t('auth.forgotPassword', 'Forgot password?')}
                  </button>

                  {email && (
                    <>
                      <br />
                      <button
                        type="button"
                        onClick={handleResendVerification}
                        disabled={resendLoading || resendCooldown > 0}
                        className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border px-4 py-2.5 text-sm transition-colors disabled:cursor-not-allowed ${isLightTheme ? 'border-slate-300 bg-slate-100 text-slate-600 hover:text-slate-800 disabled:text-slate-400' : 'border-white/10 bg-charcoal-light/35 text-white/75 hover:text-[rgba(255,255,255,0.28)] disabled:text-white/75'}`}
                      >
                        {resendLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        {resendCooldown > 0
                          ? `Resend in ${resendCooldown}s`
                          : t('auth.resendVerification', 'Resend verification email')}
                      </button>
                    </>
                  )}
                </div>
              )}

              {mode === 'signup' && (
                <button
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`w-full text-center text-sm transition-colors ${isLightTheme ? 'text-slate-600 hover:text-slate-900' : 'text-white/70 hover:text-white'}`}
                  type="button"
                >
                  {t('auth.haveAccount', 'Already have an account?')}{' '}
                  <span className="font-semibold">{t('auth.signIn', 'Sign In')}</span>
                </button>
              )}

              {mode === 'reset' && (
                <button
                  onClick={() => {
                    setMode('login');
                    setResetSent(false);
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`w-full text-center text-sm transition-colors ${isLightTheme ? 'text-slate-600 hover:text-slate-900' : 'text-white/70 hover:text-white'}`}
                  type="button"
                >
                  ← {t('auth.backToSignIn', 'Back to sign in')}
                </button>
              )}
            </div>
          </div>
        </div>

        <p
          className={`text-center text-xs mt-6 ${isLightTheme ? 'text-slate-600' : 'text-white/75'}`}
        >
          {t('auth.byContinuing', 'By continuing, you agree to our')}{' '}
          <Link
            to="/terms"
            className={
              isLightTheme
                ? 'ui-accent-text hover:text-[color:var(--accent-text-strong)] underline underline-offset-2'
                : 'text-[#c8a96e]/80 hover:text-[#f0e4c8] underline underline-offset-2'
            }
          >
            {t('auth.terms', 'Terms of Service')}
          </Link>{' '}
          {t('auth.and', 'and')}{' '}
          <Link
            to="/privacy"
            className={
              isLightTheme
                ? 'ui-accent-text hover:text-[color:var(--accent-text-strong)] underline underline-offset-2'
                : 'text-[#c8a96e]/80 hover:text-[#f0e4c8] underline underline-offset-2'
            }
          >
            {t('auth.privacy', 'Privacy Policy')}
          </Link>
        </p>

        <div className="flex items-center justify-center gap-6 mt-4">
          {TRUST_FEATURES.map(({ icon: Icon, text }) => (
            <span
              key={text}
              className={`flex items-center gap-1.5 text-[11px] ${isLightTheme ? 'text-slate-500' : 'text-white/45'}`}
            >
              <Icon className="w-3.5 h-3.5" />
              {text}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
