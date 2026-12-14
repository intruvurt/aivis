import { useEffect, useState } from 'react';
import { secureRandomBoolean } from '../lib/secureRandom.js';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const DISMISS_KEY = 'aivis_pwa_install_dismissed';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VARIANT_KEY = 'aivis_pwa_install_variant';
const READY_DELAY_MS_A = 3_500;
const READY_DELAY_MS_B = 8_500;

function getVariant(): 'a' | 'b' {
  try {
    if (typeof window === 'undefined') return 'a';
    const existing = window.localStorage.getItem(VARIANT_KEY);
    if (existing === 'a' || existing === 'b') return existing;
    const assigned: 'a' | 'b' = secureRandomBoolean(0.5) ? 'a' : 'b';
    window.localStorage.setItem(VARIANT_KEY, assigned);
    return assigned;
  } catch {
    return 'a';
  }
}

function wasDismissed(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;

    // ── SAFE HARDENING ──
    // Backward compatible: support old boolean flag and new timestamp payload.
    if (raw === '1') return true;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function markDismissed(): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function usePwaInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isDismissed, setIsDismissed] = useState(wasDismissed());
  const [isDelayElapsed, setIsDelayElapsed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const media = window.matchMedia('(display-mode: standalone)');
    setIsInstalled(media.matches || (window.navigator as any).standalone === true);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setIsInstalled(true);
      setPromptEvent(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    // ── SAFE HARDENING ──
    // Delay prompt visibility slightly to reduce immediate post-boot interruption.
    const variant = getVariant();
    const delay = variant === 'b' ? READY_DELAY_MS_B : READY_DELAY_MS_A;
    const timer = window.setTimeout(() => setIsDelayElapsed(true), delay);
    return () => window.clearTimeout(timer);
  }, []);

  const canPrompt = !!promptEvent && !isInstalled && !isDismissed && isDelayElapsed;

  const promptInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!promptEvent) return 'unavailable';

    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      setPromptEvent(null);
      return 'accepted';
    }
    markDismissed();
    setIsDismissed(true);
    return 'dismissed';
  };

  const dismiss = () => {
    markDismissed();
    setIsDismissed(true);
  };

  return {
    canPrompt,
    isInstalled,
    promptInstall,
    dismiss,
  };
}
