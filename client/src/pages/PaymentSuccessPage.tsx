import { useEffect, useState } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useAuthSessionRestore } from '../hooks/useAuthSessionRestore.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';

export default function PaymentSuccessPage() {
  usePageMeta({
    title: "Payment Confirmed, You're All Set",
    description:
      'Your AiVIS Cite Ledger`s plan is active and your new features are unlocked. Start auditing how AI sees your business and fixing what it misses right away.',
    path: '/payment-success',
    noIndex: true,
  });
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get('session_id');
  const { restoreSession } = useAuthSessionRestore({ enabled: true, autoRun: false });
  const navigate = useNavigate();
  const [refreshed, setRefreshed] = useState(false);

  useEffect(() => {
    restoreSession().finally(() => {
      setRefreshed(true);
      // Resolve tier from sessionStorage (normal path) OR ?tier= query param
      // (fallback for mobile/private-browsing where sessionStorage is cleared mid-checkout)
      const pendingTier =
        sessionStorage.getItem('aivis_pending_tier') ||
        new URLSearchParams(window.location.search).get('tier');
      if (pendingTier) {
        void emitGrowthBrainEvent({
          eventType: 'upgrade_converted',
          source: 'payment_success',
          tier: pendingTier,
          metadata: { sessionId, pendingTier },
        });
        if (pendingTier === 'scorefix') {
          void emitGrowthBrainEvent({
            eventType: 'scorefix_purchased',
            source: 'payment_success',
            tier: pendingTier,
            metadata: { sessionId },
          });
        }
        sessionStorage.removeItem('aivis_pending_tier');
        navigate(`/app/welcome?tier=${encodeURIComponent(pendingTier)}`, { replace: true });
      }
    });
  }, [restoreSession, navigate, sessionId]);

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-md w-full text-center">
        <div className="w-20 h-20 rounded-2xl card-charcoal/30 flex items-center justify-center mx-auto mb-6">
          <span className="text-4xl"></span>
        </div>

        <div className="lonely-text mb-4">
          <h1 className="text-2xl font-bold text-white mb-3">Payment Successful!</h1>
          <p className="text-white/55">
            Thank you for upgrading your plan. Your new features are now active.
          </p>
        </div>

        {sessionId && (
          <p className="text-white/60 text-xs mb-6 lonely-text inline-block">
            Session: {sessionId.slice(0, 20)}…
          </p>
        )}

        {!refreshed && (
          <p className="text-white/80 text-sm mb-6 animate-pulse lonely-text inline-block">
            Updating your account…
          </p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            to="/app/scan"
            className="px-6 py-2.5 rounded-xl bg-charcoal hover:bg-charcoal text-white text-sm font-semibold transition-colors"
          >
            Start Analyzing
          </Link>
          <Link
            to="/app/billing"
            className="px-6 py-2.5 rounded-xl bg-charcoal-light hover:bg-charcoal text-white/75 text-sm font-semibold transition-colors border border-white/10"
          >
            View Billing
          </Link>
        </div>
      </div>
    </div>
  );
}
