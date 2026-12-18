import React, { useEffect, useRef } from 'react';
import useFeatureStatus from '../../hooks/useFeatureStatus.js';

/**
 * Shows what a full audit costs before the user starts it. The crawl itself
 * never spends audits; only this explicit confirmation does.
 */
export default function AuditCostDialog({
  url,
  onConfirm,
  onClose,
}: {
  url: string;
  onConfirm: (url: string) => void;
  onClose: () => void;
}) {
  const { status, loading } = useFeatureStatus({ enabled: true });
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const remaining = status?.usage?.remainingThisMonth;
  const limit = status?.usage?.monthlyLimit;
  const packCredits = Math.max(0, Number(status?.credits?.packCreditsRemaining ?? 0));
  const known = typeof remaining === 'number';
  const noneLeft = known && (remaining as number) <= 0 && packCredits <= 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-cost-title"
        className="w-full max-w-md rounded-xl border border-white/10 bg-[#0b1210] p-5 space-y-3"
      >
        <h2 id="audit-cost-title" className="text-base font-semibold text-white">
          Audit this page
        </h2>
        <p className="text-xs text-white/50 break-all">{url}</p>
        <p className="text-sm text-white/80">
          A full audit uses <strong>1 audit</strong> from your plan. It adds this page&apos;s NIST
          Trust Profile to your crawl results.
        </p>
        <p className="text-sm text-white/70">
          {loading && !status
            ? 'Checking your allowance…'
            : known
              ? `You have ${remaining}${typeof limit === 'number' ? ` of ${limit}` : ''} audits left this month${
                  packCredits > 0 ? `, plus ${packCredits} pack credits` : ''
                }.`
              : 'Your remaining audits could not be loaded. The audit page will tell you if you have none left.'}
        </p>
        {noneLeft && (
          <p className="text-sm text-amber-300">
            You have no audits left this month.{' '}
            <a href="/pricing" className="underline">
              See plans
            </a>
            .
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/80"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={noneLeft}
            onClick={() => onConfirm(url)}
            className="rounded-lg bg-[color:var(--accent-primary)] px-3 py-1.5 text-sm font-medium text-[#06231c] disabled:opacity-40"
          >
            Use 1 audit and start
          </button>
        </div>
      </div>
    </div>
  );
}
