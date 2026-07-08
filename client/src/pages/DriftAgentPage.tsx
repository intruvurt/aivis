import React, { useCallback, useMemo, useState } from 'react';
import { Radar } from 'lucide-react';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { FOUNDER_SAME_AS, ORGANIZATION_SAME_AS } from '../lib/seoSchema.js';
import { PRICING } from '@aivis/shared-types';
import { getClientTierLimits } from '../lib/clientTierLimits.js';

type CheckStatus = 'pass' | 'fail';

type CheckResult = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
};

type DocSnapshot = {
  url: string;
  body: string;
};

const BOT_DOC_URLS = ['/llms.txt', '/robots.txt', '/content-signals.txt', '/crawlers.txt'];

function hasAllNeedles(haystack: string, needles: string[]): { ok: boolean; missing: string[] } {
  const missing = needles.filter((needle) => !haystack.includes(needle));
  return { ok: missing.length === 0, missing };
}

export default function DriftAgentPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [results, setResults] = useState<CheckResult[]>([]);

  const criticalFounderLinks = useMemo(
    () => [
      'https://linkedin.com/in/web4aidev',
      'https://orcid.org/0009-0008-3844-4738',
      'https://dev.to/aivisbiz',
      'https://github.com/dobleduche',
    ],
    []
  );

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const snapshots: DocSnapshot[] = await Promise.all(
        BOT_DOC_URLS.map(async (url) => {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) {
            throw new Error(`Failed to load ${url} (${res.status})`);
          }
          const body = await res.text();
          return { url, body };
        })
      );

      const mergedDocs = snapshots.map((doc) => doc.body).join('\n');

      const checks: CheckResult[] = [];

      checks.push({
        id: 'org-name',
        label: 'Canonical org name consistency',
        status: mergedDocs.includes('AiVIS Cite Ledger') ? 'pass' : 'fail',
        detail: mergedDocs.includes('AiVIS Cite Ledger')
          ? 'AiVIS Cite Ledger appears across crawler-facing docs.'
          : 'Missing canonical organization name in crawler-facing docs.',
      });

      const founderCheck = hasAllNeedles(mergedDocs, criticalFounderLinks);
      checks.push({
        id: 'founder-links',
        label: 'Founder link consistency (critical)',
        status: founderCheck.ok ? 'pass' : 'fail',
        detail: founderCheck.ok
          ? 'Critical founder links are present in bot-facing docs.'
          : `Missing founder links: ${founderCheck.missing.join(', ')}`,
      });

      const orgNeedles = [
        'https://aivis.biz',
        'https://linkedin.com/company/aivis-cite-ledger',
        'https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit',
      ];
      const orgCheck = hasAllNeedles(mergedDocs, orgNeedles);
      checks.push({
        id: 'org-links',
        label: 'Organization link consistency (critical)',
        status: orgCheck.ok ? 'pass' : 'fail',
        detail: orgCheck.ok
          ? 'Critical organization links are present in bot-facing docs.'
          : `Missing organization links: ${orgCheck.missing.join(', ')}`,
      });

      const observerAudits = getClientTierLimits('observer').auditsPerMonth;
      const hasObserverRateLimit = observerAudits !== 'custom' && observerAudits > 0;
      const hasSignalApi = getClientTierLimits('signal').tamAgent !== 'none';
      const hasAgencyHigherApi =
        getClientTierLimits('agency').tamAgent === 'advanced' &&
        getClientTierLimits('signal').tamAgent !== 'none';
      const tierGatingOk = hasObserverRateLimit && hasSignalApi && hasAgencyHigherApi;
      checks.push({
        id: 'tier-gating',
        label: 'Tier gating and rate-limit progression',
        status: tierGatingOk ? 'pass' : 'fail',
        detail: tierGatingOk
          ? 'Observer remains rate-limited (not fully locked), and Agency has higher API capacity than Signal.'
          : 'Tier progression check failed. Verify observer/signal/agency limits in @aivis/shared-types.',
      });

      const hasAgencyPricing = PRICING.agency.billing.monthly > 0;
      checks.push({
        id: 'agency-tier',
        label: 'Agency tier surfaced in pricing contract',
        status: hasAgencyPricing ? 'pass' : 'fail',
        detail: hasAgencyPricing
          ? `Agency monthly price is defined at $${PRICING.agency.billing.monthly}.`
          : 'Agency pricing missing in canonical pricing contract.',
      });

      checks.push({
        id: 'schema-authority',
        label: 'Schema authority arrays loaded',
        status: FOUNDER_SAME_AS.length > 0 && ORGANIZATION_SAME_AS.length > 0 ? 'pass' : 'fail',
        detail:
          FOUNDER_SAME_AS.length > 0 && ORGANIZATION_SAME_AS.length > 0
            ? `Founder sameAs (${FOUNDER_SAME_AS.length}) and organization sameAs (${ORGANIZATION_SAME_AS.length}) are available as canonical authority.`
            : 'Schema authority arrays are empty.',
      });

      setResults(checks);
      setCheckedAt(new Date().toISOString());
    } catch (e: any) {
      setError(e?.message || 'Drift check failed.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [criticalFounderLinks]);

  const passCount = results.filter((r) => r.status === 'pass').length;
  const failCount = results.filter((r) => r.status === 'fail').length;

  return (
    <PublicPageFrame
      icon={Radar}
      title="Drift Agent"
      subtitle="Continuous authority, schema, and crawler-surface drift checker"
    >
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        <div className="rounded-xl border border-white/10 bg-black/30 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold text-white">In-App Drift Agent</h1>
              <p className="text-sm text-white/70 mt-1">
                Validates canonical schema identity against bot-facing docs and tier progression
                contracts.
              </p>
            </div>
            <button
              onClick={runCheck}
              disabled={loading}
              className="rounded-lg border border-cyan-400/40 px-4 py-2 text-sm text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-60"
            >
              {loading ? 'Running...' : 'Run Drift Check'}
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3 text-sm">
            <div className="rounded-lg border border-white/10 p-3 text-white/80">
              Checks: {results.length}
            </div>
            <div className="rounded-lg border border-emerald-400/25 p-3 text-emerald-200">
              Pass: {passCount}
            </div>
            <div className="rounded-lg border border-rose-400/25 p-3 text-rose-200">
              Fail: {failCount}
            </div>
          </div>

          {checkedAt && <p className="mt-3 text-xs text-white/55">Last check: {checkedAt}</p>}
          {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}
        </div>

        {results.length > 0 && (
          <div className="rounded-xl border border-white/10 bg-black/30 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-white/5 text-white/70">
                <tr>
                  <th className="text-left px-4 py-3">Check</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3">Detail</th>
                </tr>
              </thead>
              <tbody>
                {results.map((result) => (
                  <tr key={result.id} className="border-t border-white/10">
                    <td className="px-4 py-3 text-white">{result.label}</td>
                    <td className="px-4 py-3">
                      <span
                        className={result.status === 'pass' ? 'text-emerald-300' : 'text-rose-300'}
                      >
                        {result.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-white/75">{result.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PublicPageFrame>
  );
}
