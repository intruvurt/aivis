import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  ShieldCheck,
  AlertTriangle,
  Target,
  Search,
  Filter,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Zap,
  Lock,
  FileText,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame.js';
import Spinner from '../components/Spinner.js';
import apiFetch from '../utils/api.js';
import { siteHostOf, useActiveSite, withSiteId } from '../utils/siteScope.js';
import {
  buildPatternRegistry,
  type PatternAuditRow,
  type RegistryPattern,
  type RegistryScope,
} from '../utils/patternRegistry.js';
import { useEffectiveTheme } from '../stores/settingsStore.js';
import {
  CANONICAL_DIMENSIONS,
  CANONICAL_WEIGHTS,
  CANONICAL_DIMENSION_LABELS,
  type CanonicalDimension,
  type EvidenceLedgerProjection,
} from '@aivis/shared-types';

interface AuditRow extends PatternAuditRow {
  query_insights?: Array<{ query?: string; niche?: string; score?: number }>;
}

/** Real ledger entry IDs are long (`ledger:<auditId>:<kind>:<ref>`); show the tail. */
function shortLedgerId(id: string): string {
  const parts = String(id || '')
    .split(':')
    .filter(Boolean);
  const tail = parts.length > 2 ? parts.slice(2).join(':') : String(id || '');
  return tail.length > 28 ? `${tail.slice(0, 27)}…` : tail;
}

// Display colors per canonical dimension. Labels and weights come from the
// canonical AVS-v3 registry in @aivis/shared-types (the same table the scorer
// uses), so this page cannot drift from the scoring model.
const DIMENSION_COLORS: Record<CanonicalDimension, { color: string; bar: string }> = {
  schema_structured_data: { color: 'text-orange-300', bar: 'bg-orange-400' },
  entity_heading_signals: { color: 'ui-accent-text', bar: 'ui-accent-bg-bar' },
  authority_eeat: { color: 'text-sky-300', bar: 'bg-sky-400' },
  meta_tags_open_graph: { color: 'text-indigo-300', bar: 'bg-indigo-400' },
  content_depth: { color: 'text-violet-300', bar: 'bg-violet-400' },
  crawlability_bot_access: { color: 'text-teal-300', bar: 'bg-teal-400' },
  renderability_page_speed: { color: 'text-emerald-300', bar: 'bg-emerald-400' },
  citation_signal_quality: { color: 'text-amber-300', bar: 'bg-amber-400' },
  indexability_link_graph: { color: 'text-rose-300', bar: 'bg-rose-400' },
  security_trust_signals: { color: 'text-pink-300', bar: 'bg-pink-400' },
};

const MAX_DIMENSION_WEIGHT = Math.max(...CANONICAL_DIMENSIONS.map((k) => CANONICAL_WEIGHTS[k]));
const DIMENSION_WEIGHT_TOTAL = CANONICAL_DIMENSIONS.reduce(
  (sum, k) => sum + CANONICAL_WEIGHTS[k],
  0
);

const SCORING_DIMENSIONS = CANONICAL_DIMENSIONS.map((key) => ({
  key,
  label: CANONICAL_DIMENSION_LABELS[key],
  weight: CANONICAL_WEIGHTS[key],
  widthPct: Math.round((CANONICAL_WEIGHTS[key] / MAX_DIMENSION_WEIGHT) * 100),
  ...DIMENSION_COLORS[key],
}));

const COMPARISON_ROWS = [
  'Evidence-based findings',
  'Page-specific proof',
  'AI citation focus',
  'Traceable audit trail',
];

function StatusBadge({ status }: { status: 'pass' | 'partial' | 'fail' }) {
  const cfg = {
    pass: 'ui-accent-border-strong ui-accent-bg-soft ui-accent-text',
    partial: 'ui-accent-border-strong ui-accent-bg-soft ui-accent-text',
    fail: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest ${cfg[status]}`}
    >
      {status}
    </span>
  );
}

export default function EvidenceRegistryPage() {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const [loading, setLoading] = useState(true);
  // Picked site in the top bar. The ledger and the site layer of the Pattern
  // Registry read only its audits; the global layer reads all of the user's.
  const activeSite = useActiveSite();
  const activeSiteId = activeSite?.id ?? null;
  const [allAudits, setAllAudits] = useState<AuditRow[]>([]);
  const [siteAudits, setSiteAudits] = useState<AuditRow[]>([]);
  const [registryScope, setRegistryScope] = useState<RegistryScope>('site');
  const [latestProjection, setLatestProjection] = useState<EvidenceLedgerProjection | null>(null);
  const [projectionLocked, setProjectionLocked] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | RegistryPattern['category']>('all');
  const [expandedEntries, setExpandedEntries] = useState<Set<string>>(new Set());
  const [registryPage, setRegistryPage] = useState(1);
  const registryPageSize = 25;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setLatestProjection(null);
      setProjectionLocked(false);
      const readRows = async (path: string): Promise<AuditRow[]> => {
        const response = await apiFetch(path);
        const payload = (await response.json().catch(() => null)) as
          { audits?: AuditRow[] } | AuditRow[] | null;
        return Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.audits)
            ? payload.audits
            : [];
      };
      try {
        const [allRows, siteRows] = await Promise.all([
          readRows('/api/audits?limit=40'),
          activeSiteId
            ? readRows(withSiteId('/api/audits?limit=40', activeSiteId))
            : Promise.resolve<AuditRow[]>([]),
        ]);
        if (!cancelled) {
          setAllAudits(allRows);
          setSiteAudits(siteRows);
        }

        // The ledger shows the latest audit of the picked site, never another site's.
        const ledgerRows = activeSiteId ? siteRows : allRows;
        const latestAuditId = String(ledgerRows?.[0]?.id || '').trim();
        if (latestAuditId && UUID_RE.test(latestAuditId)) {
          const projectionResponse = await apiFetch(
            `/api/cite-ledger/audit/${encodeURIComponent(latestAuditId)}/projection`
          );
          if (projectionResponse.status === 403) {
            if (!cancelled) setProjectionLocked(true);
          } else if (projectionResponse.ok) {
            const projectionPayload = (await projectionResponse.json().catch(() => null)) as {
              projection?: EvidenceLedgerProjection;
            } | null;
            if (!cancelled) setLatestProjection(projectionPayload?.projection || null);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [activeSiteId]);

  // Without a picked site only the global layer exists.
  const effectiveScope: RegistryScope = activeSite ? registryScope : 'global';
  const registryAudits = effectiveScope === 'site' ? siteAudits : allAudits;
  const registry = useMemo(() => buildPatternRegistry(registryAudits), [registryAudits]);
  const ledgerAudits = activeSite ? siteAudits : allAudits;

  const registrySiteCount = useMemo(
    () => new Set(registryAudits.map((audit) => siteHostOf(audit.url) || 'unknown site')).size,
    [registryAudits]
  );

  const filteredRegistry = useMemo(() => {
    return registry.filter((item) => {
      const matchesFilter = categoryFilter === 'all' || item.category === categoryFilter;
      const q = query.trim().toLowerCase();
      const matchesQuery =
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.sourceSites.some((site) => site.toLowerCase().includes(q));
      return matchesFilter && matchesQuery;
    });
  }, [registry, categoryFilter, query]);

  const totalRegistryPages = Math.max(1, Math.ceil(filteredRegistry.length / registryPageSize));

  const pagedRegistry = useMemo(() => {
    const start = (registryPage - 1) * registryPageSize;
    return filteredRegistry.slice(start, start + registryPageSize);
  }, [filteredRegistry, registryPage]);

  useEffect(() => {
    setRegistryPage(1);
  }, [query, categoryFilter, effectiveScope, activeSiteId]);

  useEffect(() => {
    if (registryPage > totalRegistryPages) {
      setRegistryPage(totalRegistryPages);
    }
  }, [registryPage, totalRegistryPages]);

  function toggleEntry(id: string) {
    setExpandedEntries((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <AppPageFrame
      icon={<Database className="h-5 w-5 text-orange-300" />}
      title="Cite Ledger"
      subtitle="Traceability view for ledger-backed audits: projection snapshots, integrity flags, and evidence references linked to real scan outputs."
    >
      {loading ? (
        <div className="flex items-center justify-center py-20 text-white/70">
          <Spinner className="h-5 w-5" />
        </div>
      ) : (
        <div
          className={`evidence-registry-page space-y-8 ${isLightTheme ? 'evidence-registry-page--light' : ''}`}
        >
          {/* ── SECTION 1: HERO ─────────────────────────────────────────── */}
          <section className="rounded-2xl border border-orange-500/20 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-8">
            <div className="mb-3 flex items-center gap-2">
              <span className="rounded border border-orange-500/30 bg-orange-500/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-orange-400">
                System of Record
              </span>
              <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                Hash-chained
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              CITE LEDGER: Proof, Not Opinions
            </h1>
            <p className="mt-3 max-w-2xl text-base text-slate-300">
              This registry displays the latest committed evidence projection for your audits,
              including strict-claim counts, aggregate score deltas, and citation references pulled
              from stored ledger data.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="/app/scan"
                className="inline-flex items-center gap-2 rounded-lg bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-400 transition-colors"
              >
                Run Audit
                <ArrowRight className="h-4 w-4" />
              </a>
              <button
                onClick={() => {
                  document.getElementById('live-ledger')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:border-slate-500 transition-colors"
              >
                See Latest Ledger
              </button>
            </div>
          </section>

          {/* ── SECTION 2: WHAT CITE LEDGER IS ──────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              System Definition
            </p>
            <h2 className="mb-2 text-xl font-bold text-white">What CITE LEDGER Actually Is</h2>
            <p className="mb-6 text-sm text-slate-400">
              Not a score. Not a checklist. A verification layer.
            </p>

            <div className="mb-6 grid gap-3 sm:grid-cols-2">
              {[
                { icon: <Database className="h-4 w-4" />, text: 'Extracts real page data' },
                {
                  icon: <ShieldCheck className="h-4 w-4" />,
                  text: 'Assigns evidence IDs to every finding',
                },
                { icon: <FileText className="h-4 w-4" />, text: 'Tracks changes over time' },
                { icon: <Lock className="h-4 w-4" />, text: 'Hash-chains entries so edits show' },
              ].map((item, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3"
                >
                  <span className="text-orange-400">{item.icon}</span>
                  <span className="text-sm text-slate-200">{item.text}</span>
                </div>
              ))}
            </div>

            {/* Pipeline visual */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-5 py-4">
              {['Signal', 'Evidence', 'Score', 'Traceable Fix'].map((step, i, arr) => (
                <React.Fragment key={step}>
                  <span className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 font-mono text-xs text-slate-200">
                    {step}
                  </span>
                  {i < arr.length - 1 && (
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </section>

          {/* ── SECTION 3: STATS + LIVE LEDGER ENTRIES ───────────────────── */}
          <section id="live-ledger" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Ledger Entries</p>
                <p className="mt-2 text-3xl font-semibold text-white">
                  {latestProjection ? latestProjection.totals.entryCount : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Strict claims in the latest stored projection
                </p>
              </div>
              <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Net Impact</p>
                <p
                  className={`mt-2 text-3xl font-semibold ${(latestProjection?.totals.netImpact ?? 0) >= 0 ? 'ui-accent-text' : 'text-rose-300'}`}
                >
                  {latestProjection
                    ? `${latestProjection.totals.netImpact > 0 ? '+' : ''}${latestProjection.totals.netImpact}`
                    : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Aggregate score delta from the latest ledger projection
                </p>
              </div>
              <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Evidence Count</p>
                <p className="mt-2 text-3xl font-semibold ui-accent-text">
                  {latestProjection ? latestProjection.totals.evidenceCount : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Underlying evidence refs in the latest projection
                </p>
              </div>
            </div>

            {latestProjection ? (
              <div className="rounded-2xl border border-slate-700 bg-slate-900 overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-700 px-5 py-3">
                  <div>
                    <p className="text-xs uppercase tracking-[0.14em] text-slate-500">
                      Live Audit Projection
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-slate-300 break-all">
                      {latestProjection.url}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[10px] text-slate-500">
                      {latestProjection.auditId}
                    </p>
                    <p className="font-mono text-[10px] text-slate-600">
                      {new Date(latestProjection.generatedAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-slate-800">
                  {latestProjection.entries.slice(0, 12).map((entry) => {
                    const id = entry.id;
                    const expanded = expandedEntries.has(id);
                    return (
                      <div key={id}>
                        <button
                          onClick={() => toggleEntry(id)}
                          className="flex w-full items-start gap-4 px-5 py-4 text-left hover:bg-slate-800/40 transition-colors"
                        >
                          <span
                            className="mt-0.5 max-w-[11rem] shrink-0 truncate font-mono text-[11px] text-orange-400/80"
                            title={entry.id}
                          >
                            {shortLedgerId(entry.id)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-300">
                                {entry.claimType}
                              </span>
                              <StatusBadge
                                status={entry.result.status as 'pass' | 'partial' | 'fail'}
                              />
                              <span className="ml-auto text-[11px] text-slate-500">
                                impact {entry.result.impactScore > 0 ? '+' : ''}
                                {entry.result.impactScore}
                              </span>
                            </div>
                            <p className="mt-1 text-sm text-white">{entry.claim}</p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {entry.entityName || 'audit-wide'}
                            </p>
                          </div>
                          {expanded ? (
                            <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-slate-500" />
                          ) : (
                            <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-500" />
                          )}
                        </button>

                        {expanded && (
                          <div className="border-t border-slate-800 bg-slate-950/60 px-5 py-4 space-y-3">
                            {/* Evidence refs */}
                            {entry.evidenceRefs.length > 0 && (
                              <div>
                                <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-slate-500">
                                  Evidence
                                </p>
                                <div className="space-y-2">
                                  {entry.evidenceRefs.map((ref, ri) => (
                                    <div
                                      key={ri}
                                      className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
                                    >
                                      <div className="mb-1 flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-slate-500">
                                        <span>{ref.type}</span>
                                        <span>·</span>
                                        <span>{ref.location}</span>
                                      </div>
                                      <p className="text-xs text-slate-300">{ref.excerpt}</p>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Recommendation */}
                            {entry.result.recommendation && (
                              <div className="rounded-lg border border-orange-500/20 bg-orange-500/5 px-3 py-2">
                                <p className="mb-1 font-mono text-[10px] uppercase tracking-widest text-orange-400/70">
                                  Fix
                                </p>
                                <p className="text-xs text-slate-200">
                                  {entry.result.recommendation}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {latestProjection.entries.length > 12 && (
                  <p className="border-t border-slate-800 px-5 py-3 text-xs text-slate-500">
                    Showing 12 of {latestProjection.entries.length} entries from this audit.
                  </p>
                )}
              </div>
            ) : projectionLocked ? (
              <div className="rounded-2xl border border-slate-700 bg-slate-900 px-6 py-12 text-center">
                <Lock className="mx-auto mb-3 h-8 w-8 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">
                  The ledger view is included from the Alignment plan
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Your audits are still recorded. Upgrade to see each ledger entry and its evidence.
                </p>
                <a
                  href="/pricing"
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-400 transition-colors"
                >
                  See plans
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-700 bg-slate-900 px-6 py-12 text-center">
                <Database className="mx-auto mb-3 h-8 w-8 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">No ledger entries yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  {ledgerAudits.length > 0
                    ? 'Your latest audit has no ledger entries stored. Run a new audit to record them.'
                    : 'Run your first audit to populate the cite ledger.'}
                </p>
                <a
                  href="/app/scan"
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-400 transition-colors"
                >
                  Run Audit
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            )}
          </section>

          {/* ── SECTION 4: WHY OTHER TOOLS FAIL ─────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Competitive Position
            </p>
            <h2 className="mb-6 text-xl font-bold text-white">Why Other Audits Fail</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-4">
                <p className="mb-3 font-mono text-xs font-semibold uppercase tracking-widest text-rose-400">
                  Most audits
                </p>
                <ul className="space-y-2 text-sm text-slate-300">
                  {[
                    'Generic checklists applied to every page',
                    'Assumptions based on page type',
                    'No proof layer, scores appear from nowhere',
                    "No traceability, you can't verify the logic",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-4">
                <p className="mb-3 font-mono text-xs font-semibold uppercase tracking-widest ui-accent-text-strong">
                  CITE LEDGER
                </p>
                <ul className="space-y-2 text-sm text-slate-300">
                  {[
                    'Evidence-based only, real page data',
                    'Page-specific analysis per URL',
                    'Every finding links to its ledger entry',
                    'No hidden logic, trace any finding',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 ui-accent-text-faint0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* ── SECTION 5: TEN WEIGHTED DIMENSIONS ──────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Scoring Model
            </p>
            <h2 className="mb-1 text-xl font-bold text-white">The Ten Scoring Families</h2>
            <p className="mb-6 text-sm text-slate-400">
              The same {SCORING_DIMENSIONS.length} weighted families the audit scorer uses. Weights
              total {DIMENSION_WEIGHT_TOTAL}%.
            </p>
            <div className="space-y-3">
              {SCORING_DIMENSIONS.map((dim) => (
                <div key={dim.key}>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className={`text-sm font-medium ${dim.color}`}>{dim.label}</span>
                    <span className="font-mono text-xs text-slate-400">{dim.weight}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${dim.bar}`}
                      style={{ width: `${dim.widthPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 flex items-start gap-2 rounded-lg border ui-accent-border-soft ui-accent-bg-subtle px-4 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 ui-accent-text-strong" />
              <p className="text-xs ui-accent-text-soft">
                Score caps apply when a hard-blocker check fails, such as missing JSON-LD or blocked
                AI crawlers. A strong content score cannot lift a page past that cap.
              </p>
            </div>
          </section>

          {/* ── SECTION 6: BRAG SYSTEM ───────────────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Audit ID System
            </p>
            <h2 className="mb-1 text-xl font-bold text-white">BRAG System</h2>
            <p className="mb-1 text-sm text-slate-400">
              <span className="font-semibold text-slate-200">B</span>ased{' '}
              <span className="font-semibold text-slate-200">R</span>etrieval{' '}
              <span className="font-semibold text-slate-200">A</span>uditable{' '}
              <span className="font-semibold text-slate-200">G</span>rading
            </p>
            <p className="mb-6 text-sm text-slate-400">
              Every ledger entry has an ID and points to the evidence it was built from. When you
              fix an issue and audit again, the new run records the result next to the old one.
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4">
                <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-rose-400">
                  Example: before fix
                </p>
                <div className="flex items-center gap-3">
                  <span className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 font-mono text-sm text-orange-300">
                    author-schema
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-600" />
                  <span className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-widest text-rose-300">
                    FAIL
                  </span>
                </div>
                <p className="mt-3 text-xs text-slate-400">
                  No author found in the page's JSON-LD.
                </p>
              </div>
              <div className="rounded-xl border ui-accent-border-strong ui-accent-bg-subtle p-4">
                <p className="mb-2 font-mono text-[10px] uppercase tracking-widest ui-accent-text-strong">
                  Example: after re-audit
                </p>
                <div className="flex items-center gap-3">
                  <span className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 font-mono text-sm text-orange-300">
                    author-schema
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-600" />
                  <span className="rounded border ui-accent-border-strong ui-accent-bg-soft px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-widest ui-accent-text">
                    PASS
                  </span>
                </div>
                <p className="mt-3 text-xs text-slate-400">
                  Author added to JSON-LD. The next audit records the pass.
                </p>
              </div>
            </div>
            <p className="mt-4 text-center text-xs text-slate-500">
              Illustrative example. Your own entries appear in the ledger above.
            </p>
          </section>

          {/* ── SECTION 7: PATTERN REGISTRY + LIVE TRACEABILITY ─────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-700 px-5 py-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                    {effectiveScope === 'site' && activeSite
                      ? `This site · ${activeSite.domain}`
                      : 'Cross-site · Aggregated'}
                  </p>
                  <h2 className="mt-0.5 text-base font-bold text-white">
                    {effectiveScope === 'site' && activeSite
                      ? 'Site Pattern Registry'
                      : 'Cross-site Pattern Registry'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {effectiveScope === 'site' && activeSite ? (
                      <>
                        Recommendations and failed SEO checks from your last{' '}
                        {registryAudits.length} audits of {activeSite.domain} only, grouped by
                        title. Recurring means seen in 3 or more audits.
                      </>
                    ) : (
                      <>
                        Recommendations and failed SEO checks from your last{' '}
                        {registryAudits.length} audits across {registrySiteCount}{' '}
                        {registrySiteCount === 1 ? 'site' : 'sites'}, grouped by title. Recurring
                        means seen in 3 or more audits.
                      </>
                    )}
                  </p>
                  {effectiveScope === 'global' && (
                    <p className="mt-1 text-xs text-slate-500">
                      These are patterns across all the sites you audited, not verified findings
                      for any one site. Each row lists the sites it came from. Open a site's audit
                      report for its own findings.
                    </p>
                  )}
                  {activeSite && (
                    <div
                      role="group"
                      aria-label="Pattern Registry scope"
                      className="mt-3 inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs"
                    >
                      {(
                        [
                          ['site', activeSite.domain],
                          ['global', 'All my sites (global)'],
                        ] as const
                      ).map(([scope, text]) => (
                        <button
                          key={scope}
                          type="button"
                          aria-pressed={effectiveScope === scope}
                          onClick={() => setRegistryScope(scope)}
                          className={`rounded-md px-3 py-1.5 font-medium transition-colors ${effectiveScope === scope ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search patterns or sites"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-orange-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Filter className="h-4 w-4 shrink-0 text-slate-500" />
                    <select
                      aria-label="Filter evidence registry by category"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value as any)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200"
                    >
                      <option value="all">All categories</option>
                      <option value="schema">Schema</option>
                      <option value="content">Content</option>
                      <option value="entity">Entity</option>
                      <option value="mandatory_seo">Mandatory SEO</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-[minmax(0,1.2fr)_140px_100px_80px_170px] gap-4 border-b border-slate-700/60 px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              <span>Pattern</span>
              <span>Category</span>
              <span title="Sum over audits of (100 − score) ÷ 10, so issues on lower-scoring audits rank higher. Failed SEO checks add 2 each.">
                Priority
              </span>
              <span>Observed</span>
              <span>Status</span>
            </div>

            {filteredRegistry.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                {registryAudits.length === 0
                  ? effectiveScope === 'site' && activeSite
                    ? `No audits of ${activeSite.domain} yet. Run an audit of it to build its registry.`
                    : 'No audits yet. Run an audit to build the registry.'
                  : 'No registry patterns match your filter.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-800">
                {pagedRegistry.map((item) => (
                  <div
                    key={item.id}
                    className="grid grid-cols-[minmax(0,1.2fr)_140px_100px_80px_170px] gap-4 px-5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{item.label}</p>
                      <p
                        className="truncate text-[11px] text-slate-500"
                        title={`Source sites: ${item.sourceSites.join(', ')}`}
                      >
                        Seen on {item.sourceSites.slice(0, 2).join(', ')}
                        {item.sourceSites.length > 2 ? ` +${item.sourceSites.length - 2} more` : ''}
                      </p>
                    </div>
                    <span className="text-xs capitalize text-slate-400">
                      {item.category.replace('_', ' ')}
                    </span>
                    <span className="font-mono text-xs text-slate-400">{item.impactScore}</span>
                    <span className="font-mono text-xs text-slate-400">{item.observedCount}×</span>
                    <span
                      className={`inline-flex w-max items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${item.status === 'recurring' ? 'ui-accent-border-strong ui-accent-bg-soft ui-accent-text-soft' : 'border-slate-600 bg-slate-800 text-slate-300'}`}
                    >
                      {item.status === 'recurring' ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {filteredRegistry.length > 0 && (
              <div className="flex flex-col gap-3 border-t border-slate-700 px-5 py-4 text-xs sm:flex-row sm:items-center sm:justify-between">
                <p className="text-slate-400">
                  Showing {(registryPage - 1) * registryPageSize + 1}-
                  {Math.min(registryPage * registryPageSize, filteredRegistry.length)} of{' '}
                  {filteredRegistry.length} patterns
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRegistryPage((p) => Math.max(1, p - 1))}
                    disabled={registryPage === 1}
                    className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200 transition-colors enabled:hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="font-mono text-slate-400">
                    {registryPage}/{totalRegistryPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRegistryPage((p) => Math.min(totalRegistryPages, p + 1))}
                    disabled={registryPage === totalRegistryPages}
                    className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200 transition-colors enabled:hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ── SECTION 8: WHY THIS MATTERS ──────────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              The Real Problem
            </p>
            <h2 className="mb-6 text-xl font-bold text-white">Why This Matters</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  icon: <Zap className="h-5 w-5 text-rose-400" />,
                  heading: 'Ranking is not enough',
                  body: 'Answer engines pick sources they can read, extract and trust. A page can rank and still be left out of the answer when those signals are missing.',
                },
                {
                  icon: <AlertTriangle className="h-5 w-5 ui-accent-text-strong" />,
                  heading: 'Weak evidence = displacement',
                  body: "If your evidence signals are weaker than a competitor's, answer engines are more likely to cite them instead.",
                },
                {
                  icon: <ShieldCheck className="h-5 w-5 ui-accent-text-strong" />,
                  heading: 'CITE LEDGER = trust layer',
                  body: 'Every finding in your ledger maps to a signal the audit checks. Fix the evidence, then audit again to confirm the change.',
                },
              ].map((card) => (
                <div
                  key={card.heading}
                  className="rounded-xl border border-slate-700 bg-slate-950 p-4"
                >
                  <div className="mb-3">{card.icon}</div>
                  <p className="mb-1.5 text-sm font-semibold text-white">{card.heading}</p>
                  <p className="text-xs leading-relaxed text-slate-400">{card.body}</p>
                </div>
              ))}
            </div>
            <div className="mt-5 flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 px-5 py-4">
              <Target className="h-5 w-5 shrink-0 text-orange-400" />
              <p className="text-sm text-slate-300">
                Mandatory SEO acts as a floor for visibility. Missing structural factors reduce
                reachable citation ceiling, even if content quality is strong.
              </p>
            </div>
          </section>

          {/* ── SECTION 9: COMPARISON TABLE ──────────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-700 px-5 py-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Side by Side
              </p>
              <h2 className="mt-0.5 text-base font-bold text-white">
                SEO Tools vs AiVIS Cite Ledger
              </h2>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700 text-[11px] uppercase tracking-[0.1em] text-slate-500">
                  <th className="px-5 py-3 text-left font-semibold">Feature</th>
                  <th className="px-5 py-3 text-center font-semibold">SEO Tools</th>
                  <th className="px-5 py-3 text-center font-semibold text-orange-400">
                    AiVIS Cite Ledger
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-5 py-3 text-slate-200">{row}</td>
                    <td className="px-5 py-3 text-center">
                      <XCircle className="mx-auto h-4 w-4 text-rose-500" />
                    </td>
                    <td className="px-5 py-3 text-center">
                      <CheckCircle2 className="mx-auto h-4 w-4 ui-accent-text-strong" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* ── SECTION 10: FINAL CTA ─────────────────────────────────────── */}
          <section className="rounded-2xl border border-orange-500/20 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-8 text-center">
            <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-orange-400/70">
              Final Judgment
            </p>
            <h2 className="mx-auto mb-4 max-w-xl text-2xl font-bold leading-snug text-white sm:text-3xl">
              You don't need another audit.
              <br />
              <span className="text-orange-300">
                You need proof that AI will trust your content.
              </span>
            </h2>
            <p className="mx-auto mb-6 max-w-md text-sm text-slate-400">
              CITE LEDGER is a system of record for your audits: what was checked, what evidence was
              found, and what changed between runs.
            </p>
            <a
              href="/app/scan"
              className="inline-flex items-center gap-2 rounded-lg bg-orange-500 px-6 py-3 text-sm font-semibold text-white hover:bg-orange-400 transition-colors"
            >
              Run Your CITE LEDGER Audit
              <ArrowRight className="h-4 w-4" />
            </a>
          </section>
        </div>
      )}
    </AppPageFrame>
  );
}
