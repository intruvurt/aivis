/**
 * Fixpack Correlation Page
 *
 * Visualizes the BRAG rule → score delta correlation model.
 * Shows which structural blockers produce the most citation movement when fixed.
 * Requires a paid plan with remediation access.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import apiFetch from '../utils/api.js';
import { useAuthStore } from '../stores/authStore.js';
import { uiTierFromCanonical } from '@aivis/shared-types';
import UpgradeWall from '../components/UpgradeWall.js';
import { hasPlanAccess } from '../utils/planAccess.js';

/* ── Types ─────────────────────────────────────────────────────────────── */
interface BragCorrelationRow {
  rule_id: string;
  family: 'source' | 'signal' | 'fact' | 'relationship';
  title: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  fix_count: number;
  avg_score_delta: number;
  max_score_delta: number;
  citation_acquisition_rate: number;
  avg_score_before: number;
  avg_score_after: number;
}

interface CorrelationReport {
  generated_at: string;
  total_fix_jobs_analysed: number;
  top_rules: BragCorrelationRow[];
  family_summary: Record<string, { rule_count: number; avg_delta: number; total_fixes: number }>;
}

interface PublicStats {
  total_fixes_analysed: number;
  avg_score_lift: number;
  top_rule_id: string | null;
  top_family: string | null;
  citation_acquisition_rate_pct: number;
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const FAMILY_COLORS: Record<string, string> = {
  source: 'text-blue-400 bg-blue-400/10',
  signal: 'text-purple-400 bg-purple-400/10',
  fact: 'text-emerald-400 bg-emerald-400/10',
  relationship: 'text-amber-400 bg-amber-400/10',
};

const SEVERITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-slate-400',
};

function DeltaBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const color = value > 10 ? 'bg-emerald-500' : value > 3 ? 'bg-blue-500' : 'bg-slate-600';
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs text-slate-400 tabular-nums w-10 text-right">+{value}</span>
    </div>
  );
}

/* ── Page ───────────────────────────────────────────────────────────────── */
export default function FixpackCorrelationPage() {
  const user = useAuthStore((s) => s.user);
  const rawTier = (user as any)?.tier ?? 'observer';
  const tier = uiTierFromCanonical(rawTier as any);
  const canAccess = hasPlanAccess(rawTier as any, 'alignment');

  const [publicStats, setPublicStats] = useState<PublicStats | null>(null);
  const [report, setReport] = useState<CorrelationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [familyFilter, setFamilyFilter] = useState<string>('all');

  /* public stats always loaded */
  useEffect(() => {
    apiFetch('/api/dataset/fixpack-correlation/stats')
      .then((r: any) => setPublicStats(r?.data ?? null))
      .catch(() => {});
  }, []);

  const loadReport = useCallback(async (aggregate = false) => {
    setLoading(true);
    setError(null);
    try {
      const qs = aggregate ? '?aggregate=true' : '';
      const r: any = await apiFetch(`/api/dataset/fixpack-correlation${qs}`);
      setReport(r?.data ?? null);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load correlation report.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canAccess) loadReport();
  }, [canAccess, loadReport]);

  /* derive filtered rows */
  const filteredRules: BragCorrelationRow[] = report
    ? report.top_rules.filter((r) => familyFilter === 'all' || r.family === familyFilter)
    : [];

  const maxDelta = filteredRules.reduce((m, r) => Math.max(m, r.avg_score_delta), 0);

  /* ── Upgrade wall ─────────────────────────────────────────────────────── */
  if (!canAccess) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        {/* Stats bar available to all tiers */}
        {publicStats && (
          <div className="border-b border-slate-800 px-8 py-5 flex gap-10 flex-wrap">
            <StatChip
              label="Fix Jobs Analysed"
              value={publicStats.total_fixes_analysed.toLocaleString()}
            />
            <StatChip label="Avg Score Lift" value={`+${publicStats.avg_score_lift}`} accent />
            <StatChip
              label="Citation Acquisition Rate"
              value={`${publicStats.citation_acquisition_rate_pct}%`}
              accent
            />
            {publicStats.top_family && (
              <StatChip label="Highest-Impact Family" value={publicStats.top_family} />
            )}
          </div>
        )}
        <div className="flex-1 flex items-center justify-center p-8">
          <UpgradeWall
            feature="Fixpack Correlation Model"
            requiredTier="alignment"
            description="See exactly which BRAG structural rules produce the highest citation score lift when fixed. Backed by real fix job data."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* ── Header ── */}
      <div className="border-b border-slate-800 px-8 py-6">
        <div className="max-w-6xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <div className="flex items-center gap-3 mb-1">
              <span className="text-xs font-mono text-slate-500 uppercase tracking-widest">
                Dataset Studio
              </span>
              <span className="text-slate-700">/</span>
              <span className="text-xs font-mono text-blue-400 uppercase tracking-widest">
                Fixpack Correlation
              </span>
            </div>
            <h1 className="text-2xl font-bold text-white">Fixpack Correlation Model</h1>
            <p className="mt-1 text-slate-400 text-sm max-w-2xl">
              Which BRAG structural rules produce the highest score lift when resolved? Aggregated
              across all fix jobs with verified before/after scores.
            </p>
          </motion.div>

          {/* Stats row */}
          {(publicStats || report) && (
            <div className="mt-5 flex gap-8 flex-wrap">
              {report && (
                <StatChip
                  label="Fix Jobs Analysed"
                  value={report.total_fix_jobs_analysed.toLocaleString()}
                />
              )}
              {publicStats && (
                <StatChip
                  label="Platform Avg Lift"
                  value={`+${publicStats.avg_score_lift} pts`}
                  accent
                />
              )}
              {publicStats && (
                <StatChip
                  label="Citation Acquisition Rate"
                  value={`${publicStats.citation_acquisition_rate_pct}%`}
                  accent
                />
              )}
              {report && (
                <StatChip label="Rules Tracked" value={report.top_rules.length.toString()} />
              )}
              {report?.generated_at && (
                <StatChip
                  label="Generated"
                  value={new Date(report.generated_at).toLocaleString()}
                />
              )}
            </div>
          )}
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-8 py-8">
        {/* ── Family summary cards ── */}
        {report?.family_summary && Object.keys(report.family_summary).length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            {Object.entries(report.family_summary).map(([fam, stats]) => (
              <motion.button
                key={fam}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={() => setFamilyFilter(familyFilter === fam ? 'all' : fam)}
                className={`rounded-xl border p-4 text-left transition-all ${
                  familyFilter === fam
                    ? 'border-blue-500/50 bg-blue-500/10'
                    : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                }`}
              >
                <span
                  className={`text-xs font-mono uppercase px-2 py-0.5 rounded-full ${FAMILY_COLORS[fam] || 'text-slate-400 bg-slate-800'}`}
                >
                  {fam}
                </span>
                <div className="mt-2 text-xl font-bold text-white">+{stats.avg_delta}</div>
                <div className="text-xs text-slate-500">avg score delta</div>
                <div className="text-xs text-slate-600 mt-1">
                  {stats.total_fixes.toLocaleString()} fixes · {stats.rule_count} rules
                </div>
              </motion.button>
            ))}
          </div>
        )}

        {/* ── Correlation table ── */}
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-2 border-blue-500/40 border-t-blue-500 rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-red-400 text-sm">
            {error}
          </div>
        ) : filteredRules.length === 0 ? (
          <div className="text-center py-20 text-slate-500 text-sm">
            No correlation data yet. Fix jobs appear here as they complete with before/after scores.
          </div>
        ) : (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2">
            {/* Column headers */}
            <div className="grid grid-cols-12 gap-4 px-4 py-2 text-xs text-slate-600 font-mono uppercase tracking-wider">
              <div className="col-span-3">Rule ID</div>
              <div className="col-span-2">Family / Severity</div>
              <div className="col-span-4">Avg Score Delta</div>
              <div className="col-span-1 text-right">Fixes</div>
              <div className="col-span-2 text-right">Citation Acq.</div>
            </div>

            {filteredRules.map((rule, idx) => (
              <motion.div
                key={rule.rule_id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.02 }}
                className="grid grid-cols-12 gap-4 items-center px-4 py-3 rounded-lg bg-slate-900/60 border border-slate-800/50 hover:border-slate-700 transition-colors"
              >
                <div className="col-span-3">
                  <div className="text-sm font-mono text-white truncate">{rule.rule_id}</div>
                  {rule.title !== rule.rule_id && (
                    <div className="text-xs text-slate-500 truncate">{rule.title}</div>
                  )}
                </div>
                <div className="col-span-2 space-y-1">
                  <span
                    className={`text-xs font-mono px-1.5 py-0.5 rounded ${FAMILY_COLORS[rule.family] || 'text-slate-400 bg-slate-800'}`}
                  >
                    {rule.family}
                  </span>
                  <div className={`text-xs ${SEVERITY_COLORS[rule.severity]}`}>{rule.severity}</div>
                </div>
                <div className="col-span-4">
                  <DeltaBar value={rule.avg_score_delta} max={maxDelta} />
                  <div className="text-xs text-slate-600 mt-1">
                    {rule.avg_score_before} → {rule.avg_score_after} (max: +{rule.max_score_delta})
                  </div>
                </div>
                <div className="col-span-1 text-right text-sm text-slate-300 tabular-nums">
                  {rule.fix_count}
                </div>
                <div className="col-span-2 text-right">
                  <span
                    className={`text-sm font-mono ${rule.citation_acquisition_rate >= 50 ? 'text-emerald-400' : 'text-slate-400'}`}
                  >
                    {rule.citation_acquisition_rate}%
                  </span>
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}

        {/* Reload as aggregate (for signal+) */}
        {canAccess && hasPlanAccess(rawTier as any, 'signal') && (
          <div className="mt-6 flex justify-end">
            <button
              onClick={() => loadReport(true)}
              disabled={loading}
              className="text-xs text-slate-500 hover:text-slate-300 transition-colors border border-slate-800 hover:border-slate-700 px-4 py-2 rounded-lg"
            >
              Load platform-wide aggregate
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function StatChip({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <div className={`text-lg font-bold ${accent ? 'text-emerald-400' : 'text-white'}`}>
        {value}
      </div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}
