import React from 'react';
import { useAuthStore } from '../stores/authStore';
import { meetsMinimumTier } from '@shared/types';
import { useNavigate } from 'react-router-dom';
import UpgradeWall from '../components/UpgradeWall';
import { BarChart3, Globe, Users, ArrowRight } from 'lucide-react';
import CitationTrendSparkline from '../components/CitationTrendSparkline';
import CompetitorShareTable from '../components/CompetitorShareTable';

export default function BenchmarksPage() {
  const { user, isHydrated } = useAuthStore();
  const userTier = (user?.tier as string) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'starter');
  const navigate = useNavigate();

  if (!isHydrated) return null;

  return (
    <div className="benchmarks-page space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white">
            AI Citation Readiness Benchmarks 2026
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            See how your site compares to 500+ audited entities across niches.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-sm text-white/60">
          <ArrowRight className="h-4 w-4" /> Browse benchmarks
        </div>
      </header>

      <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
            <h3 className="text-sm font-semibold text-white">Percentile</h3>
            <p className="text-xs text-white/50 mt-2">
              Your site vs. Travel niche — 45th percentile
            </p>
          </div>
          <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
            <h3 className="text-sm font-semibold text-white">Industry averages</h3>
            <p className="text-xs text-white/50 mt-2">Travel: 68/100 · Top quartile 82+</p>
          </div>
          <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
            <h3 className="text-sm font-semibold text-white">Trend</h3>
            <CitationTrendSparkline url="https://example.com" />
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
            <h3 className="text-sm font-semibold text-white mb-3">Niche Leaderboard</h3>
            <CompetitorShareTable url="https://example.com" />
          </div>
        </div>
        <div>
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
            <h3 className="text-sm font-semibold text-white mb-3">Benchmarks by dimension</h3>
            <ul className="text-xs text-white/60 space-y-2">
              <li>Schema: 68</li>
              <li>AI Readability: 74</li>
              <li>Technical Trust: 70</li>
              <li>Content Depth: 63</li>
              <li>Meta & Open Graph: 69</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
        <h3 className="text-sm font-semibold text-white mb-3">Gap vs. Benchmark</h3>
        <p className="text-xs text-white/50">
          You trail the travel average by 14 points in Entity Clarity — common fix: add Organization
          + sameAs links.
        </p>
        <div className="mt-4 flex gap-2">
          <button
            className="rounded-lg bg-teal-500 px-3 py-2 text-sm font-semibold text-black"
            onClick={() => navigate('/citations')}
          >
            Run audit
          </button>
          <button
            className="rounded-lg border border-white/10 px-3 py-2 text-sm text-white/70"
            onClick={() => navigate('/competitors')}
          >
            Compare competitors
          </button>
        </div>
      </section>

      {!hasAccess && (
        <div className="mt-6">
          <UpgradeWall
            feature="Benchmarking"
            description="View industry benchmarks, leaderboards, and cohort analytics."
            requiredTier="alignment"
            icon={<Globe className="w-12 h-12 text-white/80" />}
            featurePreview={[
              'Percentile ranking vs. niche cohorts',
              'Top performer spotlights and anonymized evidence',
              'Historical trend charts and exportable reports',
            ]}
          />
        </div>
      )}

      {hasAccess && (
        <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
          <h3 className="text-sm font-semibold text-white mb-3">Monitoring</h3>
          <p className="text-xs text-white/50">
            Track your benchmark position weekly and get alerts on significant movement.
          </p>
          <div className="mt-3">
            <button className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white/80">
              Track my benchmark
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
