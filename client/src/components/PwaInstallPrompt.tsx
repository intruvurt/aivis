import React from 'react';
import { Button } from './ui/Button.js';
import { usePwaInstallPrompt } from '../hooks/usePwaInstallPrompt.js';

export default function PwaInstallPrompt() {
  const { canPrompt, promptInstall, dismiss } = usePwaInstallPrompt();

  if (!canPrompt) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="pwa-install-heading"
      className="fixed bottom-4 right-4 z-50 max-w-[22rem] rounded-xl border border-[color:var(--border)] bg-[rgba(10,14,24,0.94)] p-4 shadow-xl backdrop-blur"
    >
      <h3 id="pwa-install-heading" className="mb-1 text-sm font-semibold text-white">
        Install AiVIS app
      </h3>
      <p className="mb-3 text-xs text-[color:var(--text-dim)]">
        Add AiVIS to your home screen for faster launch and offline shell support.
      </p>
      <div className="flex items-center gap-2">
        <Button
          className="h-8 px-3 text-xs"
          onClick={() => {
            // ── SAFE HARDENING ──
            // Guard against prompt promise rejection without affecting app UI.
            void promptInstall().catch(() => undefined);
          }}
          aria-label="Install AiVIS application"
        >
          Install
        </Button>
        <Button
          variant="ghost"
          className="h-8 px-3 text-xs"
          onClick={dismiss}
          aria-label="Dismiss install prompt"
        >
          Not now
        </Button>
      </div>
    </div>
  );
}
