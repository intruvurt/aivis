import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Sparkles, X } from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';

const DISMISS_KEY = 'aivis_trial_promo_dismissed_at';
// Show again a week after it was closed, so a returning visitor is reminded once.
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Pages where a promo would get in the way of what the visitor is doing.
const HIDDEN_PREFIXES = [
  '/auth',
  '/login',
  '/signup',
  '/reset',
  '/verify',
  '/checkout',
  '/billing',
];

function recentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const at = Number(raw);
    return Number.isFinite(at) && Date.now() - at < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

/**
 * Floating promo for visitors who are not signed in: the free 14-day
 * Alignment trial (no card). Signed-in users get TrialBanner in the app shell.
 */
export default function TrialPromoBubble() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasToken = useAuthStore((s) => !!s.token || !!s.user);
  const location = useLocation();
  const [visible, setVisible] = useState(false);

  const hiddenHere = HIDDEN_PREFIXES.some((p) => location.pathname.startsWith(p));

  useEffect(() => {
    if (isAuthenticated || hasToken || hiddenHere || recentlyDismissed()) {
      setVisible(false);
      return;
    }
    // Let the page settle first so the bubble never shifts the first paint.
    const timer = window.setTimeout(() => setVisible(true), 4000);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, hasToken, hiddenHere]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* private mode: just hide for this view */
    }
    setVisible(false);
  };

  const signupHref = `/auth?mode=signup&redirect=${encodeURIComponent('/pricing?tier=alignment&confirm=1')}`;

  return (
    <aside
      role="complementary"
      aria-label="Free trial offer"
      className="fixed bottom-20 left-4 right-4 sm:right-auto sm:left-6 sm:bottom-6 z-[60] sm:max-w-xs"
    >
      <div className="relative rounded-2xl border border-emerald-400/30 bg-[#0b1510]/95 backdrop-blur px-4 py-3.5 shadow-[0_10px_40px_-10px_rgba(34,255,110,.35)] text-white">
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close trial offer"
          className="absolute top-2 right-2 p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
        <div className="flex items-start gap-2.5 pr-5">
          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-400/15">
            <Sparkles className="w-4 h-4 text-emerald-300" />
          </span>
          <div>
            <p className="text-sm font-semibold leading-snug">Try Alignment free for 14 days</p>
            <p className="mt-0.5 text-xs text-white/65 leading-relaxed">
              Full evidence, competitor analysis and fix packs. No card needed, nothing charged.
            </p>
            <Link
              to={signupHref}
              onClick={dismiss}
              className="mt-2.5 inline-flex items-center rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-[#08110c] hover:bg-emerald-300"
            >
              Start free trial
            </Link>
          </div>
        </div>
      </div>
    </aside>
  );
}
