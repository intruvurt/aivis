import { useEffect, useRef, useState } from 'react';
import { persistAnalyticsConsentWithRetry } from '../lib/consentRetryQueue.js';
import { hasConsentDecision, setConsentValue } from './CookieConsent.js';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ConsentBanner() {
  const [visible, setVisible] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // A rejection is a decision too: only accepted used to count, so the
    // banner came back on every page load for visitors who said no.
    if (hasConsentDecision()) return;

    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    setVisible(true);
  }, []);

  useEffect(() => {
    if (!visible || !dialogRef.current) return;

    const dialog = dialogRef.current;
    const getFocusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    getFocusable()[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        decide('rejected');
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = getFocusable();
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    dialog.addEventListener('keydown', handleKeyDown);
    return () => dialog.removeEventListener('keydown', handleKeyDown);
  }, [visible]);

  function decide(value: 'accepted' | 'rejected') {
    setConsentValue(value === 'accepted' ? 'accepted' : 'dismissed');
    void persistAnalyticsConsentWithRetry({
      status: value === 'accepted' ? 'accepted' : 'declined',
      surface: 'cookie_banner',
    });
    setVisible(false);
    previouslyFocusedRef.current?.focus();
  }

  if (!visible) return null;

  return (
    <div
      ref={dialogRef}
      id="consent-banner"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
      aria-describedby="consent-desc"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-surface)] p-6 text-[color:var(--text-primary)] shadow-2xl">
        <h2 id="consent-title" className="text-xl font-semibold">
          Storage &amp; Analytics Preferences
        </h2>
        <p id="consent-desc" className="mt-3 text-sm leading-6 text-[color:var(--text-secondary)]">
          Necessary browser session storage is always enabled. Optional analytics remain disabled
          unless accepted. The preference is saved on this browser.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => decide('rejected')}
            className="rounded-xl border border-[color:var(--border)] px-4 py-2.5 text-sm text-[color:var(--text-secondary)] hover:text-white focus-visible:outline focus-visible:outline-3 focus-visible:outline-cyan-300 focus-visible:outline-offset-2"
          >
            Reject non-essential
          </button>
          <button
            type="button"
            onClick={() => decide('rejected')}
            aria-label="Close consent dialog"
            className="rounded-xl border border-[color:var(--border)] px-3 py-2.5 text-lg leading-none text-[color:var(--text-secondary)] hover:text-white focus-visible:outline focus-visible:outline-3 focus-visible:outline-cyan-300 focus-visible:outline-offset-2"
          >
            ×
          </button>
          <button
            type="button"
            onClick={() => decide('accepted')}
            className="rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-semibold text-black hover:bg-cyan-300 focus-visible:outline focus-visible:outline-3 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
}
