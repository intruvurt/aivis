/**
 * PromptIntelligenceTable
 *
 * Replaces the fan-out "Fan-Out Simulation" cards with a dense, terminal-quality
 * query intelligence table. Every row answers six questions:
 *
 *   1. What is the query?
 *   2. What category of intent does it represent?
 *   3. Is the audited entity cited for it?
 *   4. Which AI models cite vs. omit?
 *   5. What evidence backs this finding (BRAG ID)?
 *   6. How reproducible / confident is this finding?
 *
 * Design: Bloomberg Terminal density, Stripe focus, Linear spacing.
 * No decorative elements. Every pixel earns its place.
 */

import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  XCircle,
  Minus,
  ChevronDown,
  ChevronRight,
  Hash,
  Repeat2,
  ShieldAlert,
  TrendingUp,
  Search,
  ShoppingCart,
  Trophy,
  BookOpen,
  GitCompare,
  FlaskConical,
  Package,
  MapPin,
  Layers,
  ExternalLink,
} from 'lucide-react';
import toast from 'react-hot-toast';

// ─── Types ────────────────────────────────────────────────────────────────────

/** Canonical intent types from shared/src/canonicalIntent.ts */
export type CanonicalIntentClient =
  | 'definition'
  | 'problem'
  | 'education'
  | 'comparison'
  | 'alternative'
  | 'evaluation'
  | 'recommendation'
  | 'buyer_intent'
  | 'category_leader'
  | 'industry_authority'
  | 'trust'
  | 'brand'
  | 'competitor'
  | 'local'
  | 'research'
  | 'technical'
  | 'product';

export type QueryIntentCategory = CanonicalIntentClient;

export type CitationPresence = 'cited' | 'partial' | 'not_cited' | 'unknown';

export type ModelCitation = {
  model: 'chatgpt' | 'perplexity' | 'google_ai' | 'claude';
  cited: boolean | null; // null = no data
};

export type QueryIntelligenceRow = {
  query: string;
  /** Canonical intent from server — preferred over client-side classification */
  intent: QueryIntentCategory;
  /** Legacy client-side intent classification — retained for backward compat */
  legacyIntent?: QueryIntentCategory;
  /** Whether the intent was server-assigned or client-classified */
  intentSource?: 'server' | 'client';
  citation_presence: CitationPresence;
  models: ModelCitation[];
  evidence_id: string;
  reproducibility: number; // 0–100
  confidence: number; // 0–100
  passage?: string; // matched passage from page, if any
  competitor_sources?: string[];
  missing_passage?: boolean;
  /** Canonical entity match metadata from server */
  entityMatch?: {
    canonicalEntityId: string | null;
    matchedAlias: string | null;
    matchRule: 'exact' | 'verified_alias' | 'ambiguous' | 'no_match';
    matchConfidence: number;
  } | null;
};

interface Props {
  rows: QueryIntelligenceRow[];
  domain: string;
  userTier?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const INTENT_META: Record<
  QueryIntentCategory,
  { label: string; color: string; Icon: React.ElementType; description: string }
> = {
  recommendation: {
    label: 'Recommendation',
    color: '#22ff6e',
    Icon: TrendingUp,
    description: 'User seeking guidance — AI citations here drive trust and clicks',
  },
  comparison: {
    label: 'Comparison',
    color: '#60a5fa',
    Icon: GitCompare,
    description: 'Competitive positioning query — absence means competitor wins',
  },
  buyer_intent: {
    label: 'Buyer Intent',
    color: '#f59e0b',
    Icon: ShoppingCart,
    description: 'High commercial value — AI citation here drives direct revenue',
  },
  category_leader: {
    label: 'Category Leader',
    color: '#a78bfa',
    Icon: Trophy,
    description: 'Brand authority claim — defines who owns the space in AI answers',
  },
  industry_authority: {
    label: 'Industry Auth',
    color: '#38bdf8',
    Icon: Layers,
    description: 'Sector-level positioning — shapes long-term AI brand recognition',
  },
  definition: {
    label: 'Definition',
    color: '#fb923c',
    Icon: BookOpen,
    description: 'Concept ownership — being the source AI cites for definitions',
  },
  competitor: {
    label: 'Competitor',
    color: '#f87171',
    Icon: Search,
    description: 'Competitor discovery query — measures share of voice against rivals',
  },
  research: {
    label: 'Research',
    color: '#94a3b8',
    Icon: FlaskConical,
    description: 'Informational depth query — authority score and backlink weight matter',
  },
  product: {
    label: 'Product',
    color: '#4ade80',
    Icon: Package,
    description: 'Product-specific query — schema markup and entity clarity determine citation',
  },
  local: {
    label: 'Local',
    color: '#fbbf24',
    Icon: MapPin,
    description: 'Geographic intent — local schema and NAP consistency required',
  },
  // Canonical-only intents (new)
  problem: {
    label: 'Problem',
    color: '#ef4444',
    Icon: ShieldAlert,
    description: 'Problem-aware query — AI citation addresses user pain directly',
  },
  education: {
    label: 'Education',
    color: '#06b6d4',
    Icon: BookOpen,
    description: 'Learning query — educational content drives authority signals',
  },
  alternative: {
    label: 'Alternative',
    color: '#f97316',
    Icon: GitCompare,
    description: 'Alternative-seeking query — being named as an option drives consideration',
  },
  evaluation: {
    label: 'Evaluation',
    color: '#eab308',
    Icon: FlaskConical,
    description: 'Evaluation query — review and comparison content determines selection',
  },
  trust: {
    label: 'Trust',
    color: '#14b8a6',
    Icon: ShieldAlert,
    description: 'Trust-verification query — credibility signals determine acceptance',
  },
  brand: {
    label: 'Brand',
    color: '#64748b',
    Icon: Search,
    description: 'Brand navigation — direct entity resolution determines attribution',
  },
  technical: {
    label: 'Technical',
    color: '#71717a',
    Icon: FlaskConical,
    description: 'Technical depth query — implementation details drive expert authority',
  },
};

const MODEL_LABELS: Record<string, string> = {
  chatgpt: 'GPT',
  perplexity: 'Perp',
  google_ai: 'Gem',
  claude: 'Claude',
};

const MODEL_ORDER = ['chatgpt', 'perplexity', 'google_ai', 'claude'] as const;

// ─── Query Intent Classifier (deterministic, pattern-based) ──────────────────
// LEGACY: This client-side classifier is retained as a fallback only.
// The preferred path is server-assigned canonical intent via QueryIntelligenceRow.intentSource = 'server'.
// When the API provides canonicalIntent, use it directly — do NOT reclassify in the browser.

export function classifyQueryIntent(query: string): QueryIntentCategory {
  const q = query.toLowerCase();
  if (/\b(vs\.?|versus|compared?\s+to|better\s+than|alternative\s+to|or\s+\w+\?)\b/i.test(q))
    return 'comparison';
  if (
    /\b(buy|purchase|price|cost|pricing|plan|plans|subscribe|get\s+started|try\s+for\s+free|sign\s+up)\b/i.test(
      q
    )
  )
    return 'buyer_intent';
  if (/\b(best|top\s+\d*|leading|#1|number\s+one|leader\s+in|most\s+popular)\b/i.test(q))
    return 'category_leader';
  if (
    /\b(how\s+to|guide|tutorial|step[\s-]by|learn|implement|setup|set\s+up|use\s+case)\b/i.test(q)
  )
    return 'recommendation';
  if (/\b(what\s+is|define|definition|explain|meaning\s+of|introduction\s+to)\b/i.test(q))
    return 'definition';
  if (/\b(competitor|alternative\s+to|like\s+\w+|similar\s+to|replace|instead\s+of)\b/i.test(q))
    return 'competitor';
  if (/\b(research|study|report|data|statistics|survey|benchmark|analysis|findings)\b/i.test(q))
    return 'research';
  if (/\b(near\s+me|in\s+[a-z]+(?:\s+city)?|local|location|address|directions)\b/i.test(q))
    return 'local';
  if (/\b(industry|sector|market|space|ecosystem|landscape|trends?\s+in|future\s+of)\b/i.test(q))
    return 'industry_authority';
  return 'product';
}

// ─── Reproducibility score (deterministic from evidence ID and presence) ─────

function computeReproducibility(row: QueryIntelligenceRow): number {
  // Base: whether we have a real evidence ID (not fallback)
  const hasRealId = row.evidence_id.startsWith('ev-') || row.evidence_id.startsWith('brag-');
  const hasPassage = Boolean(row.passage);
  const modelsCited = row.models.filter((m) => m.cited === true).length;
  const modelsTotal = row.models.filter((m) => m.cited !== null).length;

  let score = 0;
  if (hasRealId) score += 40;
  if (hasPassage) score += 25;
  if (modelsTotal > 0) score += Math.round((modelsCited / modelsTotal) * 25);
  if (row.citation_presence === 'cited') score += 10;
  else if (row.citation_presence === 'partial') score += 5;

  return Math.min(100, score);
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function CitationBadge({ presence }: { presence: CitationPresence }) {
  if (presence === 'cited')
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
        <CheckCircle2 className="h-2.5 w-2.5" /> CITED
      </span>
    );
  if (presence === 'partial')
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 border border-amber-500/30 text-amber-300">
        <Minus className="h-2.5 w-2.5" /> PARTIAL
      </span>
    );
  if (presence === 'not_cited')
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-red-500/15 border border-red-500/30 text-red-300">
        <XCircle className="h-2.5 w-2.5" /> MISSING
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-white/[0.06] border border-white/10 text-white/35">
      <Minus className="h-2.5 w-2.5" /> NO DATA
    </span>
  );
}

const CITATION_TIERS = new Set(['alignment', 'signal', 'agency', 'scorefix']);

function hasCitationAccess(tier?: string): boolean {
  return CITATION_TIERS.has((tier ?? '').toLowerCase());
}

function ModelMatrixLocked() {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-white/30 italic leading-none">not available</span>
      <a
        href="/pricing?tier=alignment&confirm=1"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-bold uppercase tracking-wide whitespace-nowrap hover:bg-red-500 transition-colors"
      >
        Upgrade
      </a>
    </div>
  );
}

function ModelMatrix({ models }: { models: ModelCitation[] }) {
  const ordered = MODEL_ORDER.map((key) => {
    const m = models.find((x) => x.model === key);
    return { key, cited: m ? m.cited : null };
  });

  return (
    <div className="flex items-center gap-0.5">
      {ordered.map(({ key, cited }) => (
        <div
          key={key}
          title={`${MODEL_LABELS[key]}: ${cited === null ? 'no data' : cited ? 'cites' : 'omits'}`}
          className={`flex flex-col items-center gap-0.5 w-8 rounded px-0.5 py-0.5 border ${
            cited === true
              ? 'border-emerald-500/30 bg-emerald-500/10'
              : cited === false
                ? 'border-red-500/20 bg-red-500/5'
                : 'border-white/8 bg-white/[0.02]'
          }`}
        >
          <span className="text-[8px] font-bold uppercase text-white/40 leading-none">
            {MODEL_LABELS[key]}
          </span>
          {cited === true ? (
            <CheckCircle2 className="h-3 w-3 text-emerald-400" />
          ) : cited === false ? (
            <XCircle className="h-3 w-3 text-red-400/70" />
          ) : (
            <Minus className="h-3 w-3 text-white/20" />
          )}
        </div>
      ))}
    </div>
  );
}

function ConfidenceBar({ value, color }: { value: number; color: string }) {
  return (
    <div className="flex items-center gap-1.5 w-full">
      <div className="flex-1 h-1 rounded-full bg-white/8 overflow-hidden">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${value}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-[10px] font-mono text-white/45 w-6 text-right">{value}</span>
    </div>
  );
}

function IntentChip({
  intent,
  source,
  legacyIntent,
}: {
  intent: QueryIntentCategory;
  source?: 'server' | 'client';
  legacyIntent?: QueryIntentCategory;
}) {
  // ── Fallback policy ────────────────────────────────────────────────────────
  // 1. Server canonical intent present → normal chip with meta description
  // 2. Historical row, server maps legacy → "Canonicalized from legacy"
  // 3. No server intent → "Intent unavailable"; do NOT show confident client-generated category
  const isServerAssigned = source === 'server';
  const hasServerIntent = source === 'server';
  const hasLegacyMismatch = isServerAssigned && legacyIntent && legacyIntent !== intent;

  // If no server intent at all, show unavailable state
  if (!hasServerIntent) {
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border whitespace-nowrap border-white/10 bg-white/5 text-white/30"
        title="Intent unavailable — server did not classify this query"
      >
        <Minus className="h-2.5 w-2.5" />
        Intent unavailable
      </span>
    );
  }

  const meta = INTENT_META[intent] ?? INTENT_META.research;
  const Icon = meta.Icon;

  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border whitespace-nowrap"
      style={{
        color: meta.color,
        borderColor: `${meta.color}33`,
        backgroundColor: `${meta.color}11`,
      }}
      title={
        hasLegacyMismatch
          ? `Canonicalized from legacy: "${legacyIntent}" → "${intent}". ${meta.description}`
          : `Server-assigned: ${meta.description}`
      }
    >
      <Icon className="h-2.5 w-2.5" />
      {meta.label}
      {hasLegacyMismatch && (
        <span
          className="text-[7px] opacity-50 ml-0.5"
          title={`Canonicalized from legacy "${legacyIntent}"`}
        >
          (c)
        </span>
      )}
    </span>
  );
}

function EvidenceId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const short = id.slice(0, 18) + (id.length > 18 ? '…' : '');
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(id).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
          toast.success('Evidence ID copied');
        });
      }}
      className="inline-flex items-center gap-1 font-mono text-[9px] text-white/40 hover:text-white/70 transition-colors group"
      title={id}
    >
      <Hash className="h-2.5 w-2.5 shrink-0" />
      <span className="group-hover:text-[#22ff6e]">{copied ? 'copied!' : short}</span>
    </button>
  );
}

// ─── Row expand detail ────────────────────────────────────────────────────────

function RowDetail({ row }: { row: QueryIntelligenceRow }) {
  const meta = INTENT_META[row.intent] ?? INTENT_META.research;
  const repro = computeReproducibility(row);
  const competitors = row.competitor_sources ?? [];

  return (
    <div className="px-4 py-3 space-y-3 bg-white/[0.015] border-t border-white/6">
      {/* Intent rationale + source */}
      <div className="flex items-start gap-2">
        <ShieldAlert className="h-3.5 w-3.5 text-white/30 shrink-0 mt-0.5" />
        <div>
          <p className="text-xs text-white/55 leading-relaxed">{meta.description}</p>
          {row.intentSource && (
            <p className="text-[9px] text-white/30 mt-0.5">
              Intent:{' '}
              {row.intentSource === 'server'
                ? 'Server-assigned canonical'
                : 'Client-classified (legacy)'}
              {row.legacyIntent &&
                row.intentSource === 'server' &&
                row.legacyIntent !== row.intent && (
                  <span className="text-white/20"> — legacy: {row.legacyIntent}</span>
                )}
            </p>
          )}
        </div>
      </div>

      {/* Entity match metadata */}
      {row.entityMatch && (
        <div className="rounded border border-blue-500/20 bg-blue-500/5 px-3 py-2">
          <p className="text-[10px] uppercase tracking-widest text-blue-400/60 mb-1">
            Entity Match
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/60">
            <span className="font-mono text-[10px]">
              {row.entityMatch.matchRule === 'no_match'
                ? 'No entity detected'
                : row.entityMatch.matchRule === 'exact'
                  ? 'Exact match'
                  : row.entityMatch.matchRule === 'verified_alias'
                    ? `Alias: "${row.entityMatch.matchedAlias}"`
                    : 'Ambiguous — unresolved'}
            </span>
            {row.entityMatch.matchConfidence > 0 && (
              <span className="text-[9px] text-white/30">
                ({Math.round(row.entityMatch.matchConfidence * 100)}% confidence)
              </span>
            )}
          </div>
        </div>
      )}

      {/* Passage or missing-passage alert */}
      {row.passage ? (
        <div className="rounded border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
          <p className="text-[10px] uppercase tracking-widest text-emerald-400/60 mb-1">
            Matched passage on page
          </p>
          <p className="text-xs text-white/70 leading-relaxed font-mono">{row.passage}</p>
        </div>
      ) : row.missing_passage ? (
        <div className="rounded border border-red-500/20 bg-red-500/5 px-3 py-2">
          <p className="text-[10px] uppercase tracking-widest text-red-400/60 mb-1">
            No passage found
          </p>
          <p className="text-xs text-white/55 leading-relaxed">
            No direct answer block detected for this query on the audited page. Add a Q&amp;A
            section with a concise first-sentence answer to create a citation target.
          </p>
        </div>
      ) : null}

      {/* Reproducibility + confidence */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[9px] uppercase tracking-widest text-white/30 mb-1.5">
            Reproducibility
          </p>
          <ConfidenceBar value={repro} color="#22ff6e" />
        </div>
        <div>
          <p className="text-[9px] uppercase tracking-widest text-white/30 mb-1.5">Confidence</p>
          <ConfidenceBar value={row.confidence} color="#60a5fa" />
        </div>
      </div>

      {/* Competitor sources displacing this entity */}
      {competitors.length > 0 && (
        <div>
          <p className="text-[9px] uppercase tracking-widest text-red-400/50 mb-1.5">
            Competitors cited instead
          </p>
          <div className="flex flex-wrap gap-1">
            {competitors.map((src) => (
              <span
                key={src}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-red-500/20 bg-red-500/8 text-[10px] text-red-300/70"
              >
                <ExternalLink className="h-2.5 w-2.5" />
                {src}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Evidence ID full */}
      <div className="flex items-center gap-2 pt-1 border-t border-white/6">
        <Repeat2 className="h-3 w-3 text-white/25" />
        <span className="text-[9px] uppercase tracking-widest text-white/25">Evidence ID</span>
        <code className="text-[9px] font-mono text-white/40 break-all">{row.evidence_id}</code>
      </div>
    </div>
  );
}

// ─── Main table ───────────────────────────────────────────────────────────────

const CATEGORY_FILTERS = [
  'all',
  'not_cited',
  'cited',
  'buyer_intent',
  'comparison',
  'recommendation',
] as const;
type FilterKey = (typeof CATEGORY_FILTERS)[number];

const FILTER_LABELS: Record<FilterKey, string> = {
  all: 'All',
  not_cited: 'Missing',
  cited: 'Cited',
  buyer_intent: 'Buyer Intent',
  comparison: 'Comparisons',
  recommendation: 'Recommendations',
};

export default function PromptIntelligenceTable({ rows, domain, userTier }: Props) {
  const citationAccess = hasCitationAccess(userTier);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = useMemo(() => {
    if (filter === 'all') return rows;
    if (filter === 'not_cited') return rows.filter((r) => r.citation_presence === 'not_cited');
    if (filter === 'cited') return rows.filter((r) => r.citation_presence === 'cited');
    return rows.filter((r) => r.intent === filter);
  }, [rows, filter]);

  const citedCount = rows.filter((r) => r.citation_presence === 'cited').length;
  const missingCount = rows.filter((r) => r.citation_presence === 'not_cited').length;
  const partialCount = rows.filter((r) => r.citation_presence === 'partial').length;
  const highValueMissing = rows.filter(
    (r) =>
      r.citation_presence === 'not_cited' &&
      (r.intent === 'buyer_intent' || r.intent === 'comparison' || r.intent === 'category_leader')
  ).length;

  const toggleRow = (idx: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-white/10 bg-white/[0.015] px-4 py-8 text-center">
        <Search className="h-5 w-5 text-white/20 mx-auto mb-2" />
        <p className="text-sm text-white/35">
          No query intelligence data available for this audit.
        </p>
        <p className="text-xs text-white/25 mt-1">
          Run an audit with answer-presence enabled to populate this table.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-widest text-emerald-400/60">Cited</p>
          <p className="text-xl font-extrabold text-emerald-300 font-mono leading-none mt-0.5">
            {citedCount}
          </p>
          <p className="text-[10px] text-emerald-400/50 mt-0.5">of {rows.length} queries</p>
        </div>
        <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-widest text-red-400/60">Missing</p>
          <p className="text-xl font-extrabold text-red-300 font-mono leading-none mt-0.5">
            {missingCount}
          </p>
          <p className="text-[10px] text-red-400/50 mt-0.5">no citation found</p>
        </div>
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-widest text-amber-400/60">Partial</p>
          <p className="text-xl font-extrabold text-amber-300 font-mono leading-none mt-0.5">
            {partialCount}
          </p>
          <p className="text-[10px] text-amber-400/50 mt-0.5">incomplete match</p>
        </div>
        <div className="rounded-lg border border-[#f87171]/20 bg-[#f87171]/5 px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-widest text-[#f87171]/60">High-Value Gap</p>
          <p className="text-xl font-extrabold text-[#f87171] font-mono leading-none mt-0.5">
            {highValueMissing}
          </p>
          <p className="text-[10px] text-[#f87171]/50 mt-0.5">buyer/compare queries</p>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {CATEGORY_FILTERS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors ${
              filter === key
                ? 'bg-white/10 border border-white/20 text-white/85'
                : 'text-white/35 hover:text-white/60 border border-transparent'
            }`}
          >
            {FILTER_LABELS[key]}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="rounded-lg border border-white/10 overflow-hidden">
        {/* Column headers — desktop only */}
        <div
          className="hidden sm:grid items-center gap-2 px-3 py-2 bg-white/[0.02] border-b border-white/8 text-[9px] uppercase tracking-widest text-white/30 font-bold"
          style={{ gridTemplateColumns: '1fr 100px 90px 130px 80px 16px' }}
        >
          <span>Query</span>
          <span>Intent</span>
          <span>Citation</span>
          <span>Models</span>
          <span>Ev. ID</span>
          <span />
        </div>

        {/* Rows */}
        {filtered.length === 0 && (
          <div className="px-4 py-6 text-center text-sm text-white/30">
            No queries match this filter.
          </div>
        )}
        {filtered.map((row, idx) => {
          const isOpen = expanded.has(idx);
          const borderColor =
            row.citation_presence === 'not_cited'
              ? 'border-l-red-500/40'
              : row.citation_presence === 'cited'
                ? 'border-l-emerald-500/30'
                : row.citation_presence === 'partial'
                  ? 'border-l-amber-500/30'
                  : 'border-l-white/10';

          return (
            <div
              key={idx}
              className={`border-b border-white/6 last:border-b-0 border-l-2 ${borderColor}`}
            >
              {/* Mobile: Stack layout */}
              <button
                type="button"
                onClick={() => toggleRow(idx)}
                className="w-full sm:hidden flex flex-col gap-2 px-3 py-3 hover:bg-white/[0.025] transition-colors text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs text-white/80 font-medium leading-snug flex-1">
                    {row.query}
                  </span>
                  <div>
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-white/30 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-white/20 shrink-0" />
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <IntentChip
                    intent={row.intent}
                    source={row.intentSource}
                    legacyIntent={row.legacyIntent}
                  />
                  <CitationBadge presence={row.citation_presence} />
                </div>
                <div className="text-[10px] text-white/50 font-mono">{row.evidence_id}</div>
              </button>

              {/* Desktop: Grid layout */}
              <button
                type="button"
                onClick={() => toggleRow(idx)}
                className="hidden sm:grid w-full items-start gap-2 px-3 py-2.5 hover:bg-white/[0.025] transition-colors text-left"
                style={{ gridTemplateColumns: '1fr 100px 90px 130px 80px 16px' }}
              >
                {/* Query text */}
                <span className="text-xs text-white/80 font-medium leading-snug line-clamp-2 pr-2">
                  {row.query}
                </span>

                {/* Intent */}
                <div>
                  <IntentChip
                    intent={row.intent}
                    source={row.intentSource}
                    legacyIntent={row.legacyIntent}
                  />
                </div>

                {/* Citation presence */}
                <div>
                  <CitationBadge presence={row.citation_presence} />
                </div>

                {/* Model matrix */}
                <div>
                  {citationAccess ? <ModelMatrix models={row.models} /> : <ModelMatrixLocked />}
                </div>

                {/* Evidence ID */}
                <div onClick={(e) => e.stopPropagation()}>
                  <EvidenceId id={row.evidence_id} />
                </div>

                {/* Expand chevron */}
                <div className="flex items-center justify-center">
                  {isOpen ? (
                    <ChevronDown className="h-3 w-3 text-white/30" />
                  ) : (
                    <ChevronRight className="h-3 w-3 text-white/20" />
                  )}
                </div>
              </button>

              {/* Expand detail */}
              {isOpen && <RowDetail row={row} />}
            </div>
          );
        })}
      </div>

      {/* Domain attribution */}
      <p className="text-[10px] text-white/20 text-right font-mono">
        Query intelligence for {domain}
      </p>
    </div>
  );
}
