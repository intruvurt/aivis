import React from 'react';
import { useAuthStore } from '../stores/authStore';
import { meetsMinimumTier } from '@shared/types';
import { useNavigate } from 'react-router-dom';
import UpgradeWall from '../components/UpgradeWall';
import { BarChart3, Globe, Users, ArrowRight } from 'lucide-react';
import CitationTrendSparkline from '../components/CitationTrendSparkline';
import CompetitorShareTable from '../components/CompetitorShareTable';
import { useEffect, useState } from 'react';
import apiFetch from '../utils/api';
import type { PublicBenchmarkPayload } from '../../../server/src/services/publicBenchmarkService';

export default function BenchmarksPage() {
  const { user, isHydrated } = useAuthStore();
  const userTier = (user?.tier as string) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'starter');
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [benchmarks, setBenchmarks] = useState<PublicBenchmarkPayload['benchmarks'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [modalValues, setModalValues] = useState<{name?:string;type?:'filter'|'snapshot';niche?:string;min_score?:number;urls?:string[]}>({});
  const [exporting, setExporting] = useState(false);

  if (!isHydrated) return null;

  useEffect(() => {
    let mounted = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch('/api/public/benchmarks');
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'Failed to load benchmarks');
        if (mounted && json?.benchmarks) setBenchmarks(json.benchmarks);
      } catch (err: any) {
        if (mounted) setError(err?.message || 'Failed to load benchmarks');
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void run();
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="benchmarks-page space-y-6">
          <p className="mt-1 text-sm text-slate-400">
            See how your site compares to 500+ audited entities across niches.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-sm text-white/60">
          <ArrowRight className="h-4 w-4" /> Browse benchmarks
        </div>
      </header>

      <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
        {loading && <div className="animate-pulse h-24 rounded-xl bg-white/5" />}
        {error && <p className="text-sm text-red-400">{error}</p>}
        {!loading && !error && benchmarks && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
              <h3 className="text-sm font-semibold text-white">Platform median</h3>
              <p className="text-xs text-white/50 mt-2">
                Median visibility score: {benchmarks.median_score}%
              </p>
            </div>
            <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
              <h3 className="text-sm font-semibold text-white">Industry averages</h3>
              <p className="text-xs text-white/50 mt-2">
                Avg score: {benchmarks.avg_score}% · Audits:{' '}
                {benchmarks.total_audits.toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
              <h3 className="text-sm font-semibold text-white">Trend</h3>
              <p className="text-xs text-white/50 mt-2">
                Platform-level trends available; run an audit for URL-specific trends.
              </p>
            </div>
          </div>
        )}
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
            {!benchmarks && <p className="text-xs text-white/50">Loading dimension averages…</p>}
            {benchmarks && (
              <ul className="text-xs text-white/60 space-y-2">
                {benchmarks.category_averages.map((c) => (
                  <li key={c.label}>
                    {c.label}: {c.avg_score}{' '}
                    <span className="text-slate-500">· n={c.sample_count}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
        <h3 className="text-sm font-semibold text-white mb-3">Gap vs. Benchmark</h3>
        <p className="text-xs text-white/50">
          {benchmarks
            ? `Platform average: ${benchmarks.avg_score}%. Run a citation test to get your URL-specific gap and prescriptive fixes.`
            : 'Run a citation test to compute your gap vs. the platform benchmark.'}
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
          <button
            className="rounded-lg border border-white/10 px-3 py-2 text-sm text-white/70"
            onClick={async () => {
              if (saving) return;
              setSaving(true);
              try {
                const lbRes = await apiFetch('/api/benchmarks/leaderboard?limit=20');
                const lbJson = await lbRes.json();
                if (!lbRes.ok) throw new Error(lbJson?.error || 'Failed to fetch leaderboard');
                const rows = lbJson.leaderboard || [];
                const urls = rows.map((r: any) => r.url).filter(Boolean);
                if (urls.length === 0) throw new Error('No leaderboard rows to snapshot');
                setModalValues({ type: 'snapshot', name: `Leaderboard snapshot ${new Date().toISOString().slice(0,10)}`, urls });
                setShowSaveModal(true);
              } catch (err: any) {
                toast.error(err?.message || 'Save failed');
                setSaving(false);
              }
            }}
          >
            {saving ? 'Saving…' : 'Save cohort snapshot'}
          </button>
          <button
            className="rounded-lg border border-white/10 px-3 py-2 text-sm text-white/70"
            onClick={async () => {
              if (exporting) return;
              setExporting(true);
              try {
                // fetch user's cohorts and pick the most recent
                const listRes = await apiFetch('/api/benchmarks/cohorts');
                const listJson = await listRes.json();
                if (!listRes.ok) throw new Error(listJson?.error || 'Failed to list cohorts');
                const cohorts = listJson.cohorts || [];
                if (cohorts.length === 0) throw new Error('No cohorts found. Save a cohort first');
                const cohort = cohorts[0];
                const csvRes = await apiFetch(
                  `/api/benchmarks/export?cohortId=${encodeURIComponent(cohort.id)}`
                );
                if (!csvRes.ok) {
                  const tj = await csvRes.json().catch(() => ({}));
                  throw new Error(tj?.error || 'Export failed');
                }
                const blob = await csvRes.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `benchmark-cohort-${cohort.id}.csv`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(url);
              } catch (err: any) {
                toast.error(err?.message || 'Export failed');
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? 'Exporting…' : 'Export latest cohort CSV'}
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

      {showSaveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-md rounded-lg bg-white p-6">
            <h2 className="text-lg font-semibold mb-3">Save cohort</h2>
            <label className="block text-sm">Name</label>
            <input className="w-full mb-2 p-2 border rounded" value={modalValues.name || ''} onChange={(e)=>setModalValues(v=>({...v, name: e.target.value}))} />
            <div className="mb-2">
              <label className="mr-2"><input type="radio" checked={modalValues.type!=='filter'} onChange={()=>setModalValues(v=>({...v, type: 'snapshot'}))} /> Snapshot</label>
              <label className="ml-4"><input type="radio" checked={modalValues.type==='filter'} onChange={()=>setModalValues(v=>({...v, type: 'filter'}))} /> Recomputable filter</label>
            </div>
            {modalValues.type === 'filter' && (
              <div className="space-y-2 mb-3">
                <label className="block text-sm">Niche (optional)</label>
                <input className="w-full p-2 border rounded" value={modalValues.niche || ''} onChange={(e)=>setModalValues(v=>({...v, niche: e.target.value}))} />
                <label className="block text-sm">Min score (optional)</label>
                <input type="number" min={0} max={100} className="w-full p-2 border rounded" value={typeof modalValues.min_score==='number'?String(modalValues.min_score):''} onChange={(e)=>setModalValues(v=>({...v, min_score: e.target.value?Number(e.target.value):undefined}))} />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button className="px-3 py-2 rounded border" onClick={()=>{ setShowSaveModal(false); setSaving(false); }}>Cancel</button>
              <button
                className="px-3 py-2 rounded bg-teal-600 text-white"
                onClick={async ()=>{
                  if (saving) return;
                  try {
                    setSaving(true);
                    const name = (modalValues.name || (`Cohort ${new Date().toISOString().slice(0,10)}`)).trim();
                    if (!name) throw new Error('Name required');
                    const body: any = { name, description: 'Saved from Benchmarks UI' };
                    if (modalValues.type === 'filter') {
                      body.filters = {};
                      if (modalValues.niche) body.filters.niche = modalValues.niche;
                      if (typeof modalValues.min_score === 'number') body.filters.min_score = modalValues.min_score;
                    } else {
                      body.urls = modalValues.urls || [];
                    }
                    const res = await apiFetch('/api/benchmarks/cohorts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
                    const j = await res.json().catch(()=>({}));
                    if (!res.ok) throw new Error(j?.error || 'Failed to save cohort');
                    setShowSaveModal(false);
                    toast.success('Cohort saved');
                  } catch (err: any) {
                    toast.error(err?.message || 'Save failed');
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {saving ? 'Saving…' : 'Save cohort'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
