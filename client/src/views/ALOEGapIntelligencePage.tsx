import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Brain,
  AlertTriangle,
  Zap,
  Layers,
  ArrowRight,
  Loader2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame.js';
import { apiFetch } from '../utils/api.js';
import { useActiveSite, withSiteId } from '../utils/siteScope.js';
import { ALOE_GAP_META } from '../constants/aloeSeedPrompts.js';

// ── Types ─────────────────────────────────────────────────────────────────────

interface GapBreakdown {
  type: string;
  count: number;
  severity: 'critical' | 'high' | 'medium' | 'low';
  problem: string;
  impact: string;
  fix_preview: string;
  affected_pages: number;
}

interface TopInsight {
  problem: string;
  impact: string;
  fix: string;
  affected_pages: string[];
}

interface GapData {
  breakdown: GapBreakdown[];
  top_insights: TopInsight[];
  total_gaps: number;
  scan_id: string | null;
}

// ── Gap card ──────────────────────────────────────────────────────────────────

function SeverityBadge({ severity }: { severity: GapBreakdown['severity'] }) {
  const map = {
    critical: 'text-rose-400 bg-rose-400/10 border-rose-400/20',
    high: 'text-orange-400 bg-orange-400/10 border-orange-400/20',
    medium: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
    low: 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20',
  };
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded-full border font-semibold ${map[severity]}`}
    >
      {severity}
    </span>
  );
}

function GapCard({
  gap,
  onFix,
  fixing,
}: {
  gap: GapBreakdown;
  onFix: () => void;
  fixing: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const meta = ALOE_GAP_META[gap.type];

  return (
    <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-lg">{meta?.icon ?? '⚙️'}</span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-[#ffe5c1]">
                {meta?.label ?? gap.type}
              </span>
              <SeverityBadge severity={gap.severity} />
            </div>
            <span className="text-xs text-[#ffe5c1]/40">{gap.affected_pages} pages affected</span>
          </div>
        </div>
        <span className={`text-2xl font-bold ${meta?.color ?? 'text-[#f4b860]'}`}>{gap.count}</span>
      </div>

      <p className="text-xs text-[#ffe5c1]/60 mb-2 leading-relaxed">{gap.problem}</p>
      <p className="text-xs text-rose-300/70 mb-3">
        <span className="font-semibold text-rose-400">Impact:</span> {gap.impact}
      </p>

      <button
        className="text-[10px] text-[#ffe5c1]/40 flex items-center gap-1 mb-2 hover:text-[#ffe5c1]/60 transition-colors"
        onClick={() => setExpanded((x) => !x)}
      >
        {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        Fix preview
      </button>

      {expanded && (
        <div className="bg-[#1a1a1a] border border-[#f4b860]/10 rounded-xl px-3 py-2 mb-3">
          <p className="text-xs text-[#ffe5c1]/60 leading-relaxed">{gap.fix_preview}</p>
        </div>
      )}

      <button
        onClick={onFix}
        disabled={fixing}
        className="flex items-center gap-2 text-xs text-[#f4b860] border border-[#f4b860]/30 px-3 py-1.5 rounded-xl hover:bg-[#f4b860]/10 transition-colors disabled:opacity-50"
      >
        {fixing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
        Apply Fix
      </button>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ALOEGapIntelligencePage() {
  const [data, setData] = useState<GapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [fixing, setFixing] = useState<string | null>(null);

  // Picked site in the top bar; null means no site picked (user-wide view).
  const activeSiteId = useActiveSite()?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch(withSiteId('/api/aloe/gaps', activeSiteId))
      .then((r) => r.json())
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSiteId]);

  const handleFix = async (gapType: string) => {
    setFixing(gapType);
    try {
      await apiFetch(`/api/aloe/autofix/${gapType}`, { method: 'POST' });
    } finally {
      setFixing(null);
    }
  };

  // Static fallback breakdown mirroring seed prompt gap_types
  const fallbackBreakdown: GapBreakdown[] = [
    {
      type: 'structure_missing',
      count: 0,
      severity: 'high',
      problem: 'Pages lack structured content that AI can extract into answers.',
      impact: 'AI cannot cite your brand when structured extraction is required.',
      fix_preview: 'Add answer blocks, Q&A sections, and headlined content to target pages.',
      affected_pages: 0,
    },
    {
      type: 'weak_claims',
      count: 0,
      severity: 'medium',
      problem: 'Existing content makes claims without evidence anchors.',
      impact: 'AI skips weakly evidenced content in favour of cited competitors.',
      fix_preview: 'Add statistics, case study callouts, and verifiable claims to key pages.',
      affected_pages: 0,
    },
    {
      type: 'missing_schema',
      count: 0,
      severity: 'high',
      problem: 'No machine-readable schema markup found on key pages.',
      impact: 'AI knowledge graphs cannot resolve your brand entity accurately.',
      fix_preview: 'Inject Organization, FAQPage, and SoftwareApplication JSON-LD.',
      affected_pages: 0,
    },
    {
      type: 'entity_confusion',
      count: 0,
      severity: 'critical',
      problem: 'AI models conflate your brand with competitors or adjacent entities.',
      impact: 'Citation score is split or attributed to wrong entity.',
      fix_preview:
        'Strengthen entity disambiguation via About page, schema name fields, and consistent NAP signals.',
      affected_pages: 0,
    },
  ];

  const breakdown = data?.breakdown?.length ? data.breakdown : fallbackBreakdown;
  const insights = data?.top_insights ?? [];

  return (
    <AppPageFrame
      icon={Brain}
      title="Gap Intelligence"
      subtitle="See why AI is not citing you, then run the exact fix path for each gap type."
      maxWidthClass="max-w-6xl"
    >
      <section className="mb-6 overflow-hidden rounded-[24px] border border-[#f4b860]/20 bg-[linear-gradient(135deg,rgba(244,184,96,0.18),rgba(15,15,15,0.98)_42%,rgba(15,15,15,0.94)_100%)] p-5">
        <p className="text-[10px] uppercase tracking-[0.28em] text-[#ffe5c1]/40">
          AiVIS Cite Ledger gap command layer
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-[#fff3df]">
          Find what blocks citations, then trigger fixes
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[#ffe5c1]/62">
          Each gap below maps to a specific citation loss reason. Prioritize by severity, apply the
          recommended fix, then re-test to verify recovery.
        </p>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#ffe5c1]/40">Total gaps</p>
            <p className="mt-1 text-lg font-semibold text-[#fff3df]">{data?.total_gaps ?? 0}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#ffe5c1]/40">
              Critical classes
            </p>
            <p className="mt-1 text-lg font-semibold text-rose-300">
              {breakdown.filter((gap) => gap.severity === 'critical').length}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#ffe5c1]/40">Based on</p>
            <p className="mt-1 text-sm font-semibold text-[#ffe5c1]/80">Your latest audits</p>
          </div>
        </div>
      </section>

      <section className="mb-6 rounded-2xl border border-white/10 bg-[#0f0f0f]/55 p-4">
        <p className="text-[10px] uppercase tracking-[0.22em] text-[#ffe5c1]/45">
          Close your highest-impact citation gaps first
        </p>
        <div className="mt-2 space-y-1.5 text-xs text-[#ffe5c1]/72">
          <p>1. Open critical gaps first to fix the highest citation blockers.</p>
          <p>2. Use Run Fix to push remediation for the selected gap class.</p>
          <p>3. Move to Auto-Optimize if you want fixes and re-tests to run continuously.</p>
        </div>
        <p className="mt-3 text-[11px] text-[#ffe5c1]/55">
          Continuous automation is an Alignment+ workflow.{' '}
          <Link to="/pricing#alignment" className="text-[#f4b860] hover:text-[#ffe5c1]">
            View plans
          </Link>
          .
        </p>
      </section>

      {/* Summary bar */}
      {data && (
        <div className="flex items-center gap-3 mb-6 bg-[#0f0f0f] border border-[#f4b860]/15 rounded-2xl px-5 py-3">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span className="text-sm text-[#ffe5c1]/70">
            <span className="text-rose-400 font-bold">{data.total_gaps}</span> total gaps detected
            across all prompt categories
            {data.scan_id && (
              <span className="ml-2 text-[#ffe5c1]/30 text-xs">scan: {data.scan_id}</span>
            )}
          </span>
        </div>
      )}

      {/* Gap breakdown grid */}
      <section className="mb-8">
        <h2 className="text-xs text-[#ffe5c1]/40 uppercase tracking-widest mb-4">Gap Breakdown</h2>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-[#ffe5c1]/40 py-8 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> Analysing gaps…
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {breakdown.map((gap) => (
              <GapCard
                key={gap.type}
                gap={gap}
                onFix={() => handleFix(gap.type)}
                fixing={fixing === gap.type}
              />
            ))}
          </div>
        )}
      </section>

      {/* Top insights */}
      {insights.length > 0 && (
        <section>
          <h2 className="text-xs text-[#ffe5c1]/40 uppercase tracking-widest mb-4">Top Insights</h2>
          <div className="flex flex-col gap-3">
            {insights.map((ins, i) => (
              <div
                key={i}
                className="bg-[#0f0f0f] border border-[#f4b860]/10 rounded-[16px] px-5 py-4"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <span className="text-[10px] uppercase text-rose-400 tracking-widest block mb-1">
                      Problem
                    </span>
                    <p className="text-xs text-[#ffe5c1]/70">{ins.problem}</p>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-amber-400 tracking-widest block mb-1">
                      Impact
                    </span>
                    <p className="text-xs text-[#ffe5c1]/70">{ins.impact}</p>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-emerald-400 tracking-widest block mb-1">
                      Fix
                    </span>
                    <p className="text-xs text-[#ffe5c1]/70">{ins.fix}</p>
                  </div>
                </div>
                {ins.affected_pages?.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {ins.affected_pages.map((pg) => (
                      <span
                        key={pg}
                        className="text-[10px] text-[#ffe5c1]/40 bg-white/5 px-2 py-0.5 rounded-full"
                      >
                        {pg}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* CTA to auto-optimize */}
      <div className="mt-8 flex items-center justify-between bg-[#f4b860]/05 border border-[#f4b860]/20 rounded-[20px] px-6 py-4">
        <div>
          <p className="text-sm font-semibold text-[#ffe5c1]">
            Ready to close all gaps automatically?
          </p>
          <p className="text-xs text-[#ffe5c1]/40 mt-0.5">
            Enable autonomous remediation in Auto-Optimize
          </p>
        </div>
        <Link
          to="/app/aloe/auto-optimize"
          className="flex items-center gap-2 text-xs font-bold text-[#f4b860] border border-[#f4b860]/30 px-4 py-2 rounded-xl hover:bg-[#f4b860]/10 transition-colors"
        >
          Auto-Optimize <ArrowRight className="w-3 h-3" />
        </Link>
      </div>
    </AppPageFrame>
  );
}
