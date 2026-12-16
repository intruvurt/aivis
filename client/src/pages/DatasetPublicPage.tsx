/**
 * DatasetPublicPage, Public landing page for /dataset.
 *
 * Describes Dataset Studio (/app/dataset) as it exists: the user's own
 * audit recommendations and pasted text, AI labels, marked AI examples,
 * and entry verification. No public benchmark, no export API.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Database } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import {
  buildWebPageSchema,
  buildBreadcrumbSchema,
} from '../lib/seoSchema.js';

export default function DatasetPublicPage() {
  usePageMeta({
    title: 'Dataset Studio, Turn AiVIS Audit Findings into a Labeled Dataset',
    description:
      'Dataset Studio collects the recommendations from your AiVIS audits and any text you paste into one list, labels each entry with AI, and verifies entries so you can prove later they have not changed. Available on Signal and Agency plans.',
    path: '/dataset',
    structuredData: [
      buildWebPageSchema({
        path: '/dataset',
        name: 'AiVIS Dataset Studio',
        description:
          'Collect audit recommendations and pasted text in one list, label them with AI, add clearly marked AI examples, and verify entries.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Dataset Studio', path: '/dataset' },
      ]),
    ],
  });

  return (
    <PublicPageFrame
      icon={Database}
      title="AiVIS Dataset Studio"
      subtitle="Your audit findings and notes, labeled and verified in one place"
      backTo="/"
    >
      {/* Direct answer */}
      <section className="mb-8 p-5 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04]">
        <p className="text-white text-base font-medium leading-relaxed">
          Dataset Studio is a workspace inside AiVIS for Signal and Agency plans. Every
          recommendation from your{' '}
          <Link to="/audit-methodology" className="text-emerald-400 hover:underline font-medium">
            AiVIS audits
          </Link>{' '}
          is added to it automatically, and you can paste in your own text too. Each entry is
          labeled with AI and can be verified, so you can prove later that it has not changed. It
          holds your own data only. It is not a public benchmark of other websites.
        </p>
      </section>

      {/* What it does */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-5">What Can You Do in Dataset Studio?</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {[
            {
              label: 'Collect audit findings',
              detail:
                'Recommendations from each audit you run are added as entries, so nothing gets lost between audits.',
            },
            {
              label: 'Add your own text',
              detail:
                'Paste in content, notes, or answers you want to keep alongside your audit findings.',
            },
            {
              label: 'Label entries with AI',
              detail:
                'Each entry is tagged with a category, severity, and the key names it mentions, so you can sort and review it quickly.',
            },
            {
              label: 'Add AI examples',
              detail:
                'Generate extra example entries. They are always marked as AI-made so they never mix with your real data.',
            },
            {
              label: 'Verify entries',
              detail:
                'Verifying an entry records a fingerprint of its text and labels. If either changes later, the fingerprint no longer matches.',
            },
          ].map((item) => (
            <div key={item.label} className="p-4 rounded-lg border border-white/10 bg-white/[0.02]">
              <dt className="text-sm font-semibold text-emerald-400 mb-1">{item.label}</dt>
              <dd className="text-slate-400 text-sm leading-relaxed">{item.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Access */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">How Do I Get Access?</h2>
        <p className="text-slate-300 leading-relaxed mb-4">
          Dataset Studio is included in the Signal and Agency plans. Once you upgrade, open it from
          the app menu.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/signal-tier"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-orange-500/30 text-orange-400 hover:bg-white/5 text-sm transition-colors"
          >
            See the Signal plan <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/pricing"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/25 text-sm transition-colors"
          >
            Compare all plans <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>
    </PublicPageFrame>
  );
}
