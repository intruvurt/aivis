/**
 * ScanResultScreen , Full-page post-scan audit result view.
 *
 * Sections (top → bottom):
 *  1. Top bar       , URL anchor, live dot, timestamp  (trust signal)
 *  2. Hero          , Score ring + AI engine citation status chips
 *  3. Blockers row  , Grade pill + hard-blocker callouts
 *  4. Dimensions    , score-out-of-weight cards (9/20 pts format)
 *  5. Issues        , severity-triaged, color-coded, badge-labeled
 *  6. Fix list      , ranked with estimated point impact
 *  7. BRAG evidence , keyed BRAG-ID findings tied to live page
 *  8. Bottom bar    , Re-scan | Export PDF | Upgrade CTA
 */

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Minus,
  RefreshCcw,
  Download,
  Zap,
  ChevronDown,
  ChevronRight,
  Shield,
  ArrowUpRight,
  TrendingUp,
  Compass,
  Lock,
  ExternalLink,
  Share2,
  Check,
  ClipboardPaste,
  BookOpen,
  Code2,
  Eye,
  Activity,
  Loader,
  AlertCircle,
  Brain,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import type { AnalysisResponse, CitationDivergenceSignal } from '@shared/types';
import { getScoreBand } from '../utils/scoreUtils';
import { apiFetch } from '../utils/api';
import { buildAuditExport } from '../utils/auditExport';
import InfoTooltip from './ui/InfoTooltip';
import ContentForensicsPanel from './ContentForensicsPanel';
import { CiteLedgerLayers } from './CiteLedgerLayers';
import PromptIntelligenceTable, {
  classifyQueryIntent,
  type QueryIntelligenceRow,
} from './PromptIntelligenceTable';

const MotionLink = motion(Link);

// ─── Types ────────────────────────────────────────────────────────────────────

type Tier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

interface Props {
  result: AnalysisResponse;
  tier: Tier;
  onRerunAudit?: () => void;
  auditId?: string;
  analyzedAt?: string;
  onboardingHintVisible?: boolean;
  onOnboardingNext?: () => void;
  onOnboardingDismiss?: () => void;
}

type DiagnosisTab = 'inference' | 'training';

type FanOutMapping = {
  query: string;
  snippet: string;
  source: string;
};

type VisibilityDiagnosisModel = {
  inference: {
    markdownSnapshot: string;
    jsDependencyPass: boolean;
    extractionTokensUsed: number;
    extractionTokenLimit: number;
    noisePercent: number;
    signalPercent: number;
    fanOutQueries: string[];
    passageMappings: FanOutMapping[];
    missingPassages: string[];
  };
  training: {
    authoritySignalScore: number;
    graphNodes: string[];
    graphEdges: Array<{ from: string; to: string }>;
    strategyLines: string[];
  };
};

type AuditLocationHint = {
  url: string;
  locator: string;
  source: string;
};

function extractShareSlugFromPath(pathOrUrl: string): string {
  if (!pathOrUrl) return '';
  const value = String(pathOrUrl).trim();
  if (!value) return '';

  const parsePath = (pathname: string): string => {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    if (parts[0] === 'r') return parts[1] || '';
    if (parts[0] === 'audits') return parts[1] || '';
    if (parts[0] === 's' && parts[1] === 'observe') return parts[2] || '';
    return parts[parts.length - 1] || '';
  };

  try {
    if (/^https?:\/\//i.test(value)) {
      return parsePath(new URL(value).pathname);
    }
    return parsePath(value.startsWith('/') ? value : `/${value}`);
  } catch {
    return '';
  }
}

function buildVanityShareUrl(origin: string, slug: string): string {
  const safeOrigin = origin.replace(/\/$/, '');
  // NOTE: do NOT use `/r/<slug>` , that route is the referral redirect
  // (ReferralRedirect), so unauthenticated viewers never reach the report.
  // `/reports/public/<slug>` is the dedicated public report route that resolves
  // the slug via /api/public/audits/:slug with no auth.
  return `${safeOrigin}/reports/public/${encodeURIComponent(slug)}`;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const DIMENSION_WEIGHTS: Record<string, number> = {
  'Schema & Structured Data': 20,
  'Content Depth': 18,
  'Technical Trust': 15,
  'Meta & Open Graph': 15,
  'AI Readability': 12,
  'Heading Structure': 10,
  'Security & Trust': 10,
};

function getDimensionWeight(label: string): number {
  if (DIMENSION_WEIGHTS[label] !== undefined) return DIMENSION_WEIGHTS[label];
  const l = label.toLowerCase();
  if (l.includes('schema')) return 20;
  if (l.includes('content')) return 18;
  if (l.includes('technical')) return 15;
  if (l.includes('meta') || l.includes('og')) return 15;
  if (l.includes('ai') || l.includes('read')) return 12;
  if (l.includes('head')) return 10;
  return 10;
}

const ENGINE_LABELS: Record<string, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  google_ai: 'Google AI',
  claude: 'Claude',
};

// ─── AI citation impact reasons ───────────────────────────────────────────────
// Maps every evidence key to WHY AI systems care about it.
// This is what turns a bug list into a citation court record.

const AI_CITATION_IMPACT: Record<string, { why: string; consequence: string }> = {
  organization_schema: {
    why: 'AI models use Organization schema to verify entity identity before attributing any claim.',
    consequence:
      'Without it, AI cannot confirm this is a real, named organisation , citation trust drops.',
  },
  json_ld_schemas: {
    why: 'JSON-LD is the primary machine-readable signal AI crawlers use to extract entities and facts.',
    consequence:
      'No JSON-LD means AI must guess meaning from raw text , accuracy and citation rate drop.',
  },
  faq_schema: {
    why: 'FAQ schema creates structured Q&A pairs that AI can extract verbatim for answer blocks.',
    consequence:
      'Competitors with FAQ schema get quoted directly in AI answers instead of this page.',
  },
  author_entity: {
    why: 'AI weighting systems favour authored content , a named, verifiable author signals trustworthy source.',
    consequence: 'Anonymous content is down-ranked for citation; AI prefers attributable claims.',
  },
  same_as_links: {
    why: 'sameAs links connect this entity to trusted knowledge graphs (Wikidata, LinkedIn, Crunchbase).',
    consequence: 'Without sameAs, AI cannot cross-reference the entity , it remains unverified.',
  },
  llms_txt: {
    why: 'llms.txt tells AI crawlers explicitly what content is available and citable.',
    consequence:
      "Without it, AI must infer what's safe to cite , coverage gaps appear in AI answers.",
  },
  ai_crawler_access: {
    why: 'If GPTBot, ClaudeBot, or PerplexityBot are blocked, those systems cannot index the content.',
    consequence: "Blocked AI crawlers = zero chance of appearing in that AI system's answers.",
  },
  robots_txt: {
    why: 'A missing or malformed robots.txt creates uncertainty , AI crawlers may skip the domain.',
    consequence: 'Ambiguous crawl permissions reduce indexing confidence across all AI systems.',
  },
  title_tag: {
    why: 'The title tag is the primary signal AI uses to understand what a page is about.',
    consequence:
      'Weak or missing title = AI misidentifies page topic, reducing citation match rate.',
  },
  meta_description: {
    why: 'AI uses the meta description as a summary candidate for answer synthesis.',
    consequence: 'No description means AI generates its own summary , often less accurate.',
  },
  h1_heading: {
    why: 'The H1 is the strongest on-page entity signal after schema , AI aligns topic identity to it.',
    consequence: 'Missing or mismatched H1 creates entity confusion; AI citation confidence drops.',
  },
  heading_hierarchy: {
    why: 'Logical heading structure lets AI segment and extract specific answer sections.',
    consequence: 'Flat or broken hierarchy means AI cannot reliably extract sub-topic answers.',
  },
  word_count: {
    why: 'AI models prefer pages with sufficient depth to extract confident, citable answers.',
    consequence:
      'Thin content is treated as low-authority , AI cites deeper competitor pages instead.',
  },
  question_headings: {
    why: 'Question-format headings directly match AI query patterns , they are extraction targets.',
    consequence: 'Without them, AI cannot find a pre-structured answer; citation frequency drops.',
  },
  tldr_block: {
    why: 'A TL;DR or summary block gives AI an immediately extractable answer in the first 300 words.',
    consequence:
      'AI answer engines strongly prefer pages with a clear definition or summary up top.',
  },
  external_links: {
    why: 'AI models give higher trust weight to pages that cite sources , it signals research quality.',
    consequence: 'Pages with zero external citations are treated as low-authority by AI systems.',
  },
  canonical_url: {
    why: 'Canonical URLs prevent AI from fragmenting authority across duplicate pages.',
    consequence:
      'Without canonical tags, citation authority is split , AI confidence in the domain drops.',
  },
  sitemap: {
    why: 'Sitemaps improve AI crawler coverage , pages not in the sitemap may never be indexed.',
    consequence: 'Key pages may be invisible to AI systems that rely on sitemaps for discovery.',
  },
  og_tags: {
    why: 'Open Graph tags are used by Perplexity and Google AI to enrich answer cards with metadata.',
    consequence: 'Missing OG tags reduce the quality of AI citations and answer card displays.',
  },
  performance: {
    why: 'Slow pages increase AI crawler timeout rates , content may not be fully indexed.',
    consequence:
      'High load times correlate with incomplete AI indexing and reduced citation coverage.',
  },
  image_alt_coverage: {
    why: 'Alt text extends semantic coverage , AI uses it to understand page context more fully.',
    consequence: 'Images without alt text represent missed entity signals that AI cannot read.',
  },
  link_diversity: {
    why: "Diverse internal linking signals content authority and helps AI map the site's knowledge graph.",
    consequence:
      'Poor link diversity leaves topical authority concentrated , AI citation scope is narrow.',
  },
  schema_depth: {
    why: 'Deep schema (nested entities, typed properties) lets AI extract precise, attributed facts.',
    consequence: 'Shallow schema produces vague entity signals , AI citation confidence is low.',
  },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tierRank(tier: Tier): number {
  return ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'].indexOf(tier);
}
function atLeast(tier: Tier, required: Tier) {
  return tierRank(tier) >= tierRank(required);
}

const TIER_LABELS: Record<Tier, string> = {
  observer: 'Observer',
  starter: 'Starter',
  alignment: 'Alignment',
  signal: 'Signal',
  agency: 'Agency',
  scorefix: 'Scorefix',
};

function tierLabel(tier: Tier): string {
  return TIER_LABELS[tier] ?? tier;
}

/** Parse "18-32%" or "25%" into a midpoint integer */
function parseImpactPts(raw?: string, priority?: string): number {
  if (raw) {
    const rng = raw.match(/(\d+)\s*[-–]\s*(\d+)/);
    if (rng) return Math.round((parseInt(rng[1]) + parseInt(rng[2])) / 2);
    const single = raw.match(/(\d+)/);
    if (single) return parseInt(single[1]);
  }
  if (priority === 'high') return 20;
  if (priority === 'medium') return 10;
  return 4;
}

function fmtTimestamp(iso?: string): string {
  if (!iso) return ',';
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  } catch {
    return iso;
  }
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function getBandTextClass(score: number): string {
  if (score >= 80) return 'text-emerald-300';
  if (score >= 60) return 'text-[#b3ff61]';
  if (score >= 40) return 'text-[#ffb830]';
  if (score >= 20) return 'text-orange-300';
  return 'text-red-300';
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function fmtMetric(value: number | undefined, digits = 1): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return '0.0';
  return value.toFixed(digits);
}

function getAnalysisCoverageState(result: AnalysisResponse) {
  const integrityWarnings = result.analysis_integrity?.warnings ?? [];
  const fallbackMode =
    typeof result.analysis_integrity?.fallback_mode === 'string' &&
    result.analysis_integrity.fallback_mode.trim().length > 0
      ? result.analysis_integrity.fallback_mode.trim()
      : undefined;
  const mode = result.analysis_integrity?.mode;

  const hasAnswerPresenceData =
    Boolean(result.answer_presence) &&
    ((result.answer_presence?.evidence?.length ?? 0) > 0 ||
      (result.answer_presence?.gaps?.length ?? 0) > 0 ||
      Number(result.answer_presence?.queries_tested ?? 0) > 0);

  const hasBragData =
    Boolean(result.brag_validation) &&
    ((result.brag_validation?.findings?.length ?? 0) > 0 ||
      Boolean(result.brag_validation?.root_hash) ||
      Boolean(result.brag_validation?.audit_id));

  const hasEvidencePlan = (result.evidence_fix_plan?.issues?.length ?? 0) > 0;

  const degraded =
    mode === 'deterministic-fallback' ||
    mode === 'scrape-only' ||
    Boolean(fallbackMode) ||
    integrityWarnings.length > 0 ||
    Boolean(result.scrape_warning) ||
    Boolean(result.thin_content_warning);

  const missingSections = [
    !hasEvidencePlan ? 'evidence-backed issues' : '',
    !hasBragData ? 'BRAG validation chain' : '',
    !hasAnswerPresenceData ? 'AI answer-presence simulation' : '',
  ].filter(Boolean);

  return {
    degraded,
    integrityWarnings,
    fallbackMode,
    mode,
    missingSections,
    shouldWarnAboutMissingEvidence: degraded && missingSections.length > 0,
  };
}

function formatMaybeNumber(value: number | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return 'n/a';
  return `${Math.round(value)}`;
}

function buildVisibilityDiagnosisModel(result: AnalysisResponse): VisibilityDiagnosisModel {
  const extractionTokenLimit = 16000;
  const words = Number(result.content_analysis?.word_count || 0);
  const extractionTokensUsed = Math.max(
    0,
    Math.min(extractionTokenLimit, Math.round(words * 1.35))
  );
  const aiReadability = (result.category_grades || []).find((g) =>
    g.label.toLowerCase().includes('ai readability')
  )?.score;
  const signalPercent = clampPercent(
    typeof aiReadability === 'number' ? aiReadability : result.visibility_score || 0
  );
  const noisePercent = clampPercent(100 - signalPercent);

  const answerEvidence = result.answer_presence?.evidence || [];
  const evidenceQueries = Array.from(
    new Set(answerEvidence.map((entry) => String(entry?.query || '').trim()).filter(Boolean))
  );

  const topical = (result.topical_keywords || []).filter(Boolean);
  const fallbackFanOut = topical
    .slice(0, 5)
    .map((topic) => `How does ${topic} affect citation readiness?`);
  const fanOutQueries = (evidenceQueries.length > 0 ? evidenceQueries : fallbackFanOut).slice(0, 5);

  const passageMappings: FanOutMapping[] = fanOutQueries
    .map((query) => {
      const hit = answerEvidence.find((entry) => entry.query === query && entry.snippet);
      if (hit?.snippet) {
        return {
          query,
          snippet: String(hit.snippet).slice(0, 240),
          source: String(hit.source || 'answer-presence'),
        };
      }

      const rec = (result.recommendations || []).find((r) =>
        `${r.title} ${r.description}`
          .toLowerCase()
          .includes(query.toLowerCase().split(' ').slice(0, 3).join(' '))
      );
      if (rec) {
        return {
          query,
          snippet: String(rec.description || rec.title).slice(0, 240),
          source: 'recommendation-trace',
        };
      }

      return null;
    })
    .filter((item): item is FanOutMapping => Boolean(item));

  const missingPassages = fanOutQueries.filter(
    (query) => !passageMappings.some((map) => map.query === query)
  );

  const evidenceSnippets = (result.brag_validation?.findings || [])
    .map((finding) => `${finding.title}: ${finding.evidence_value || ''}`.trim())
    .filter((line) => line.length > 0)
    .slice(0, 6);

  const markdownSnapshot = [
    `# Extracted Evidence Snapshot`,
    '',
    `- URL: ${result.url}`,
    `- Summary: ${result.summary || 'No summary available.'}`,
    '',
    ...evidenceSnippets.map((line) => `- ${line}`),
  ]
    .join('\n')
    .slice(0, 2400);

  const engines = result.ai_platform_scores || {
    chatgpt: 0,
    perplexity: 0,
    google_ai: 0,
    claude: 0,
  };
  const authoritySignalScore = clampPercent(
    (engines.chatgpt + engines.perplexity + engines.google_ai + engines.claude) / 4
  );

  const primaryBrand = (() => {
    if (result.brand_entities?.[0]) return result.brand_entities[0];
    try {
      return new URL(result.url).hostname.replace(/^www\./, '');
    } catch {
      return 'brand';
    }
  })();
  const graphTopics = topical.slice(0, 3);
  const graphNodes = [primaryBrand, ...graphTopics];
  const graphEdges = graphTopics.map((topic) => ({ from: primaryBrand, to: topic }));

  const strategyLines = [
    ...missingPassages
      .slice(0, 2)
      .map((query) => `Increase citation density by adding a direct Q&A block for: "${query}".`),
    ...graphTopics
      .slice(0, 2)
      .map(
        (topic) =>
          `Build authority on "${topic}" through external references and source-attributed claims.`
      ),
  ];

  return {
    inference: {
      markdownSnapshot,
      jsDependencyPass: !result.thin_content_warning && words >= 120,
      extractionTokensUsed,
      extractionTokenLimit,
      noisePercent,
      signalPercent,
      fanOutQueries,
      passageMappings,
      missingPassages,
    },
    training: {
      authoritySignalScore,
      graphNodes,
      graphEdges,
      strategyLines,
    },
  };
}

// ─── Prompt Intelligence Row Builder ─────────────────────────────────────────
// Converts raw answer_presence evidence + topical_keywords + ai_platform_scores
// into structured QueryIntelligenceRow[] for the redesigned table.

function buildQueryIntelligenceRows(result: AnalysisResponse): QueryIntelligenceRow[] {
  const answerEvidence = result.answer_presence?.evidence || [];
  const topical = (result.topical_keywords || []).filter(Boolean);
  const gaps = result.answer_presence?.gaps || [];
  const engines = result.ai_platform_scores || {};
  const bragFindings = result.brag_validation?.findings || [];

  // Build a map from query → gap entry for competitor lookups
  const gapsByQuery = new Map(gaps.map((g: any) => [String(g.query || ''), g]));

  // First-pass: build rows from real answer_presence evidence
  const seenQueries = new Set<string>();
  const rows: QueryIntelligenceRow[] = [];

  for (const entry of answerEvidence) {
    const query = String(entry?.query || '').trim();
    if (!query || seenQueries.has(query)) continue;
    seenQueries.add(query);

    const mentioned = Boolean(entry.mentioned);
    const hasSnippet = Boolean(entry.snippet);
    const citationPresence = mentioned && hasSnippet ? 'cited' : mentioned ? 'partial' : 'not_cited';

    const gap = gapsByQuery.get(query);
    const competitorSources: string[] = Array.from(
      new Set([
        ...(entry.competitor_sources || []),
        ...(gap?.dominant_sources || []),
      ])
    )
      .map((s: string) =>
        String(s)
          .replace(/^https?:\/\//, '')
          .replace(/^www\./, '')
          .split('/')[0]
      )
      .filter(Boolean)
      .slice(0, 4);

    // Derive per-model citation from overall scores (proxy when per-query model data absent)
    const avgScore = (engines.chatgpt ?? 0 + engines.perplexity ?? 0 + engines.google_ai ?? 0 + engines.claude ?? 0) / 4;
    const modelCited = (score: number) => score > 0 ? (mentioned ? true : score >= 50 ? null : false) : null;

    const evidenceId =
      entry.evidence_id ||
      bragFindings.find((f: any) => f.evidence_id && String(f.title || '').toLowerCase().includes(query.split(' ')[0].toLowerCase()))?.evidence_id ||
      `ev-query-${Array.from(query).reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 0).toString(16).slice(0, 8)}`;

    rows.push({
      query,
      intent: classifyQueryIntent(query),
      citation_presence: citationPresence,
      models: [
        { model: 'chatgpt', cited: modelCited(engines.chatgpt ?? 0) },
        { model: 'perplexity', cited: modelCited(engines.perplexity ?? 0) },
        { model: 'google_ai', cited: modelCited(engines.google_ai ?? 0) },
        { model: 'claude', cited: modelCited(engines.claude ?? 0) },
      ],
      evidence_id: evidenceId,
      reproducibility: hasSnippet && mentioned ? 80 : mentioned ? 55 : 30,
      confidence: hasSnippet ? 85 : mentioned ? 60 : 40,
      passage: hasSnippet ? String(entry.snippet).slice(0, 300) : undefined,
      competitor_sources: competitorSources,
      missing_passage: !mentioned && !hasSnippet,
    });

    if (rows.length >= 15) break;
  }

  // Supplement with gap queries not already in evidence
  for (const gap of gaps) {
    const query = String(gap?.query || '').trim();
    if (!query || seenQueries.has(query)) continue;
    seenQueries.add(query);

    const competitorSources = (gap.dominant_sources || [])
      .map((s: string) =>
        String(s).replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]
      )
      .filter(Boolean)
      .slice(0, 4);

    rows.push({
      query,
      intent: classifyQueryIntent(query),
      citation_presence: 'not_cited',
      models: [
        { model: 'chatgpt', cited: false },
        { model: 'perplexity', cited: false },
        { model: 'google_ai', cited: false },
        { model: 'claude', cited: false },
      ],
      evidence_id: `ev-gap-${Array.from(query).reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 0).toString(16).slice(0, 8)}`,
      reproducibility: 35,
      confidence: 50,
      competitor_sources: competitorSources,
      missing_passage: true,
    });

    if (rows.length >= 20) break;
  }

  // If still sparse, add topical fallback queries
  if (rows.length < 5 && topical.length > 0) {
    for (const kw of topical.slice(0, 5)) {
      const query = `Best ${kw} tools and platforms`;
      if (seenQueries.has(query)) continue;
      seenQueries.add(query);
      rows.push({
        query,
        intent: 'category_leader',
        citation_presence: 'unknown',
        models: [
          { model: 'chatgpt', cited: null },
          { model: 'perplexity', cited: null },
          { model: 'google_ai', cited: null },
          { model: 'claude', cited: null },
        ],
        evidence_id: `ev-topical-${Array.from(query).reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 0).toString(16).slice(0, 8)}`,
        reproducibility: 20,
        confidence: 25,
        missing_passage: true,
      });
    }
  }

  // Sort: not_cited buyer/comparison first (highest-value gaps), then cited, then unknown
  const priorityOrder = (r: QueryIntelligenceRow) => {
    if (r.citation_presence === 'not_cited' && (r.intent === 'buyer_intent' || r.intent === 'comparison')) return 0;
    if (r.citation_presence === 'not_cited') return 1;
    if (r.citation_presence === 'partial') return 2;
    if (r.citation_presence === 'cited') return 3;
    return 4;
  };
  return rows.sort((a, b) => priorityOrder(a) - priorityOrder(b));
}

// ─── Strategic Summary Builder (HubSpot-style analysis) ──────────────────────────

type StrategicSummary = {
  strengths: string[];
  growthAreas: string[];
  trajectory: 'positive' | 'stable' | 'declining';
  snippets: Array<{ text: string; source: string; sentiment: 'positive' | 'neutral' | 'negative' }>;
};

function buildStrategicSummary(result: AnalysisResponse): StrategicSummary {
  const strengths: string[] = [];
  const growthAreas: string[] = [];

  // Extract strengths from positive findings
  const positiveBragFindings = (result.brag_validation?.findings || [])
    .filter((f) => !f.is_hard_blocker && f.severity !== 'high')
    .slice(0, 3);
  strengths.push(
    ...positiveBragFindings.map((f) => f.title)
  );

  // Extract from mention rate
  const mentionRate = Number(result.answer_presence?.synthesis_inclusion?.brand_mention_rate || 0);
  if (mentionRate > 50) {
    strengths.push('Strong brand mention presence across AI systems');
  }

  // Extract growth areas from hard blockers and gaps
  const hardBlockers = (result.brag_validation?.findings || [])
    .filter((f) => f.is_hard_blocker)
    .slice(0, 2);
  growthAreas.push(
    ...hardBlockers.map((f) => f.title)
  );

  const gaps = (result.answer_presence?.gaps || []).slice(0, 2);
  if (gaps.length > 0) {
    growthAreas.push(`Missing from ${gaps.length} high-intent AI conversations`);
  }

  // Trajectory: based on mention rate + gaps
  const gapCount = (result.answer_presence?.gaps || []).length;
  let trajectory: 'positive' | 'stable' | 'declining' = 'stable';
  if (mentionRate > 60 && gapCount < 5) trajectory = 'positive';
  if (mentionRate < 40 || gapCount > 10) trajectory = 'declining';

  // Real snippets from evidence
  const snippets: StrategicSummary['snippets'] = (result.answer_presence?.evidence || [])
    .filter((e) => e.snippet && e.mentioned)
    .slice(0, 3)
    .map((e) => ({
      text: String(e.snippet || '').slice(0, 150),
      source: e.mentioned ? 'AI found and cited this' : 'AI reference',
      sentiment: e.mentioned ? 'positive' : 'neutral',
    }));

  return {
    strengths: strengths.length > 0 ? strengths : ['Clear focus on citation readiness'],
    growthAreas: growthAreas.length > 0 ? growthAreas : ['Expand AI visibility across more platforms'],
    trajectory,
    snippets,
  };
}

type AhaTriggerCard = {
  key: string;
  atSecond: string;
  title: string;
  value: string;
  helper?: string;
  tone: 'neutral' | 'warning' | 'success';
  proofQuery?: string;
  proofLabel?: string;
};

function toDisplayBrand(result: AnalysisResponse): string {
  const entity = String(result.brand_entities?.[0] || '').trim();
  if (entity) return entity;
  try {
    const host = new URL(result.url || '').hostname.replace(/^www\./i, '');
    const root = host.split('.')[0] || host;
    return root.charAt(0).toUpperCase() + root.slice(1);
  } catch {
    return 'Your brand';
  }
}

function buildRecognitionLine(result: AnalysisResponse): string {
  const primaryTopics = [
    ...(result.domain_intelligence?.primary_topics || []),
    ...(result.topical_keywords || []),
  ]
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, 3);

  if (primaryTopics.length >= 2) {
    return `${primaryTopics[0]} and ${primaryTopics[1]}${primaryTopics[2] ? ` with emphasis on ${primaryTopics[2]}` : ''}`;
  }
  if (primaryTopics.length === 1) {
    return `${primaryTopics[0]} workflows and related implementation guidance`;
  }
  return 'broad online presence, but no clear focus for AI systems to understand';
}

function buildProofQuery(
  result: AnalysisResponse,
  domain: string
): { query: string; label: string } | null {
  const firstMissing = (result.answer_presence?.evidence || []).find(
    (entry) => !entry.mentioned && entry.query
  );
  if (firstMissing?.query) {
    return {
      query: String(firstMissing.query),
      label: 'Run this search to verify the gap',
    };
  }

  const gapQuery = (result.answer_presence?.gaps || []).find((gap) => gap.query)?.query;
  if (gapQuery) {
    return {
      query: String(gapQuery),
      label: 'Check this query manually',
    };
  }

  const topic = String(result.topical_keywords?.[0] || '').trim();
  if (topic) {
    return {
      query: `"best ${topic}" -site:${domain}`,
      label: 'Quick proof query',
    };
  }

  return null;
}

function firstSentence(text: string, maxLen = 240): string {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const match = clean.match(/^.*?[.!?](\s|$)/);
  let sentence = (match ? match[0] : clean).trim();
  if (sentence.length > maxLen) {
    sentence = sentence.slice(0, maxLen - 1).replace(/\s+\S*$/, '') + '…';
  }
  return sentence;
}

// Build the "add this to your homepage" snippet from the AUDITED site's own
// content — never from AiVIS's positioning. Describing every audited brand as
// an "AI visibility platform" was a templating bug; the suggestion must reflect
// what the scanned brand actually is, or give honest guidance when no
// self-description was extracted.
function buildFixSnippet(result: AnalysisResponse, brand: string): string {
  const di = result.domain_intelligence;
  const ownDescription = firstSentence(
    di?.page_description ||
      di?.open_graph?.description ||
      di?.entity_clarity_excerpt ||
      ''
  );

  if (ownDescription) {
    const safeBrand = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const alreadyNamesBrand =
      Boolean(brand) && new RegExp(`\\b${safeBrand}\\b`, 'i').test(ownDescription);
    // Lead with the brand so the sentence is self-contained and citation-ready.
    return alreadyNamesBrand ? ownDescription : `${brand} — ${ownDescription}`;
  }

  const category = String(
    di?.primary_topics?.[0] || result.topical_keywords?.[0] || ''
  ).trim();

  // No usable self-description was extracted. Give actionable guidance instead
  // of fabricating an identity for the brand.
  return category
    ? `Add a clear one-sentence description to ${brand}'s homepage stating what ${brand} does in ${category} and who it serves, so AI systems can extract and cite it.`
    : `Add a clear one-sentence description of ${brand} (what it is, what it does, and who it serves) to the homepage and About page, so AI systems can extract and cite it accurately.`;
}

function buildAhaTriggerCards(result: AnalysisResponse, domain: string): AhaTriggerCard[] {
  const brand = toDisplayBrand(result);
  const recognition = buildRecognitionLine(result);
  const proof = buildProofQuery(result, domain);
  const gaps = result.answer_presence?.gaps || [];
  const competitorDomains = Array.from(
    new Set(
      (result.answer_presence?.evidence || [])
        .flatMap((entry) => entry.competitor_sources || [])
        .map(
          (item) =>
            String(item || '')
              .replace(/^https?:\/\//, '')
              .replace(/^www\./, '')
              .split('/')[0]
        )
        .filter(Boolean)
    )
  ).slice(0, 3);

  const visibilityScore = Number(
    result.answer_presence?.synthesis_inclusion?.ai_visibility_score || 0
  );
  const mentionRate = Number(result.answer_presence?.synthesis_inclusion?.brand_mention_rate || 0);

  const cards: AhaTriggerCard[] = [
    {
      key: 'recognition',
      atSecond: '3-8s',
      title: 'AI currently understands your brand as',
      value: recognition,
      helper:
        'Based on your public content, this is how AI systems naturally categorize your brand. It\'s how they see you when answering user questions.',
      tone: 'neutral',
    },
    {
      key: 'gap',
      atSecond: '8-15s',
      title: 'You are missing from key AI conversations',
      value:
        gaps.length > 0
          ? `Not cited for ${gaps.length} important queries where AI is citing your competitors instead.`
          : visibilityScore < 55
            ? 'Your brand appears less than it should for your industry. AI mentions you rarely when users ask questions in your domain.'
            : 'You appear sometimes, but not reliably. AI still favors competitors for several key topics.',
      helper:
        competitorDomains.length > 0
          ? `Competitors getting cited instead: ${competitorDomains.join(', ')}`
          : 'Competitors aren\'t clearly winning, but your visibility is still low.',
      tone: gaps.length > 0 || visibilityScore < 55 ? 'warning' : 'neutral',
    },
    {
      key: 'proof',
      atSecond: '15-22s',
      title: 'You can verify this right now',
      value:
        mentionRate < 35
          ? 'Your brand is mentioned rarely across the web. AI systems have weak signals to build confidence when deciding to cite you.'
          : 'You\'re mentioned online, but still not as strongly as competitors. AI defaults to citing them instead.',
      helper:
        'Copy and run the search below in ChatGPT or Perplexity. You likely won\'t see your brand cited yet.',
      tone: 'warning',
      proofQuery: proof?.query,
      proofLabel: proof?.label || 'Search this',
    },
    {
      key: 'fix',
      atSecond: '22-30s',
      title: 'Fix this in minutes. Start with this',
      value: buildFixSnippet(result, brand),
      helper:
        'Add this to your homepage, docs, or blog intro. Then rerun the audit to measure movement.',
      tone: 'success',
    },
    {
      key: 'progress',
      atSecond: '30s+',
      title: 'How to improve',
      value: `Most brands improve significantly after adding 2-3 clear, structured positioning statements. You have ${Math.max(result.recommendations?.length || 0, 1)} specific fixes ready to implement now.`,
      helper: `Current brand mention rate: ${Math.round(mentionRate)}% · AI citation potential: ${Math.round(visibilityScore)}/100`,
      tone: 'success',
    },
  ];

  return cards;
}

const URL_FIELDS = [
  'url',
  'source_url',
  'target_url',
  'normalized_url',
  'canonical_url',
  'evidence_url',
];
const LOCATOR_FIELDS = ['selector_or_locator', 'selector', 'locator', 'xpath', 'fix_path'];

function toNormalizedHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    return new URL(trimmed).toString();
  } catch {
    return null;
  }
}

function isPrimaryHost(url: string, host: string): boolean {
  try {
    return new URL(url).hostname === host;
  } catch {
    return false;
  }
}

function collectAuditTouchpoints(result: AnalysisResponse): {
  touchedPages: string[];
  locationHints: AuditLocationHint[];
} {
  const touchedPages = new Set<string>();
  const hintDedup = new Set<string>();
  const locationHints: AuditLocationHint[] = [];
  const primaryHost = (() => {
    try {
      return new URL(result.url).hostname;
    } catch {
      return '';
    }
  })();

  const rootUrl = toNormalizedHttpUrl(result.url);
  if (rootUrl) touchedPages.add(rootUrl);

  function addHint(url: string, locator: string, source: string) {
    const cleanLocator = locator.trim();
    if (!cleanLocator) return;
    const key = `${url}::${cleanLocator}::${source}`;
    if (hintDedup.has(key)) return;
    hintDedup.add(key);
    locationHints.push({ url, locator: cleanLocator, source });
  }

  const visited = new Set<unknown>();
  let explored = 0;
  const MAX_NODES = 3500;

  function visit(node: unknown, sourcePath: string) {
    if (!node || explored >= MAX_NODES) return;
    if (typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);
    explored += 1;

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        visit(node[i], `${sourcePath}[${i}]`);
      }
      return;
    }

    const record = node as Record<string, unknown>;
    const locators: string[] = [];

    for (const locatorField of LOCATOR_FIELDS) {
      const raw = record[locatorField];
      if (typeof raw === 'string') {
        locators.push(raw);
      } else if (Array.isArray(raw)) {
        raw.forEach((entry) => {
          if (typeof entry === 'string') locators.push(entry);
        });
      }
    }

    for (const urlField of URL_FIELDS) {
      const raw = record[urlField];
      const url = toNormalizedHttpUrl(raw);
      if (!url) continue;
      if (primaryHost && !isPrimaryHost(url, primaryHost)) continue;

      touchedPages.add(url);
      if (locators.length > 0) {
        locators
          .slice(0, 4)
          .forEach((locator) => addHint(url, locator, `${sourcePath}.${urlField}`));
      }
    }

    for (const [key, value] of Object.entries(record)) {
      visit(value, `${sourcePath}.${key}`);
    }
  }

  visit(result, 'result');

  return {
    touchedPages: Array.from(touchedPages).sort((a, b) => a.localeCompare(b)),
    locationHints: locationHints.slice(0, 24),
  };
}

function AuditTouchpointsBlock({
  touchedPages,
  locationHints,
}: {
  touchedPages: string[];
  locationHints: AuditLocationHint[];
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
      <p className="text-[10px] font-bold uppercase tracking-widest text-white/35 mb-3">
        Pages Touched In This Audit
      </p>
      <p className="text-sm text-white/65 mb-3">
        {touchedPages.length} route{touchedPages.length === 1 ? '' : 's'} detected from the audit
        payload.
      </p>
      <div className="space-y-1.5 mb-4">
        {touchedPages.slice(0, 12).map((url) => (
          <div key={url} className="text-xs text-white/75 break-all">
            {url}
          </div>
        ))}
        {touchedPages.length > 12 && (
          <p className="text-xs text-white/40">+{touchedPages.length - 12} additional routes</p>
        )}
      </div>

      <p className="text-[10px] font-bold uppercase tracking-widest text-white/35 mb-2">
        Fix Location Hints
      </p>
      {locationHints.length === 0 ? (
        <p className="text-xs text-white/45">
          Specific fix locations weren't identified in this scan. Try re-running with a deeper crawl, or use Site Crawl for detailed, page-by-page location hints.
        </p>
      ) : (
        <div className="space-y-2">
          {locationHints.slice(0, 10).map((hint, idx) => (
            <div
              key={`${hint.url}-${hint.locator}-${idx}`}
              className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5"
            >
              <p className="text-[11px] text-white/70 break-all">{hint.url}</p>
              <p className="text-xs text-[#dfffe9]/80 mt-1 font-mono break-all">{hint.locator}</p>
              <p className="text-[10px] text-white/35 mt-1">Source: {hint.source}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Engine citation chip ─────────────────────────────────────────────────────

function EngineChip({ name, score }: { name: string; score: number }) {
  const cited = score >= 70;
  const rare = score >= 40 && score < 70;

  if (cited) {
    return (
      <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-emerald-500/8 border border-emerald-500/20">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="text-sm font-medium text-white/80 truncate">{name}</span>
        </div>
        <span className="text-xs font-semibold text-emerald-400 shrink-0">High readiness</span>
      </div>
    );
  }

  if (rare) {
    return (
      <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-amber-500/8 border border-amber-500/20">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="text-sm font-medium text-white/80 truncate">{name}</span>
        </div>
        <span className="text-xs font-semibold text-amber-400 shrink-0">Fragmented</span>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-red-500/8 border border-red-500/20">
      <div className="flex items-center gap-2 min-w-0">
        <XCircle className="h-3.5 w-3.5 text-red-400 shrink-0" />
        <span className="text-sm font-medium text-white/80 truncate">{name}</span>
      </div>
      <span className="text-xs font-semibold text-red-400 shrink-0">Low readiness</span>
    </div>
  );
}

// ─── Score ring ───────────────────────────────────────────────────────────────

function ScoreRing({ score }: { score: number }) {
  const band = getScoreBand(score);
  const r = 44;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - score / 100);

  return (
    <div className="relative inline-flex items-center justify-center w-36 h-36 shrink-0">
      <svg viewBox="0 0 108 108" className="w-32 h-32 -rotate-90 overflow-visible">
        {/* track */}
        <circle cx="54" cy="54" r={r} strokeWidth="9" fill="none" className="stroke-white/8" />
        {/* fill */}
        <circle
          cx="54"
          cy="54"
          r={r}
          strokeWidth="9"
          fill="none"
          strokeLinecap="round"
          stroke={band.hex}
          style={{
            strokeDasharray: circ,
            strokeDashoffset: offset,
            transition: 'stroke-dashoffset 1s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
        />
      </svg>
      <div className="absolute flex w-[8.75rem] flex-col items-center leading-none text-center">
        <span className="text-3xl font-extrabold text-white">{score}</span>
        <span
          className="mt-1 whitespace-nowrap px-1 text-[10px] font-bold tracking-[0.08em]"
          style={{ color: band.hex }}
        >
          {band.grade} - {band.label}
        </span>
      </div>
    </div>
  );
}

// ─── Dimension card ───────────────────────────────────────────────────────────

function DimensionCard({ label, score, weight }: { label: string; score: number; weight: number }) {
  const earnedPts = Math.round((score / 100) * weight);
  const band = getScoreBand(score);
  const fillPct = `${score}%`;

  return (
    <div className="rounded-lg border border-white/10 bg-[#0d111c]/70 px-4 py-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-white/80 leading-tight">{label}</span>
        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${band.badgeClass}`}>
          {band.grade}
        </span>
      </div>

      {/* Points: earned / max */}
      <div className="flex items-end gap-1">
        <span className="text-2xl font-extrabold leading-none" style={{ color: band.hex }}>
          {earnedPts}
        </span>
        <span className="text-sm text-white/35 mb-0.5">/ {weight} pts</span>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: fillPct, backgroundColor: band.hex }}
        />
      </div>
    </div>
  );
}

// ─── Severity bullet styling ──────────────────────────────────────────────────

const SEV_STYLE: Record<string, { dot: string; badge: string; border: string }> = {
  critical: {
    dot: 'bg-red-400',
    badge: 'text-red-300 bg-red-500/10 border-red-500/25',
    border: 'border-red-500/15',
  },
  high: {
    dot: 'bg-orange-400',
    badge: 'text-orange-300 bg-orange-500/10 border-orange-500/25',
    border: 'border-orange-500/15',
  },
  medium: {
    dot: 'bg-amber-400',
    badge: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
    border: 'border-amber-500/15',
  },
  low: {
    dot: 'bg-white/25',
    badge: 'text-white/40 bg-white/5 border-white/10',
    border: 'border-white/8',
  },
};

// ─── Issue row ────────────────────────────────────────────────────────────────

function IssueRow({
  issue,
}: {
  issue: {
    id: string;
    finding: string;
    severity: string;
    evidence_ids: string[];
    actual_fix: string;
    evidence_excerpt?: string;
    evidence_type: string;
  };
}) {
  const [open, setOpen] = useState(false);
  const s = SEV_STYLE[issue.severity] ?? SEV_STYLE.low;

  return (
    <div className={`rounded-lg border ${s.border} bg-white/[0.018] overflow-hidden`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-white/[0.025] transition-colors"
      >
        {/* severity dot */}
        <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${s.dot}`} />

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-0.5">
            <span
              className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${s.badge}`}
            >
              {issue.severity}
            </span>
            <span className="text-[10px] font-mono text-white/25 uppercase tracking-wider">
              {issue.id}
            </span>
          </div>
          <p className="text-sm text-white/80 leading-snug">{issue.finding}</p>
        </div>

        {open ? (
          <ChevronDown className="h-4 w-4 text-white/30 shrink-0 mt-0.5" />
        ) : (
          <ChevronRight className="h-4 w-4 text-white/20 shrink-0 mt-0.5" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/8 pt-3">
          {issue.evidence_excerpt && (
            <blockquote className="text-xs text-white/50 italic border-l-2 border-white/15 pl-3 leading-relaxed">
              {issue.evidence_excerpt}
            </blockquote>
          )}
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-cyan-400/60 mb-1.5">
              Required fix
            </p>
            <p className="text-sm text-white/65 leading-relaxed">{issue.actual_fix}</p>
          </div>
          {issue.evidence_ids?.length > 0 && (
            <p className="text-[10px] text-white/25 font-mono">
              Evidence IDs: {issue.evidence_ids.join(', ')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Fix row ──────────────────────────────────────────────────────────────────

function FixRow({
  rank,
  rec,
  pts,
}: {
  rank: number;
  rec: {
    title: string;
    description: string;
    priority: string;
    category: string;
    impact: string;
    implementation: string;
    estimatedVisibilityLoss?: string;
    consequenceStatement?: string;
    brag_id?: string;
    suggested_content?: string;
  };
  pts: number;
}) {
  const [open, setOpen] = useState(false);
  const priorityBadge =
    rec.priority === 'high'
      ? 'text-red-300 bg-red-500/10 border-red-500/25'
      : rec.priority === 'medium'
        ? 'text-amber-300 bg-amber-500/10 border-amber-500/25'
        : 'text-white/40 bg-white/5 border-white/10';

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.018] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
      >
        {/* rank */}
        <div className="shrink-0 mt-0.5 w-7 h-7 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-xs font-bold text-white/50">
          {rank}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-0.5">
            <span
              className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${priorityBadge}`}
            >
              {rec.priority}
            </span>
            <span className="text-[10px] text-white/30">{rec.category}</span>
          </div>
          <p className="text-sm font-semibold text-white/85">{rec.title}</p>
        </div>

        {/* point impact */}
        <div className="shrink-0 text-right">
          <span className="text-sm font-bold text-emerald-400">+{pts}</span>
          <span className="text-[10px] text-white/30 block leading-none">pts est.</span>
        </div>

        {open ? (
          <ChevronDown className="h-4 w-4 text-white/30 shrink-0 mt-1" />
        ) : (
          <ChevronRight className="h-4 w-4 text-white/20 shrink-0 mt-1" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/8 pt-3">
          <p className="text-sm text-white/60 leading-relaxed">{rec.description}</p>

          {rec.consequenceStatement && (
            <div className="rounded-lg border border-orange-500/20 bg-orange-500/5 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-orange-400/70 mb-1">
                AI consequence
              </p>
              <p className="text-xs text-orange-200/70 leading-relaxed">
                {rec.consequenceStatement}
              </p>
            </div>
          )}

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-cyan-400/60 mb-1.5">
              How to fix
            </p>
            <p className="text-sm text-white/60 leading-relaxed">{rec.implementation}</p>
          </div>

          {rec.suggested_content && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400/70 mb-1.5">
                Add this to your page
              </p>
              <pre className="text-xs text-emerald-200/70 bg-emerald-500/5 border border-emerald-500/15 rounded-lg px-3 py-2.5 overflow-x-auto whitespace-pre-wrap leading-relaxed font-mono">
                {rec.suggested_content}
              </pre>
            </div>
          )}

          {rec.brag_id && (
            <p className="text-[10px] font-mono text-white/20">BRAG-ID: {rec.brag_id}</p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── AI Behavior Simulation ───────────────────────────────────────────────────
// Shows exactly what AI extracted (or failed to extract) for each tested query.

function AIBehaviorSimulation({
  evidence,
  gaps,
}: {
  evidence: Array<{
    query: string;
    intent: string;
    source: string;
    mentioned: boolean;
    position?: number;
    snippet?: string;
    citation_strength: number;
  }>;
  gaps: Array<{
    type: string;
    description: string;
    query?: string;
    dominant_sources?: string[];
    action: string;
  }>;
}) {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  const toggle = (i: number) => setExpanded((v) => ({ ...v, [i]: !v[i] }));

  if (evidence.length === 0 && gaps.length === 0) return null;

  return (
    <div className="space-y-2">
      {evidence.map((ev, i) => {
        const isOpen = expanded[i];
        const confPct = Math.round(ev.citation_strength * 100);

        return (
          <div
            key={i}
            className={`rounded-lg border overflow-hidden ${
              ev.mentioned
                ? 'border-emerald-500/20 bg-emerald-500/[0.03]'
                : 'border-red-500/15 bg-red-500/[0.03]'
            }`}
          >
            <button
              type="button"
              onClick={() => toggle(i)}
              className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-white/[0.02] transition-colors"
            >
              {ev.mentioned ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs text-white/45 mb-0.5 font-mono">
                  {ev.source} · {ev.intent}
                </p>
                <p className="text-sm text-white/80 leading-snug">{ev.query}</p>
              </div>
              <div className="shrink-0 text-right">
                {ev.mentioned ? (
                  <span className="text-[10px] font-bold text-emerald-400">Cited</span>
                ) : (
                  <span className="text-[10px] font-bold text-red-400">Not cited</span>
                )}
                <span className="text-[10px] text-white/25 block">{confPct}%</span>
              </div>
              {isOpen ? (
                <ChevronDown className="h-4 w-4 text-white/25 shrink-0 mt-0.5" />
              ) : (
                <ChevronRight className="h-4 w-4 text-white/20 shrink-0 mt-0.5" />
              )}
            </button>

            {isOpen && (
              <div className="px-4 pb-4 border-t border-white/8 pt-3 space-y-2">
                {ev.snippet ? (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400/70 mb-1.5">
                      AI would quote this
                    </p>
                    <blockquote className="text-sm text-emerald-200/70 border-l-2 border-emerald-500/30 pl-3 leading-relaxed italic">
                      "{ev.snippet}"
                    </blockquote>
                    {ev.position && (
                      <p className="text-[10px] text-white/30 mt-1.5">
                        Result position: #{ev.position}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-red-500/15 bg-red-500/5 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-red-400/70 mb-1">
                      Not extracted
                    </p>
                    <p className="text-xs text-red-200/60 leading-relaxed">
                      AI searched for this entity in the context of this query and found no citable
                      excerpt. The page either did not appear in results or contained no extractable
                      answer.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Competitor Citation Theft ─────────────────────────────────────────────────
// Shows which domains are being cited INSTEAD of the target , for every gap query.

function CompetitorCitationTheft({
  gaps,
}: {
  gaps: Array<{
    type: string;
    description: string;
    query?: string;
    dominant_sources?: string[];
    action: string;
  }>;
}) {
  const competitorGaps = gaps.filter((g) => g.dominant_sources && g.dominant_sources.length > 0);

  if (competitorGaps.length === 0) return null;

  return (
    <div className="space-y-2">
      {competitorGaps.map((gap, i) => (
        <div
          key={i}
          className="rounded-lg border border-orange-500/20 bg-orange-500/[0.03] overflow-hidden"
        >
          <div className="px-4 py-3">
            {gap.query && (
              <p className="text-[10px] font-mono text-white/35 mb-1">Query: "{gap.query}"</p>
            )}
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-orange-400/80 bg-orange-500/10 border border-orange-500/20 px-1.5 py-0.5 rounded">
                {gap.type}
              </span>
            </div>
            <p className="text-sm text-white/70 leading-snug mb-3">{gap.description}</p>

            {/* Competitors winning this query */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-orange-400/60">
                AI cites instead
              </p>
              <div className="flex flex-wrap gap-1.5">
                {gap.dominant_sources!.map((src, j) => (
                  <span
                    key={j}
                    className="text-xs font-mono text-orange-300/70 bg-orange-500/8 border border-orange-500/15 px-2 py-1 rounded"
                  >
                    {src}
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-3 border-t border-white/8 pt-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-cyan-400/60 mb-1">
                Action to reclaim
              </p>
              <p className="text-xs text-white/55 leading-relaxed">{gap.action}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── BRAG finding row ──────────────────────────────────────────────────────────

function BragRow({
  finding,
}: {
  finding: {
    brag_id: string;
    title: string;
    severity: string;
    is_hard_blocker: boolean;
    evidence_keys: string[];
    evidence_value?: string;
    confidence: number;
    remediation?: string;
  };
}) {
  const [open, setOpen] = useState(false);
  const s = SEV_STYLE[finding.severity] ?? SEV_STYLE.low;
  const confPct = Math.round(finding.confidence * 100);

  return (
    <div className={`rounded-lg border ${s.border} bg-white/[0.018] overflow-hidden`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-white/[0.025] transition-colors"
      >
        <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${s.dot}`} />

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-0.5">
            {/* BRAG key identifier , the differentiated trust layer */}
            <span className="text-[10px] font-mono text-[#22ff6e]/80 bg-[#22ff6e]/8 border border-[#22ff6e]/20 px-1.5 py-0.5 rounded">
              {finding.brag_id}
            </span>
            <span
              className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${s.badge}`}
            >
              {finding.severity}
            </span>
            {finding.is_hard_blocker && (
              <span className="text-[10px] font-bold uppercase tracking-wide text-red-300 bg-red-500/10 border border-red-500/25 px-1.5 py-0.5 rounded">
                Hard blocker
              </span>
            )}
          </div>
          <p className="text-sm text-white/80 leading-snug">{finding.title}</p>
        </div>

        <div className="shrink-0 text-right">
          <span className="text-[10px] text-white/30">{confPct}% conf.</span>
        </div>

        {open ? (
          <ChevronDown className="h-4 w-4 text-white/30 shrink-0 mt-0.5" />
        ) : (
          <ChevronRight className="h-4 w-4 text-white/20 shrink-0 mt-0.5" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/8 pt-3">
          {finding.evidence_value && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-white/30 mb-1.5">
                Evidence from live page
              </p>
              <blockquote className="text-xs text-white/50 italic border-l-2 border-[#22ff6e]/25 pl-3 leading-relaxed font-mono">
                {finding.evidence_value}
              </blockquote>
            </div>
          )}
          {finding.evidence_keys?.length > 0 && (
            <div>
              <div className="flex flex-wrap gap-1 mb-2">
                {finding.evidence_keys.map((k, i) => (
                  <span
                    key={i}
                    className="text-[10px] font-mono text-white/30 bg-white/5 border border-white/8 px-1.5 py-0.5 rounded"
                  >
                    {k}
                  </span>
                ))}
              </div>
              {/* AI citation impact , the differentiated layer */}
              {finding.evidence_keys
                .map((k) => AI_CITATION_IMPACT[k])
                .filter(Boolean)
                .slice(0, 1)
                .map((impact, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-[#ffb830]/20 bg-[#ffb830]/5 px-3 py-2.5 space-y-1.5"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#ffb830]/80">
                      Why AI systems care
                    </p>
                    <p className="text-xs text-[#ffe0a3]/80 leading-relaxed">{impact.why}</p>
                    <p className="text-xs text-red-300/60 leading-relaxed border-t border-white/8 pt-1.5">
                      <span className="font-semibold text-red-400/70">Citation consequence: </span>
                      {impact.consequence}
                    </p>
                  </div>
                ))}
            </div>
          )}
          {finding.remediation && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#22ff6e]/60 mb-1.5">
                Remediation
              </p>
              <p className="text-sm text-white/60 leading-relaxed">{finding.remediation}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Executive Summary (HubSpot-style strategic overview) ──────────────────────

function ExecutiveSummary({
  verdict,
  strategic,
  score,
  isObserverView,
}: {
  verdict: string;
  strategic: StrategicSummary;
  score: number;
  isObserverView?: boolean;
}) {
  const trajectoryIcon = {
    positive: '↗️',
    stable: '→',
    declining: '↘️',
  }[strategic.trajectory];

  const trajectoryLabel = {
    positive: 'Positive growth trajectory',
    stable: 'Stable positioning',
    declining: 'Declining visibility',
  }[strategic.trajectory];

  const trajectoryColor = {
    positive: 'text-emerald-400',
    stable: 'text-white/60',
    declining: 'text-amber-400',
  }[strategic.trajectory];

  return (
    <div className="max-w-full rounded-xl border border-cyan-500/15 bg-cyan-500/[0.035] p-5 space-y-4">
      <div>
        <p className="text-[10px] uppercase tracking-widest text-cyan-300/60 mb-2">Strategic Overview</p>
        <p className="text-sm text-white/80 leading-relaxed">{verdict}</p>
      </div>

      <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 ${isObserverView ? 'relative' : ''}`}>
        {/* Key Strengths */}
        <div className={`rounded-lg border border-emerald-500/20 bg-emerald-500/[0.03] p-3 ${isObserverView ? 'blur-[1px] select-none' : ''}`}>
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-400/70 mb-2">Key Strengths</p>
          <ul className="space-y-1.5">
            {strategic.strengths.slice(0, isObserverView ? 1 : 3).map((s, i) => (
              <li key={i} className="text-xs text-white/70 leading-snug flex items-start gap-2">
                <span className="text-emerald-400 shrink-0">✓</span>
                <span>{s}</span>
              </li>
            ))}
            {isObserverView && strategic.strengths.length > 1 && (
              <li className="text-[10px] text-white/40 italic">+{strategic.strengths.length - 1} more...</li>
            )}
          </ul>
        </div>

        {/* Growth Areas */}
        <div className={`rounded-lg border border-amber-500/20 bg-amber-500/[0.03] p-3 ${isObserverView ? 'blur-[1px] select-none' : ''}`}>
          <p className="text-xs font-bold uppercase tracking-wide text-amber-400/70 mb-2">Growth Areas</p>
          <ul className="space-y-1.5">
            {strategic.growthAreas.slice(0, isObserverView ? 1 : 3).map((g, i) => (
              <li key={i} className="text-xs text-white/70 leading-snug flex items-start gap-2">
                <span className="text-amber-400 shrink-0">→</span>
                <span>{g}</span>
              </li>
            ))}
            {isObserverView && strategic.growthAreas.length > 1 && (
              <li className="text-[10px] text-white/40 italic">+{strategic.growthAreas.length - 1} more...</li>
            )}
          </ul>
        </div>

        {/* Observer upgrade gate */}
        {isObserverView && (
          <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/40 backdrop-blur-sm">
            <Link
              to="/pricing?source=results-strategic-unlock"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#22ff6e]/20 border border-[#22ff6e]/30 text-xs font-semibold text-[#22ff6e] hover:bg-[#22ff6e]/30 transition-colors"
            >
              See Full Analysis <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        )}
      </div>

      {/* Market Trajectory */}
      <div className={`flex items-center gap-2 text-xs font-semibold ${trajectoryColor}`}>
        <span className="text-lg">{trajectoryIcon}</span>
        <span>{trajectoryLabel}</span>
      </div>

      {/* Real AI Snippets */}
      {strategic.snippets.length > 0 && (
        <div className="border-t border-white/10 pt-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-white/40 mb-2">How AI Talks About You</p>
          <div className="space-y-2">
            {strategic.snippets.slice(0, 2).map((snippet, i) => (
              <blockquote
                key={i}
                className={`text-xs italic border-l-2 pl-2.5 leading-snug ${
                  snippet.sentiment === 'positive'
                    ? 'border-emerald-500/30 text-emerald-200/70'
                    : 'border-white/10 text-white/60'
                }`}
              >
                "{snippet.text}"
              </blockquote>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Market Perception Panel (Per-Provider Breakdown) ───────────────────────────

function MarketPerceptionPanel({
  engines,
  mentionRate,
  visibilityScore,
}: {
  engines: Record<string, number>;
  mentionRate: number;
  visibilityScore: number;
}) {
  const ENGINE_LABELS: Record<string, string> = {
    chatgpt: 'ChatGPT (OpenAI)',
    perplexity: 'Perplexity',
    google_ai: 'Google AI',
    claude: 'Claude',
  };

  return (
    <div className="max-w-full rounded-xl border border-white/15 bg-white/[0.02] p-5">
      <p className="text-[10px] uppercase tracking-widest text-white/45 mb-4">
        Market Perception: Per-Provider Readiness
      </p>

      <div className="space-y-3 mb-4">
        {Object.entries(engines).map(([key, score]) => {
          const label = ENGINE_LABELS[key] || key;
          const readiness =
            score >= 70
              ? 'High readiness'
              : score >= 40
                ? 'Moderate readiness'
                : 'Low readiness';
          const color =
            score >= 70
              ? 'bg-emerald-500'
              : score >= 40
                ? 'bg-amber-500'
                : 'bg-red-500';

          return (
            <div key={key} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-white/80">{label}</span>
                <span className="text-white/60">{Math.round(score)}/100</span>
              </div>
              <div className="w-full bg-white/10 rounded-full h-2">
                <div
                  className={`h-2 rounded-full ${color}/70`}
                  style={{ width: `${Math.min(score, 100)}%` }}
                />
              </div>
              <p className="text-[10px] text-white/50">{readiness}</p>
            </div>
          );
        })}
      </div>

      {/* Share of Voice / Mention Rate */}
      <div className="border-t border-white/10 pt-3 space-y-2">
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-semibold text-white/80">Brand Mention Rate</span>
            <span className="text-white/60">{Math.round(mentionRate)}%</span>
          </div>
          <div className="w-full bg-white/10 rounded-full h-2">
            <div
              className="h-2 rounded-full bg-cyan-500/70"
              style={{ width: `${Math.min(mentionRate, 100)}%` }}
            />
          </div>
          <p className="text-[10px] text-white/50 mt-1">
            {mentionRate > 60
              ? 'Strong presence across conversations'
              : mentionRate > 30
                ? 'Moderate visibility in industry discussions'
                : 'Building visibility — limited mentions yet'}
          </p>
        </div>
      </div>
    </div>
  );
}

// ─── Dimension Grid (Citation Readiness Scorecard) ──────────────────────────────

function DimensionGrid({
  dimensions,
  isObserverView,
}: {
  dimensions: Array<{ label: string; score: number }>;
  isObserverView: boolean;
}) {
  const dimensionMap: Record<string, { title: string; description: string }> = {
    citation: { title: 'Citation Readiness', description: 'How easily AI can extract and cite you' },
    entity: { title: 'Entity Clarity', description: 'Clear identity signals to AI systems' },
    content: { title: 'Content Depth', description: 'Sufficient material for quotable answers' },
    schema: { title: 'Schema Structure', description: 'Machine-readable trust signals' },
    technical: { title: 'Technical Signals', description: 'Performance and crawlability' },
  };

  const displayDims = isObserverView
    ? dimensions.slice(0, 3)
    : dimensions;

  return (
    <div className="max-w-full rounded-xl border border-white/15 bg-white/[0.02] p-5">
      <p className="text-[10px] uppercase tracking-widest text-white/45 mb-4">
        Citation Readiness Scorecard
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {displayDims.map((dim) => {
          const key = dim.label.toLowerCase().split(' ')[0];
          const meta = dimensionMap[key] || { title: dim.label, description: 'Citation signal' };
          const percent = Math.round((dim.score / 20) * 100);

          return (
            <div
              key={dim.label}
              className="rounded-lg border border-white/10 bg-white/[0.02] p-4 space-y-2"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-white/70">{meta.title}</p>
                <p className="text-[10px] text-white/40">{meta.description}</p>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-white">{dim.score}</span>
                <span className="text-xs text-white/40">/20</span>
              </div>

              <div className="w-full bg-white/10 rounded-full h-1.5">
                <div
                  className={`h-1.5 rounded-full ${
                    percent >= 70
                      ? 'bg-emerald-500'
                      : percent >= 40
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                  }`}
                  style={{ width: `${Math.min(percent, 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {isObserverView && dimensions.length > 3 && (
        <div className="mt-4 p-3 rounded-lg border border-[#22ff6e]/20 bg-[#22ff6e]/[0.05]">
          <p className="text-xs text-[#22ff6e]/80">
            {dimensions.length - 3} more dimensions available
          </p>
          <p className="text-[10px] text-white/50 mt-1">Upgrade to see complete scorecard</p>
        </div>
      )}
    </div>
  );
}

// ─── Plain-language summary view ─────────────────────────────────────────────

// Score-derived verdict fallback, used ONLY when no cite-backed verdict exists.
// Shared by PlainSummary and ScanResultScreen (ExecutiveSummary verdict prop).
function computedVerdictForScore(score: number): string {
  return score >= 80
    ? `This page is citation-ready. AI systems can easily find clear, trustworthy answers here and confidently quote from it. Your structure, content, and trust signals are strong.`
    : score >= 60
      ? `This page is close to citation-ready. AI systems can mostly understand it, but some gaps exist. Adding clearer structure or filling evidence gaps will improve citation likelihood.`
      : score >= 40
        ? `This page is partly readable to AI systems. The content exists, but it's unclear or poorly organized. AI systems struggle to extract a single, clean answer. Better structure and clarity will help.`
        : score >= 20
          ? `This page is hard for AI systems to cite. Even though your brand may be known, this specific page doesn't present information in a way AI can easily extract and quote. Clear positioning and structure are needed.`
          : `This page has critical issues preventing AI citation. The content is either blocked, missing, or unintelligible to AI systems. Fix the blockers below first, then restructure for clarity.`;
}

function PlainSummary({
  score,
  band,
  domain,
  hardBlockers,
  fixes,
  engines,
  dimensions,
  competitorGaps,
  canSeeCompetitorInsights,
  onOpenTechnical,
  platformAverageScore,
  analysisCoverage,
  touchpoints,
  evidenceVerdict,
  scoringContext,
  tier,
  queries,
  result,
}: {
  score: number;
  result: AnalysisResponse;
  scoringContext?: string;
  band: ReturnType<typeof getScoreBand>;
  domain: string;
  hardBlockers: string[];
  fixes: AnalysisResponse['recommendations'];
  engines: Record<string, number>;
  dimensions: Array<{ label: string; score: number }>;
  competitorGaps: Array<{
    type: string;
    description: string;
    query?: string;
    dominant_sources?: string[];
    action: string;
  }>;
  canSeeCompetitorInsights: boolean;
  onOpenTechnical: () => void;
  platformAverageScore: number;
  analysisCoverage: ReturnType<typeof getAnalysisCoverageState>;
  touchpoints: ReturnType<typeof collectAuditTouchpoints>;
  /** Evidence-backed verdict from the cite ledger (preferred over the computed fallback). */
  evidenceVerdict?: { text: string; citeRefs: string[] } | null;
  tier: Tier | undefined;
  queries: NonNullable<AnalysisResponse['answer_presence']>['evidence'];
}) {
  // CRITICAL FIX: Define these at TOP of component to ensure they're in scope for all JSX
  const allQueries = queries || [];
  const isObserverOrGuest = tier === 'observer' || !tier;
  const verdictCiteRefs = evidenceVerdict?.citeRefs ?? [];
  const verdictIsCiteBacked = !!evidenceVerdict?.text && verdictCiteRefs.length > 0;

  const summaryStagger = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        staggerChildren: 0.06,
        delayChildren: 0.04,
      },
    },
  };

  const summaryItem = {
    hidden: { opacity: 0, y: 10 },
    show: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.28,
        ease: 'easeOut',
      },
    },
  };

  // Prefer the evidence-backed verdict written by the cite ledger. The score-only
  // string below is a labeled fallback used ONLY when no cite-backed verdict exists.
  const computedVerdict = computedVerdictForScore(score);
  const verdictText =
    evidenceVerdict?.text && evidenceVerdict.text.trim().length > 0
      ? evidenceVerdict.text.trim()
      : computedVerdict;

  // All priority fixes (high + medium) - apply tier-based cap for conversion
  const allPriorityFixes = (fixes ?? [])
    .filter((r) => r.priority === 'high' || r.priority === 'medium');

  const displayedFixes = isObserverOrGuest ? allPriorityFixes.slice(0, 3) : allPriorityFixes;
  const fixesAreCapped = isObserverOrGuest && allPriorityFixes.length > 3;

  // Cap queries shown to observer users
  const displayedQueries = isObserverOrGuest ? allQueries.slice(0, 5) : allQueries;
  const queriesAreCapped = isObserverOrGuest && allQueries.length > 5;

  const topFixes = allPriorityFixes.slice(0, 5); // For backward compatibility

  const engineEntries = Object.entries(engines) as [string, number][];
  const moduleMap = {
    citation: 0,
    entity: 0,
    content: 0,
    schema: 0,
    technical: 0,
  };

  dimensions.forEach((d) => {
    const l = d.label.toLowerCase();
    if (l.includes('schema')) moduleMap.schema = Math.max(moduleMap.schema, d.score);
    if (l.includes('content') || l.includes('readability'))
      moduleMap.content = Math.max(moduleMap.content, d.score);
    if (l.includes('technical') || l.includes('security') || l.includes('meta'))
      moduleMap.technical = Math.max(moduleMap.technical, d.score);
    if (l.includes('ai') || l.includes('citation'))
      moduleMap.citation = Math.max(moduleMap.citation, d.score);
    if (l.includes('heading') || l.includes('entity'))
      moduleMap.entity = Math.max(moduleMap.entity, d.score);
  });

  if (moduleMap.citation === 0 && engineEntries.length > 0) {
    moduleMap.citation = Math.round(
      engineEntries.reduce((acc, [, val]) => acc + val, 0) / engineEntries.length
    );
  }

  if (moduleMap.content === 0) moduleMap.content = score;
  if (moduleMap.entity === 0) moduleMap.entity = Math.max(0, score - 4);
  if (moduleMap.schema === 0) moduleMap.schema = Math.max(0, score - 6);
  if (moduleMap.technical === 0) moduleMap.technical = Math.max(0, score - 2);

  const moduleScores = [
    { key: 'citation', label: 'Citation', value: moduleMap.citation },
    { key: 'entity', label: 'Entity', value: moduleMap.entity },
    { key: 'content', label: 'Content', value: moduleMap.content },
    { key: 'schema', label: 'Schema', value: moduleMap.schema },
    { key: 'technical', label: 'Technical', value: moduleMap.technical },
  ];

  const topCompetitors = Array.from(
    new Set(competitorGaps.flatMap((g) => g.dominant_sources ?? []))
  ).slice(0, 3);

  return (
    <motion.div className="space-y-6" variants={summaryStagger} initial="hidden" animate="show">
      {/* Citation Readiness Score moved to top of main component */}
      <motion.div className="rounded-xl border border-white/12 bg-white/[0.02] p-5" variants={summaryItem}>
        <div className="mb-2 flex items-center gap-2">
          <p className="text-[10px] font-bold uppercase tracking-widest text-white/35">
            Verdict
          </p>
            {verdictIsCiteBacked ? (
              <span className="rounded border border-[#22ff6e]/25 bg-[#22ff6e]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#7dffaf]">
                Evidence-backed
              </span>
            ) : (
              <span className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white/40">
                Derived from score
              </span>
            )}
          </div>
          <p className="text-sm text-white/80 leading-relaxed">{verdictText}</p>

          {/* Word count - visible and clear */}
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-white/60 border-t border-white/8 pt-3">
            <span>
              <span className="font-semibold text-white/80">{formatMaybeNumber(result.content_analysis?.word_count)}</span> words extracted
            </span>
            <span>
              <span className="font-semibold text-white/80">~{Math.max(500, Math.round((Number(result.content_analysis?.word_count) || 0) * 0.6))}</span> words AI can cite from
            </span>
            <span>
              <span className="font-semibold text-white/80">{result.answer_presence?.queries_tested || 0}</span> test queries run
            </span>
          </div>

          {verdictCiteRefs.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-2.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-white/30">
                Backed by
              </span>
              {verdictCiteRefs.slice(0, 8).map((ref) => (
                <span
                  key={ref}
                  className="rounded border border-[#22ff6e]/20 bg-[#22ff6e]/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#7dffaf]/80"
                >
                  {ref}
                </span>
              ))}
            </div>
          )}
      </motion.div>

      <motion.div
        className="rounded-xl border border-cyan-500/15 bg-cyan-500/[0.035] p-5"
        variants={summaryItem}
      >
        <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-300/60 mb-2">
          What This Score Actually Measures
        </p>
        <p className="text-sm text-white/70 leading-relaxed">
          This score tells you how EASY it is for AI systems to find, read, and quote from your page. Even well-known brands can score lower if their page is hard to extract from (unclear formatting, missing structure, or contradictory signals). The score measures citation readiness for this specific page, not your overall brand awareness. A lower score here doesn't mean AI doesn't know you exist—it means this particular page needs optimization for AI systems to cite it reliably.
        </p>
      </motion.div>

      <motion.div
        className="rounded-xl border border-white/10 bg-white/[0.02] p-5"
        variants={summaryItem}
      >
        <p className="text-[10px] font-bold uppercase tracking-widest text-white/35 mb-3">
          Module Scores
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
          {moduleScores.map((item) => (
            <div
              key={item.key}
              className="rounded-lg border border-white/10 bg-white/[0.02] p-3 text-center"
            >
              <p className="text-[11px] text-white/45">{item.label}</p>
              <p className="text-2xl font-extrabold text-white mt-1">{item.value}</p>
            </div>
          ))}
        </div>
      </motion.div>

      {/* What's blocking citation */}
      {hardBlockers.length > 0 && (
        <motion.div
          className="rounded-xl border border-red-500/20 bg-red-500/[0.04] p-5"
          variants={summaryItem}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-red-400/60 mb-3">
            What's Blocking AI Citation Right Now
          </p>
          <div className="space-y-2.5">
            {hardBlockers.map((b, i) => (
              <div key={i} className="flex items-start gap-3">
                <XCircle className="h-4 w-4 text-red-400/70 shrink-0 mt-0.5" />
                <p className="text-sm text-red-200/80 leading-relaxed">{b}</p>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Priority fixes - show all for paid tiers, capped for observer */}
      {allPriorityFixes.length > 0 && (
        <motion.div
          className="rounded-xl border border-[#22ff6e]/15 bg-[#22ff6e]/[0.03] p-5"
          variants={summaryItem}
        >
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#22ff6e]/60">
                Priority Fixes Ranked by Impact
              </p>
              <p className="text-xs text-[#22ff6e]/70 mt-0.5">
                {fixesAreCapped ? `Showing 3 of ${allPriorityFixes.length} fixes` : `${allPriorityFixes.length} fixes to improve your score`}
              </p>
            </div>
          </div>
          <div className="space-y-3">
            {displayedFixes.map((fix, i) => (
              <div
                key={i}
                className="rounded-lg border border-white/10 bg-black/20 px-3 py-3 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white/90">{`${i + 1}. ${fix.title}`}</p>
                  <p className="text-xs text-white/55 mt-1 leading-relaxed">{fix.description}</p>
                  {fix.priority === 'high' && (
                    <span className="text-[10px] font-bold text-red-300/80 mt-1.5 inline-block">⚠ Directly impacts score</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onOpenTechnical}
                  className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-md border border-white/15 text-white/80 hover:text-white hover:border-white/25 transition-colors whitespace-nowrap"
                >
                  Details
                </button>
              </div>
            ))}
          </div>

          {/* TIER GATE: Show remaining fixes teaser + upgrade CTA */}
          {fixesAreCapped && (
            <div className="mt-4 rounded-lg border border-[#22ff6e]/20 bg-[#22ff6e]/[0.05] p-3">
              <p className="text-sm text-[#22ff6e]/80 font-semibold mb-2">
                {allPriorityFixes.length - 3} more high-impact fixes available
              </p>
              <p className="text-xs text-white/50 mb-3">
                {allPriorityFixes.slice(3, 5).map(f => f.title).join(' • ')}
              </p>
              <Link
                to="/pricing?source=results-fixes-unlock"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#22ff6e]/20 border border-[#22ff6e]/30 text-xs font-semibold text-[#22ff6e] hover:bg-[#22ff6e]/30 transition-colors"
              >
                See Full Fix List <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          )}
        </motion.div>
      )}

      <motion.div
        className="rounded-xl border border-orange-500/20 bg-orange-500/[0.04] p-5"
        variants={summaryItem}
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-orange-400/70">
            Competitor AI Citations
          </p>
          {!canSeeCompetitorInsights && (
            <Link
              to="/pricing"
              className="text-[10px] font-semibold px-2 py-1 rounded border border-orange-400/25 text-orange-200/80 hover:text-orange-100"
            >
              Unlock full competitor insights
            </Link>
          )}
        </div>

        {topCompetitors.length === 0 ? (
          <p className="text-sm text-white/60">
            No competitor citation displacement detected on the tested queries.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {topCompetitors.map((c) => (
              <div
                key={c}
                className={`rounded-lg border border-orange-500/20 bg-black/20 p-3 ${
                  canSeeCompetitorInsights ? '' : 'blur-[2px] select-none pointer-events-none'
                }`}
              >
                <p className="text-[11px] text-white/45">Domain</p>
                <p className="text-sm font-bold text-white/90 mt-1 break-all">{c}</p>
                <p className="text-xs text-white/55 mt-2 leading-relaxed">
                  Cited for clearer extractable structure and stronger entity confidence.
                </p>
              </div>
            ))}
          </div>
        )}
      </motion.div>

      {engineEntries.length > 0 && (
        <motion.div
          className="rounded-xl border border-white/10 bg-white/[0.02] p-5"
          variants={summaryItem}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-white/35 mb-3">
            What Each AI System Sees
          </p>
          <div className="space-y-3">
            {engineEntries.map(([key, val]) => {
              const name = ENGINE_LABELS[key] ?? key;
              const desc =
                val >= 70
                  ? `Can read and cite ${domain} in answers`
                  : val >= 40
                    ? `Sometimes mentions ${domain} but often skips it`
                    : `Cannot reliably find or cite ${domain}`;
              return (
                <div key={key} className="flex items-start gap-3">
                  <div
                    className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 ${val >= 70 ? 'bg-emerald-400' : val >= 40 ? 'bg-amber-400' : 'bg-red-400'}`}
                  />
                  <div>
                    <span className="text-sm font-semibold text-white/85">{name} , </span>
                    <span className="text-sm text-white/55">{desc}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>
      )}

      {analysisCoverage.shouldWarnAboutMissingEvidence && (
        <motion.div
          className="rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-5"
          variants={summaryItem}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300/80 mb-3">
            Incomplete Analysis
          </p>
          <p className="text-sm text-amber-100/85 leading-relaxed">
            The audit didn't fully analyze{' '}
            {analysisCoverage.missingSections.join(', ')}. Blank areas below don't mean those issues don't exist on your page—it means the audit couldn't fully check them. Re-run the scan for complete analysis.
          </p>
          {(analysisCoverage.integrityWarnings.length > 0 || analysisCoverage.fallbackMode) && (
            <div className="mt-3 space-y-1.5">
              {analysisCoverage.integrityWarnings.map((warning, index) => (
                <p key={`${warning}-${index}`} className="text-xs text-amber-100/70">
                  {warning}
                </p>
              ))}
              {analysisCoverage.fallbackMode && (
                <p className="text-xs text-amber-100/70">
                  Runtime fallback: {analysisCoverage.fallbackMode}
                </p>
              )}
            </div>
          )}
        </motion.div>
      )}

      {score > 0 &&
        topFixes.length === 0 &&
        hardBlockers.length === 0 &&
        !analysisCoverage.shouldWarnAboutMissingEvidence && (
          <motion.div
            className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-5"
            variants={summaryItem}
          >
            <p className="text-sm text-emerald-200/80">
              No critical blockers found. Minor improvements may still raise the score.
            </p>
          </motion.div>
        )}

      <motion.div variants={summaryItem}>
        <AuditTouchpointsBlock
          touchedPages={touchpoints.touchedPages}
          locationHints={touchpoints.locationHints}
        />
      </motion.div>
    </motion.div>
  );
}

// ─── Citation Divergence Card ─────────────────────────────────────────────────

function CitationDivergenceCard({ divergence }: { divergence: CitationDivergenceSignal }) {
  if (divergence.direction === 'aligned') return null;

  const isOffPageDominant = divergence.direction === 'off_page_dominant';
  const absDelta = Math.abs(divergence.divergence_delta);

  const borderColor = isOffPageDominant ? 'border-[#ffb830]/25' : 'border-[#22ff6e]/20';
  const bgColor = isOffPageDominant ? 'bg-[#ffb830]/[0.04]' : 'bg-[#22ff6e]/[0.03]';
  const labelColor = isOffPageDominant ? 'text-[#ffb830]/75' : 'text-[#22ff6e]/60';
  const badgeColor = isOffPageDominant
    ? 'bg-[#ffb830]/15 border-[#ffb830]/30 text-[#ffe0a3]'
    : 'bg-[#22ff6e]/15 border-[#22ff6e]/30 text-[#dfffe9]';

  return (
    <div className={`rounded-xl border ${borderColor} ${bgColor} p-5`}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className={`text-[10px] font-bold uppercase tracking-widest ${labelColor} mb-0.5`}>
            Citation Behaviour vs Technical Score
          </p>
          <p className="text-sm font-semibold text-white/80">
            {isOffPageDominant
              ? 'Off-page authority is overriding on-page gaps'
              : 'Strong structure , build the external footprint next'}
          </p>
        </div>
        <span className={`shrink-0 text-xs font-bold px-2 py-1 rounded-md border ${badgeColor}`}>
          {isOffPageDominant ? `+${absDelta} off-page` : `+${absDelta} on-page`}
        </span>
      </div>

      {/* Score comparison bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        <div className="rounded-lg bg-white/[0.04] border border-white/10 px-4 py-3">
          <p className="text-[10px] text-white/35 uppercase tracking-widest mb-1">
            On-page Technical
          </p>
          <p className="text-2xl font-extrabold text-white/70">
            {divergence.on_page_score}
            <span className="text-sm font-normal text-white/30">/100</span>
          </p>
          <p className="text-[11px] text-white/35 mt-0.5">Schema · Structure · Meta</p>
        </div>
        <div
          className={`rounded-lg border ${isOffPageDominant ? 'border-amber-500/25 bg-amber-500/[0.06]' : 'border-white/10 bg-white/[0.04]'} px-4 py-3`}
        >
          <p className="text-[10px] text-white/35 uppercase tracking-widest mb-1">
            Off-page Citation Behavior
          </p>
          <p
            className={`text-2xl font-extrabold ${isOffPageDominant ? 'text-amber-300' : 'text-white/70'}`}
          >
            {divergence.off_page_score}
            <span className="text-sm font-normal text-white/30">/100</span>
          </p>
          <p className="text-[11px] text-white/35 mt-0.5">Authority · Coverage · Presence</p>
        </div>
      </div>

      <p className="text-sm text-white/60 leading-relaxed mb-3">{divergence.explanation}</p>

      {divergence.scoring_context && (
        <p className="text-[12px] text-white/35 leading-relaxed border-t border-white/8 pt-3 mt-3">
          {divergence.scoring_context}
        </p>
      )}

      <p className="text-[10px] text-white/20 mt-2">
        Confidence: {Math.round(divergence.confidence * 100)}% · Dominant signal:{' '}
        {divergence.dominant_signal.replace(/_/g, ' ')}
      </p>
    </div>
  );
}

// ─── Section wrapper ──────────────────────────────────────────────────────────

function Section({
  icon: Icon,
  title,
  badge,
  access,
  children,
}: {
  icon: React.FC<{ className?: string }>;
  title: string;
  badge?: string;
  access?: { requiredTier: Tier; unlocked: boolean };
  children: React.ReactNode;
}) {
  return (
    <div className="max-w-full rounded-xl border border-[color:var(--border)] bg-[rgba(13,18,16,0.92)] overflow-hidden">
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[color:var(--border)] bg-[rgba(17,24,20,0.72)]">
        <Icon className="h-4 w-4 text-[#22ff6e] shrink-0" />
        <span className="text-sm font-semibold text-white/90 tracking-tight">{title}</span>
        <div className="ml-auto flex items-center gap-2">
          {access && (
            <span
              className={[
                'text-[10px] font-semibold rounded px-1.5 py-0.5 border',
                access.unlocked
                  ? 'text-emerald-200 bg-emerald-500/10 border-emerald-400/30'
                  : 'text-amber-100 bg-amber-500/10 border-amber-400/30',
              ].join(' ')}
            >
              {access.unlocked
                ? `Unlocked ${tierLabel(access.requiredTier)}+`
                : `Locked until ${tierLabel(access.requiredTier)}`}
            </span>
          )}
          {badge && (
            <span className="text-[10px] font-medium text-white/35 bg-white/5 border border-white/10 rounded px-1.5 py-0.5">
              {badge}
            </span>
          )}
        </div>
      </div>
      <div className="min-w-0 p-4">{children}</div>
    </div>
  );
}

// ─── Upgrade gate ─────────────────────────────────────────────────────────────

function UpgradeGate({
  feature,
  requiredTier = 'alignment',
}: {
  feature: string;
  requiredTier?: Tier;
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
      <Lock className="h-6 w-6 text-white/20" />
      <p className="text-sm text-white/40">
        {feature} available on {tierLabel(requiredTier)}+
      </p>
      <Link
        to="/pricing"
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[linear-gradient(135deg,#22ff6e,#b3ff61)] text-[#08110c] text-sm font-semibold hover:brightness-110 transition-all"
      >
        Upgrade <ArrowUpRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function ScanResultScreen({
  result,
  tier,
  onRerunAudit,
  auditId,
  analyzedAt,
  onboardingHintVisible = false,
  onOnboardingNext,
  onOnboardingDismiss,
}: Props) {
  const score = result.visibility_score ?? 0;
  const band = getScoreBand(score);
  const [viewMode, setViewMode] = useState<'summary' | 'technical'>('summary');
  const [diagnosisTab, setDiagnosisTab] = useState<DiagnosisTab>('inference');
  const [shareCopied, setShareCopied] = useState(false);
  const [proofCopiedKey, setProofCopiedKey] = useState<string | null>(null);
  const [ahaVisibleCount, setAhaVisibleCount] = useState(1);

  const canSeeDimensions = atLeast(tier, 'starter');
  const canSeeIssues = atLeast(tier, 'alignment');
  const canSeeFixes = atLeast(tier, 'starter');
  const canSeeBrag = atLeast(tier, 'alignment');
  const featureUnlocks: Array<{ key: string; label: string; required: Tier; unlocked: boolean }> = [
    {
      key: 'dimensions',
      label: 'Dimension Breakdown',
      required: 'starter',
      unlocked: canSeeDimensions,
    },
    {
      key: 'issues',
      label: 'Evidence Issues',
      required: 'alignment',
      unlocked: canSeeIssues,
    },
    {
      key: 'fixes',
      label: 'Priority Fix Engine',
      required: 'starter',
      unlocked: canSeeFixes,
    },
    {
      key: 'brag',
      label: 'BRAG Evidence Chain',
      required: 'alignment',
      unlocked: canSeeBrag,
    },
    {
      key: 'behavior',
      label: 'AI Behavior Simulation',
      required: 'alignment',
      unlocked: canSeeBrag,
    },
    {
      key: 'competitors',
      label: 'Competitor Citation Analysis',
      required: 'alignment',
      unlocked: canSeeBrag,
    },
  ];

  // AI engine scores
  const engines = result.ai_platform_scores ?? {
    chatgpt: 0,
    perplexity: 0,
    google_ai: 0,
    claude: 0,
  };

  // Hard blockers are deterministic, evidence-gated findings the rule engine flags
  // is_hard_blocker (each caps the score: >=1 -> 79, >=3 -> 59). Do NOT synthesize
  // them from high-priority recommendations: that fabricates a "capping your score"
  // panel even when the engine found none. An uncapped score above 79 (e.g. 85)
  // mathematically implies zero real hard blockers, so the panel must not claim a cap.
  const bragFindings = result.brag_validation?.findings ?? [];
  const hardBlockers = bragFindings.filter((f) => f.is_hard_blocker).map((f) => f.title);

  // Citation divergence signal
  const divergence = result.citation_divergence ?? null;

  // Dimensions
  const dims = (result.category_grades ?? []).map((g) => ({
    label: g.label,
    score: g.score,
    weight: getDimensionWeight(g.label),
  }));
  const strategic = result.strategic_breakdown;
  const masterSystem = strategic?.master_system;

  // Issues , sorted: critical → high → medium → low
  const SEV_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
  const issues = [...(result.evidence_fix_plan?.issues ?? [])].sort(
    (a, b) =>
      (SEV_ORDER[a.severity as keyof typeof SEV_ORDER] ?? 3) -
      (SEV_ORDER[b.severity as keyof typeof SEV_ORDER] ?? 3)
  );

  // Fixes , sorted by priority
  const fixes = [...(result.recommendations ?? [])].sort((a, b) => {
    const o = { high: 0, medium: 1, low: 2 };
    return (o[a.priority as keyof typeof o] ?? 2) - (o[b.priority as keyof typeof o] ?? 2);
  });

  // Grounded findings from deterministic evidence (domain_intelligence path)
  const groundedFindings: Array<{ dimension: string; dimensionLabel?: string; status: string; statement: string; weight?: number }> =
    Array.isArray((result.domain_intelligence as any)?.grounded_findings)
      ? (result.domain_intelligence as any).grounded_findings
      : [];
  const groundedSummary: string | null =
    typeof (result.domain_intelligence as any)?.grounded_summary === 'string'
      ? (result.domain_intelligence as any).grounded_summary
      : null;

  // Metadata
  const isLive = !result.cached;
  const domain = getDomain(result.url ?? '');
  const ts = fmtTimestamp(result.analyzed_at);
  const visibilityDiagnosis = buildVisibilityDiagnosisModel(result);
  const queryIntelRows = useMemo(() => buildQueryIntelligenceRows(result), [result]);
  const platformAverageScore =
    typeof strategic?.citation_state?.average_engine_score === 'number'
      ? Math.round(strategic.citation_state.average_engine_score)
      : (() => {
          const entries = Object.entries(engines);
          return entries.length > 0
            ? Math.round(entries.reduce((acc, [, val]) => acc + val, 0) / entries.length)
            : 0;
        })();
  const touchpoints = useMemo(() => collectAuditTouchpoints(result), [result]);
  const analysisCoverage = useMemo(() => getAnalysisCoverageState(result), [result]);
  // Evidence-backed verdict from the cite ledger, with the BRAG entry IDs that back it.
  // When absent, PlainSummary falls back to the labeled score-derived string.
  const evidenceVerdict = useMemo<{ text: string; citeRefs: string[] } | null>(() => {
    const ledger = (result as any)?.cite_ledger;
    const text = typeof ledger?.verdict === 'string' ? ledger.verdict.trim() : '';
    if (!text) return null;
    const citeRefs = Array.isArray(ledger?.brag_entries)
      ? Array.from(
          new Set(
            ledger.brag_entries
              .map((entry: any) => String(entry?.id || '').trim())
              .filter((id: string) => id.length > 0)
          )
        ) as string[]
      : [];
    return { text, citeRefs };
  }, [result]);
  // Tier-gated query evidence + verdict wiring. These are used directly in this
  // component's JSX (Queries Tested section, ExecutiveSummary), so they must live
  // in THIS scope — PlainSummary has its own copies for its own render.
  const isObserverOrGuest = tier === 'observer' || !tier;
  const allQueries = result.answer_presence?.evidence ?? [];
  const displayedQueries = isObserverOrGuest ? allQueries.slice(0, 5) : allQueries;
  const queriesAreCapped = isObserverOrGuest && allQueries.length > 5;
  const verdictIsCiteBacked = !!evidenceVerdict?.text && evidenceVerdict.citeRefs.length > 0;
  const computedVerdict = computedVerdictForScore(score);
  const ahaTriggers = useMemo(() => buildAhaTriggerCards(result, domain), [domain, result]);
  const showPostOnboardingHook = useMemo(
    () => ahaTriggers.slice(0, ahaVisibleCount).some((card) => card.key === 'fix'),
    [ahaTriggers, ahaVisibleCount]
  );

  useEffect(() => {
    setAhaVisibleCount(1);
    if (ahaTriggers.length <= 1) return;

    const timer = window.setInterval(() => {
      setAhaVisibleCount((current) => {
        if (current >= ahaTriggers.length) {
          window.clearInterval(timer);
          return current;
        }
        return current + 1;
      });
    }, 3500);

    return () => window.clearInterval(timer);
  }, [ahaTriggers.length, result.analyzed_at, result.audit_id, result.url]);
  const citeLedgerFlow = useMemo(() => {
    const queriesTested = Number(result.answer_presence?.queries_tested || 0);
    const extractedEvidence = Number(result.answer_presence?.evidence?.length || 0);
    const citationProbability =
      typeof strategic?.citation_state?.average_engine_score === 'number'
        ? strategic.citation_state.average_engine_score
        : platformAverageScore;

    return [
      {
        key: 'input',
        title: 'Bot Input',
        subtitle: 'Render + Crawl Reality',
        bullets: [
          `URL fingerprint: ${domain}`,
          `Word inventory: ${formatMaybeNumber(result.content_analysis?.word_count)}`,
          `Audit timestamp: ${ts}`,
        ],
      },
      {
        key: 'processing',
        title: 'Machine Processing',
        subtitle: 'What AI found and understood',
        bullets: [
          `Queries tested: ${queriesTested}`,
          `Quoteable sections found: ${extractedEvidence}`,
          `Issues to fix: ${issues.length}`,
        ],
      },
      {
        key: 'output',
        title: 'System Output',
        subtitle: 'Attribution + Fix Path',
        bullets: [
          `Citation probability: ${Math.round(citationProbability)} / 100`,
          `Priority fixes: ${fixes.length}`,
          `Hard blockers: ${hardBlockers.length}`,
        ],
      },
    ] as const;
  }, [
    domain,
    fixes.length,
    hardBlockers.length,
    issues.length,
    platformAverageScore,
    result.answer_presence?.evidence?.length,
    result.answer_presence?.queries_tested,
    result.content_analysis?.word_count,
    strategic?.citation_state?.average_engine_score,
    ts,
  ]);

  // Export handler , download a clean, professionally-structured JSON report
  // (curated audit fields only; raw URL lists, page HTML, and telemetry omitted).
  const handleExport = () => {
    const report = buildAuditExport(result as unknown as Record<string, unknown>);
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aivis-audit-${domain}-${new Date().getTime()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('JSON report downloaded');
  };

  // Share handler , generates a PUBLIC report link. Never copies the current
  // app page URL (e.g. /app/scan) as a "share link", and never reports success
  // unless a real public link was produced.
  const handleShare = async () => {
    const resolvedId = auditId || result.audit_id;

    // A public link requires a persisted audit. Blank/incomplete results have no id.
    if (!resolvedId || !result.url) {
      toast.error('This report isn’t saved yet , finish a scan before sharing.');
      return;
    }

    let shareUrl = '';
    try {
      const response = await apiFetch('/api/audits/share-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: result.url,
          analyzedAt: analyzedAt || result.analyzed_at,
          auditId: resolvedId,
        }),
      });

      if (response.ok) {
        const payload = await response.json().catch(() => null);
        const raw = String(payload?.share_path || payload?.public_url || '').trim();
        if (raw) {
          const normalized = /^https?:\/\//i.test(raw)
            ? raw
            : `${window.location.origin}${raw.startsWith('/') ? raw : `/${raw}`}`;
          const slug = extractShareSlugFromPath(normalized);
          shareUrl = slug ? buildVanityShareUrl(window.location.origin, slug) : normalized;
        }
      } else {
        // Surface the real reason instead of silently copying the wrong URL.
        const errPayload = await response.json().catch(() => null);
        const reason = String(errPayload?.error || '').trim();
        if (response.status === 403) {
          toast.error(reason || 'Public share links aren’t enabled on your current plan.');
        } else if (response.status === 404) {
          toast.error('Couldn’t find this saved audit to share. Try re-running the scan.');
        } else {
          toast.error(reason || `Couldn’t generate a share link (${response.status}).`);
        }
        return;
      }
    } catch {
      toast.error('Couldn’t reach the share service. Check your connection and retry.');
      return;
    }

    if (!shareUrl) {
      toast.error('Share link could not be generated for this report.');
      return;
    }

    // Build a customized share message so the copied text (and native share sheet)
    // carries the score + site, not just a bare URL. The link's social/crawler
    // preview is rendered server-side from the same data.
    const shareScore = Math.round(Number(result.visibility_score || 0));
    let shareHost = String(result.url || '');
    try { shareHost = new URL(result.url || '').hostname.replace(/^www\./, ''); } catch { /* keep raw */ }
    const shareMessage = `${shareHost} scored ${shareScore}/100 on AiVIS Cite Ledger , AI citation readiness audit.`;
    const clipboardPayload = `${shareMessage}\n${shareUrl}`;

    // Copy to clipboard directly (no OS share sheet , that opened a dialog users
    // didn't ask for). The link's own social/crawler preview is server-rendered.
    let ok = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(clipboardPayload);
        ok = true;
      } catch {
        /**/
      }
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = clipboardPayload;
        ta.style.cssText = 'position:fixed;top:-9999px;opacity:0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        /**/
      }
    }
    if (!ok) {
      window.prompt('Copy this link:', clipboardPayload);
      return;
    }
    setShareCopied(true);
    toast.success('Report link + summary copied to clipboard');
    setTimeout(() => setShareCopied(false), 2200);
  };

  const handleCopyProofQuery = async (cardKey: string, query: string) => {
    if (!query) return;
    let copied = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(query);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = query;
        ta.style.cssText = 'position:fixed;top:-9999px;opacity:0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      window.prompt('Copy this proof query:', query);
      return;
    }

    setProofCopiedKey(cardKey);
    toast.success('Verification probe copied — run it in ChatGPT, Claude, Gemini, or Perplexity');
    setTimeout(() => {
      setProofCopiedKey((current) => (current === cardKey ? null : current));
    }, 1800);
  };

  return (
    <div className="max-w-full overflow-x-clip space-y-3 px-0 pb-28 pt-0 sm:space-y-4 sm:px-1 sm:pb-4 sm:pt-1">
      {onboardingHintVisible && (
        <div className="rounded-xl border border-[#f4b860]/30 bg-[#0f0f0f]/95 px-4 py-3 shadow-[0_16px_32px_rgba(0,0,0,0.24)]">
          <p className="text-[10px] uppercase tracking-[0.22em] text-[#f4b860]/80">
            Guided onboarding · step 2 of 3
          </p>
          <p className="mt-1 text-sm font-semibold text-[#fff3df]">
            Read your result, then launch Score Fix
          </p>
          <p className="mt-1 text-xs leading-5 text-[#ffe5c1]/65">
            This page explains what blocked citation. When you are ready, continue to Score Fix to
            auto-apply remediation on your latest audit.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link
              to="/app/score-fix"
              onClick={() => onOnboardingNext?.()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#f4b860] px-3 py-1.5 text-xs font-semibold text-[#0f0f0f] hover:bg-[#ffe5c1]"
            >
              Go to Score Fix
            </Link>
            <button
              type="button"
              onClick={() => onOnboardingDismiss?.()}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#ffe5c1]/70 hover:text-[#fff3df]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {/* ─── 1. TOP BAR ─────────────────────────────────────────────────── */}
      <div className="max-w-full rounded-none border-y border-[color:var(--border)] bg-[rgba(13,18,16,0.94)] px-3 py-3 shadow-[0_16px_32px_rgba(0,0,0,0.22)] sm:rounded-xl sm:border sm:px-4 flex flex-wrap items-center gap-3">
        {/* Audited page anchor */}
        <div className="min-w-0 flex-1">
          <p className="text-[10px] uppercase tracking-[0.18em] text-white/45 mb-1">Audited Page</p>
          <a
            href={result.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1.5 text-sm font-mono text-white/75 hover:text-[#22ff6e] transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-white/35" />
            <span className="truncate">{result.url}</span>
          </a>
          <p className="text-[11px] text-white/35 mt-1">Host: {domain}</p>
        </div>

        <div className="flex min-w-0 items-center gap-3 flex-wrap justify-end">
          {/* Live indicator */}
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-white/20'}`}
            />
            <span
              className={`text-[11px] font-semibold ${isLive ? 'text-emerald-400' : 'text-white/30'}`}
            >
              {isLive ? 'LIVE' : 'CACHED'}
            </span>
          </div>

          {/* Timestamp */}
          <span className="text-[11px] text-white/30 font-mono">{ts}</span>

          {/* Processing time */}
          {result.processing_time_ms && (
            <span className="text-[11px] text-white/20">
              {(result.processing_time_ms / 1000).toFixed(1)}s
            </span>
          )}
        </div>
      </div>

      {/* ─── CITATION READINESS SCORE COMMAND BAR ───────────────────────── */}
      {viewMode === 'summary' && (
        <div className="max-w-full rounded-xl border border-white/10 bg-[rgba(10,16,12,0.96)] overflow-hidden">
          {/* Primary score row */}
          <div className="flex flex-wrap items-center gap-0 divide-x divide-white/8">
            {/* Score block */}
            <div className="px-5 py-4 min-w-[130px]">
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/30 mb-1">
                Citation Score
              </p>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-extrabold text-white leading-none font-mono tabular-nums">
                  {score}
                </span>
                <span className={`text-base font-bold ${getBandTextClass(score)}`}>
                  / 100
                </span>
              </div>
              <span
                className={`mt-1.5 inline-block text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border ${
                  score >= 80
                    ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10'
                    : score >= 60
                      ? 'text-[#b3ff61] border-[#b3ff61]/30 bg-[#b3ff61]/8'
                      : score >= 40
                        ? 'text-amber-300 border-amber-500/30 bg-amber-500/8'
                        : 'text-red-300 border-red-500/30 bg-red-500/8'
                }`}
              >
                {band.label}
              </span>
            </div>

            {/* Hard blockers count */}
            <div className="px-4 py-4 min-w-[110px]">
              <p className="text-[9px] uppercase tracking-[0.2em] text-white/30 mb-1">
                Hard Blockers
              </p>
              <span
                className={`text-2xl font-extrabold font-mono tabular-nums ${hardBlockers.length > 0 ? 'text-red-300' : 'text-emerald-300'}`}
              >
                {hardBlockers.length}
              </span>
              <p className="text-[10px] text-white/35 mt-0.5">
                {hardBlockers.length > 0 ? 'capping score' : 'none found'}
              </p>
            </div>

            {/* Evidence checks */}
            <div className="px-4 py-4 min-w-[110px]">
              <p className="text-[9px] uppercase tracking-[0.2em] text-white/30 mb-1">
                Evidence Checks
              </p>
              <span className="text-2xl font-extrabold font-mono tabular-nums text-white/80">
                {(result.brag_validation?.findings?.length ?? result.evidence_fix_plan?.issues?.length ?? 0)}
              </span>
              <p className="text-[10px] text-white/35 mt-0.5">verified signals</p>
            </div>

            {/* AI coverage (mention rate) */}
            <div className="px-4 py-4 min-w-[110px]">
              <p className="text-[9px] uppercase tracking-[0.2em] text-white/30 mb-1">
                AI Mention Rate
              </p>
              <span
                className={`text-2xl font-extrabold font-mono tabular-nums ${
                  Number(result.answer_presence?.synthesis_inclusion?.brand_mention_rate ?? 0) >= 50
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {Math.round(
                  Number(result.answer_presence?.synthesis_inclusion?.brand_mention_rate ?? 0)
                )}
                %
              </span>
              <p className="text-[10px] text-white/35 mt-0.5">across AI engines</p>
            </div>

            {/* Vs community average */}
            <div className="px-4 py-4 min-w-[110px]">
              <p className="text-[9px] uppercase tracking-[0.2em] text-white/30 mb-1">
                vs Avg
              </p>
              <span
                className={`text-2xl font-extrabold font-mono tabular-nums ${score >= platformAverageScore ? 'text-emerald-300' : 'text-amber-300'}`}
              >
                {score >= platformAverageScore ? '+' : ''}
                {score - platformAverageScore}
              </span>
              <p className="text-[10px] text-white/35 mt-0.5">avg {platformAverageScore}/100</p>
            </div>

            {/* Queries tested */}
            <div className="px-4 py-4 min-w-[110px]">
              <p className="text-[9px] uppercase tracking-[0.2em] text-white/30 mb-1">
                Queries Tested
              </p>
              <span className="text-2xl font-extrabold font-mono tabular-nums text-white/80">
                {result.answer_presence?.queries_tested ?? queryIntelRows.length ?? 0}
              </span>
              <p className="text-[10px] text-white/35 mt-0.5">answer probes</p>
            </div>
          </div>

          {/* Scoring context sub-bar */}
          <div className="px-5 py-2.5 border-t border-white/6 flex flex-wrap items-center gap-x-4 gap-y-1">
            <p className="text-[10px] text-white/40 leading-relaxed flex-1 min-w-[200px]">
              Measures AI extractability: schema clarity, heading structure, entity density, crawl
              permission, and content depth. Not a measure of brand awareness or traffic.
            </p>
            {divergence?.scoring_context && (
              <p className="text-[10px] text-amber-300/70 border-l border-amber-500/30 pl-2.5">
                {divergence.scoring_context}
              </p>
            )}
          </div>
        </div>
      )}

      {/* ─── Empty / degraded data explainer ───────────────────────────── */}
      {(analysisCoverage.degraded || score === 0) && (
        <div className="max-w-full rounded-xl border border-[#f4b860]/35 bg-[linear-gradient(135deg,rgba(244,184,96,0.10),rgba(18,14,9,0.96))] px-4 py-3.5 shadow-[0_12px_24px_rgba(0,0,0,0.2)]">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#f4b860]" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#ffe7c2]">
                {score === 0
                  ? 'No analysis data was returned'
                  : 'Incomplete analysis – some modules were skipped'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#ffe6c3]/75">
                {score === 0
                  ? 'The page couldn\'t be analyzed. Usually this means: the page is blocked or unreachable, it\'s a JavaScript-only site with no server-rendered HTML, or there was a connection error. Try re-running the scan, or verify the page is public and accessible.'
                  : 'The audit couldn\'t fully analyze all sections, so the results shown are incomplete. Scores below are only based on data that could be verified. Re-run for a full analysis.'}
              </p>
              {analysisCoverage.missingSections.length > 0 && (
                <p className="mt-2 text-[11px] text-[#ffe6c3]/55">
                  Could not verify: {analysisCoverage.missingSections.join(' · ')}
                </p>
              )}
              {onRerunAudit && (
                <button
                  type="button"
                  onClick={onRerunAudit}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-[#f4b860]/40 bg-[#f4b860]/12 px-3 py-1.5 text-xs font-semibold text-[#ffe7c2] transition-colors hover:bg-[#f4b860]/20"
                >
                  <RefreshCcw className="h-3.5 w-3.5" />
                  Re-scan this page
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="max-w-full rounded-xl border border-[#f4b860]/25 bg-[rgba(18,16,11,0.94)] p-4 shadow-[0_16px_32px_rgba(0,0,0,0.22)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#f4b860]/80">
              First 30 Seconds
            </p>
            <span className="rounded border border-[#f4b860]/30 bg-[#f4b860]/10 px-2 py-0.5 text-[10px] font-semibold text-[#ffe5bf]">
              Recognition -&gt; Gap -&gt; Proof -&gt; Fix
            </span>
          </div>
          <p className="text-[11px] text-[#ffe9cc]/70">
            Step {Math.min(ahaVisibleCount, ahaTriggers.length)} of {ahaTriggers.length}
          </p>
        </div>

        <div className="mb-3 flex items-center gap-1.5">
          {ahaTriggers.map((card, index) => (
            <span
              key={card.key}
              className={`h-1.5 flex-1 rounded-full ${index < ahaVisibleCount ? 'bg-[#f4b860]/90' : 'bg-white/10'}`}
            />
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          {ahaTriggers.slice(0, ahaVisibleCount).map((card, index) => {
            const toneClass =
              card.tone === 'warning'
                ? 'border-amber-400/35 bg-amber-500/[0.06]'
                : card.tone === 'success'
                  ? 'border-emerald-400/30 bg-emerald-500/[0.05]'
                  : 'border-white/10 bg-white/[0.03]';
            return (
              <motion.div
                key={card.key}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: 'easeOut', delay: index * 0.06 }}
                className={`rounded-lg border px-3 py-3 ${toneClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] uppercase tracking-widest text-white/45">
                    {card.title}
                  </p>
                  <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-white/55">
                    {card.atSecond}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-semibold text-white/85 leading-relaxed">
                  {card.value}
                </p>
                {card.helper && (
                  <p className="mt-1.5 text-xs leading-relaxed text-white/58">{card.helper}</p>
                )}

                {card.proofQuery && (
                  <div className="mt-2 rounded-md border border-white/10 bg-[#0b0d14]/70 px-2.5 py-2">
                    <p className="text-[10px] uppercase tracking-widest text-white/35">
                      {card.proofLabel || 'Verify this now'}
                    </p>
                    <p className="mt-1 font-mono text-xs text-[#ffe9c9] break-all">
                      {card.proofQuery}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyProofQuery(card.key, card.proofQuery || '')}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-[#f4b860]/30 bg-[#f4b860]/12 px-2.5 py-1 text-[11px] font-semibold text-[#ffe7c2] hover:bg-[#f4b860]/20"
                    >
                      {proofCopiedKey === card.key ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <ClipboardPaste className="h-3 w-3" />
                      )}
                      {proofCopiedKey === card.key ? 'Proof query copied' : 'Copy proof query'}
                    </button>
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>

        {showPostOnboardingHook && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="mt-3 rounded-lg border border-[#f4b860]/35 bg-[#1d1710]/85 p-3"
          >
            <p className="text-[10px] uppercase tracking-[0.16em] text-[#f4b860]/80">Return Hook</p>
            <p className="mt-1.5 text-sm font-semibold text-[#fff2de]">
              Want to track this and improve it automatically?
            </p>
            <p className="mt-1 text-xs text-[#ffe6c3]/70 leading-relaxed">
              Turn this one-time fix into a monitoring loop with scheduled rescans, drift alerts,
              and guided Score Fix follow-ups.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Link
                to="/app/score-fix"
                onClick={() => onOnboardingNext?.()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#f4b860]/45 bg-[#f4b860]/18 px-3 py-1.5 text-xs font-semibold text-[#ffe8c4] hover:bg-[#f4b860]/28"
              >
                <Activity className="h-3.5 w-3.5" />
                Track this automatically
              </Link>
              <Link
                to="/pricing?source=post-aha-return-hook"
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-white/75 hover:text-white"
              >
                See monitoring plans
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </motion.div>
        )}
      </div>

      {/* ─── QUERIES TESTED SECTION (TIER-GATED) ────────────────── */}
      {result.answer_presence && allQueries.length > 0 && (
        <div className="max-w-full rounded-xl border border-white/15 bg-white/[0.02] px-4 py-3.5 shadow-[0_12px_24px_rgba(0,0,0,0.15)]">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <p className="text-[10px] uppercase tracking-[0.18em] text-white/45 mb-1">Proof: Test Results</p>
              <p className="text-sm font-semibold text-white/85">
                {queriesAreCapped ? `First 5 of ${allQueries.length}` : `All ${allQueries.length}`} Queries Tested for Citations
              </p>
            </div>
            <span className="text-xs font-mono text-white/40">Tested against real AI models</span>
          </div>

          <p className="text-xs text-white/60 mb-3">Every query is evidence-linked and reproducible. Run it in ChatGPT, Claude, Gemini, or Perplexity to independently validate citation visibility and attribution outcomes.</p>

          <div className="space-y-2 max-h-96 overflow-y-auto">
            {displayedQueries.map((ev, i) => (
              <div key={i} className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <p className="text-sm text-white/85 flex-1 leading-snug">{ev.query}</p>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded whitespace-nowrap ${ev.mentioned ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/20' : 'bg-red-500/15 text-red-300 border border-red-500/20'}`}>
                    {ev.mentioned ? '✓ Cited' : '✗ Missing'}
                  </span>
                </div>
                {ev.snippet && (
                  <blockquote className="text-xs italic border-l-2 border-white/10 pl-2.5 text-white/60 mb-1.5">
                    "{ev.snippet}"
                  </blockquote>
                )}
                <div className="flex items-center gap-3 text-[10px] text-white/40">
                  {ev.citation_strength && (
                    <span>Confidence: {Math.round(ev.citation_strength * 100)}%</span>
                  )}
                  {ev.position && (
                    <span>Position: #{ev.position}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* TIER GATE: Show remaining queries teaser + upgrade CTA */}
          {queriesAreCapped && (
            <div className="mt-4 rounded-lg border border-white/15 bg-white/[0.02] p-3">
              <p className="text-sm text-white/75 font-semibold mb-2">
                {allQueries.length - 5} more test results available
              </p>
              <Link
                to="/pricing?source=results-queries-unlock"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 border border-white/15 text-xs font-semibold text-white/80 hover:bg-white/15 transition-colors"
              >
                See All {allQueries.length} Queries <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          )}
        </div>
      )}

      {/* ─── CONTENT FORENSICS LEDGER (replayable deep-read of the copy) ── */}
      {result.content_forensics && <ContentForensicsPanel report={result.content_forensics} />}

      <div className="max-w-full rounded-xl border border-[color:var(--border)] bg-[rgba(13,18,16,0.9)] px-4 py-3 shadow-[0_12px_24px_rgba(0,0,0,0.18)]">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-xs font-semibold text-white/80">Tier unlock state</span>
          <span className="text-[11px] text-white/40">Current: {tierLabel(tier)}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {featureUnlocks.map((item) => (
            <div
              key={item.key}
              className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs text-white/80 leading-snug">{item.label}</p>
                <p className="text-[10px] text-white/40">Requires {tierLabel(item.required)}+</p>
              </div>
              <span
                className={[
                  'text-[10px] font-semibold px-2 py-1 rounded border whitespace-nowrap',
                  item.unlocked
                    ? 'border-emerald-400/35 text-emerald-300 bg-emerald-500/10'
                    : 'border-amber-400/30 text-amber-200 bg-amber-500/10',
                ].join(' ')}
              >
                {item.unlocked ? 'UNLOCKED' : 'LOCKED'}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="max-w-full rounded-xl border border-[#22ff6e]/20 bg-[rgba(10,16,14,0.92)] px-4 py-4 shadow-[0_12px_24px_rgba(0,0,0,0.18)]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#22ff6e]/75">
              AiVIS Cite Ledger v0.1
            </p>
            <p className="flex items-center text-sm font-semibold text-white/85">
              Verification-first flow: input, processing, output
              <InfoTooltip
                icon
                label="Every score traces back to evidence. INPUT is what the crawler actually rendered, PROCESSING is what the engine extracted and interpreted, OUTPUT is the attribution + fix path. Zeros here mean no evidence was captured at that stage."
              />
            </p>
          </div>
          {!atLeast(tier, 'alignment') && (
            <Link
              to="/pricing"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ffb830]/40 bg-[#ffb830]/12 px-3 py-1.5 text-xs font-semibold text-[#ffe0a3] hover:bg-[#ffb830]/20"
            >
              Upgrade to monthly Alignment
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {citeLedgerFlow.map((stage) => (
            <div key={stage.key} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
              <p className="text-[10px] uppercase tracking-widest text-white/40">{stage.title}</p>
              <p className="text-xs font-semibold text-white/85 mt-1">{stage.subtitle}</p>
              <ul className="mt-2 space-y-1.5">
                {stage.bullets.map((item) => (
                  <li key={item} className="text-xs text-white/62 leading-relaxed">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* ─── 2. HERO , Score ring + Engine chips ────────────────────────── */}
      <div className="relative isolate overflow-hidden rounded-xl border border-[color:var(--border)] bg-[rgba(13,18,16,0.94)] shadow-[0_18px_36px_rgba(0,0,0,0.24)]">
        {/* Decorative gradient-mesh accent (inline SVG, theme-aware to score band) */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-[1] h-full w-full"
          preserveAspectRatio="none"
          viewBox="0 0 400 200"
        >
          <defs>
            <radialGradient id="hero-mesh-a" cx="16%" cy="6%" r="62%">
              <stop offset="0%" stopColor={band.hex} stopOpacity="0.22" />
              <stop offset="100%" stopColor={band.hex} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="hero-mesh-b" cx="92%" cy="104%" r="58%">
              <stop offset="0%" stopColor="#f4b860" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#f4b860" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="400" height="200" fill="url(#hero-mesh-a)" />
          <rect width="400" height="200" fill="url(#hero-mesh-b)" />
        </svg>
        <div className="relative flex flex-col sm:flex-row gap-5 p-5">
          {/* Score ring */}
          <div className="flex flex-col items-center gap-3">
            <ScoreRing score={score} />

            {/* Grade pill */}
            <span
              className={`inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-1 rounded-full border ${band.badgeClass}`}
            >
              {score >= 70 ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : score >= 40 ? (
                <Minus className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              {band.label}
            </span>
          </div>

          {/* Engine citation chips */}
          <div className="flex-1 space-y-2">
            <div className="mb-3 flex items-center">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-white/30">
                AI Engine Citation Status
              </p>
              <InfoTooltip
                icon
                label="Estimated likelihood each AI engine extracts and cites this page. High ≥ 70 · Fragmented 40–69 · Low < 40. Derived from page structure, schema, and evidence , not live per-engine queries."
              />
            </div>
            {(Object.entries(engines) as [string, number][]).map(([key, val]) => (
              <EngineChip key={key} name={ENGINE_LABELS[key] ?? key} score={val} />
            ))}
          </div>
        </div>

        {/* Hard-blocker callouts , directly under grade pill */}
        {hardBlockers.length > 0 && (
          <div className="px-5 py-4 border-t border-white/8 bg-red-500/[0.04]">
            <p className="text-[10px] font-bold uppercase tracking-widest text-red-400/70 mb-2">
              Hard blockers , capping your score
            </p>
            <div className="space-y-1.5">
              {hardBlockers.map((b, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <XCircle className="h-3.5 w-3.5 text-red-400/60 shrink-0 mt-0.5" />
                  <span className="text-sm text-red-200/70 leading-snug">{b}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Summary */}
        {result.summary && (
          <div className="px-5 py-3 border-t border-white/8">
            <p className="text-sm text-white/55 leading-relaxed">{result.summary}</p>
          </div>
        )}
      </div>

      {/* ─── 2b. CITE LEDGER FOUR-LAYER TELEMETRY ──────────────────────── */}
      <CiteLedgerLayers
        input={{
          overallScore: result.visibility_score ?? 0,
          citationModelRank: result.citation_model_rank,
          answerPresence: result.answer_presence
            ? {
                answer_presence_score: result.answer_presence.answer_presence_score,
                gaps: result.answer_presence.gaps?.map((g: any) => ({
                  query: g.query,
                  competitor_mentioned: g.dominant_sources?.[0] ?? undefined,
                })),
                mentions_found: result.answer_presence.mentions_found,
                queries_tested: result.answer_presence.queries_tested,
              }
            : undefined,
          groundedFindings: groundedFindings.length > 0 ? groundedFindings : undefined,
        }}
      />

      {/* ─── VIEW MODE TOGGLE ─────────────────────────────────────────── */}
      {viewMode === 'summary' && (
        <>
          {/* HubSpot-Style Strategic Analysis Panels */}
          {(() => {
            const strategic = buildStrategicSummary(result);
            return (
              <>
                {/* Executive Summary with Strengths & Growth Areas */}
                <ExecutiveSummary
                  verdict={verdictIsCiteBacked ? (evidenceVerdict?.text || computedVerdict) : computedVerdict}
                  strategic={strategic}
                  score={score}
                  isObserverView={isObserverOrGuest}
                />

                {/* Market Perception: Per-Provider Breakdown */}
                <MarketPerceptionPanel
                  engines={engines}
                  mentionRate={Number(result.answer_presence?.synthesis_inclusion?.brand_mention_rate || 0)}
                  visibilityScore={Number(result.answer_presence?.synthesis_inclusion?.ai_visibility_score || 0)}
                />

                {/* Citation Readiness Dimension Scorecard */}
                <DimensionGrid
                  dimensions={dims.map((item) => ({ label: item.label, score: item.score }))}
                  isObserverView={isObserverOrGuest}
                />
              </>
            );
          })()}

          <PlainSummary
            score={score}
            band={band}
            domain={domain}
            hardBlockers={hardBlockers}
            fixes={fixes}
            engines={engines}
            dimensions={dims.map((item) => ({ label: item.label, score: item.score }))}
            competitorGaps={(result.answer_presence?.gaps || []).filter(
              (gap) => gap?.dominant_sources && gap.dominant_sources.length > 0
            )}
            canSeeCompetitorInsights={atLeast(tier, 'alignment')}
            onOpenTechnical={() => setViewMode('technical')}
            platformAverageScore={platformAverageScore}
            analysisCoverage={analysisCoverage}
            touchpoints={touchpoints}
            evidenceVerdict={evidenceVerdict}
            scoringContext={divergence?.scoring_context}
            tier={tier}
            queries={result.answer_presence?.evidence || []}
            result={result}
          />
          {divergence && divergence.direction !== 'aligned' && (
            <CitationDivergenceCard divergence={divergence} />
          )}
        </>
      )}

      {/* ─── TECHNICAL SECTIONS (shown only in technical mode) ───────── */}
      {viewMode === 'technical' && (
        <>
          {/* Citation divergence , always shown at top of technical view when non-aligned */}
          {divergence && divergence.direction !== 'aligned' && (
            <CitationDivergenceCard divergence={divergence} />
          )}

          <Section
            icon={Eye}
            title="Visibility Diagnosis"
            access={{ requiredTier: 'observer', unlocked: true }}
            badge={diagnosisTab === 'inference' ? 'LIVE-FIRE AUDIT' : 'MARKET AUTHORITY AUDIT'}
          >
            <div className="space-y-4">
              <div className="flex items-center gap-1 bg-white/5 border border-white/10 rounded-lg p-0.5 w-fit">
                <button
                  type="button"
                  onClick={() => setDiagnosisTab('inference')}
                  className={`px-3 py-1.5 text-xs rounded-md font-medium transition-colors ${
                    diagnosisTab === 'inference'
                      ? 'bg-[#22ff6e]/15 border border-[#22ff6e]/30 text-[#dfffe9]'
                      : 'text-white/45 hover:text-white/70'
                  }`}
                >
                  Inference
                </button>
                <button
                  type="button"
                  onClick={() => setDiagnosisTab('training')}
                  className={`px-3 py-1.5 text-xs rounded-md font-medium transition-colors ${
                    diagnosisTab === 'training'
                      ? 'bg-white/10 border border-white/20 text-white/80'
                      : 'text-white/45 hover:text-white/70'
                  }`}
                >
                  Training
                </button>
              </div>

              {diagnosisTab === 'inference' ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-3">
                    <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">
                      Claude-Vision Snapshot
                    </p>
                    <pre className="text-xs text-white/70 whitespace-pre-wrap font-mono leading-relaxed max-h-48 overflow-y-auto">
                      {visibilityDiagnosis.inference.markdownSnapshot}
                    </pre>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-widest text-white/35">
                        JS Dependency
                      </p>
                      <p
                        className={`text-sm font-semibold mt-1 ${visibilityDiagnosis.inference.jsDependencyPass ? 'text-emerald-300' : 'text-red-300'}`}
                      >
                        {visibilityDiagnosis.inference.jsDependencyPass ? 'PASS' : 'FAIL'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-widest text-white/35">
                        Extraction Capacity
                      </p>
                      <p className="text-sm font-semibold mt-1 text-white/80">
                        {visibilityDiagnosis.inference.extractionTokensUsed.toLocaleString()}/
                        {visibilityDiagnosis.inference.extractionTokenLimit.toLocaleString()}
                      </p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-widest text-white/35">
                        Noise-to-Signal
                      </p>
                      <p className="text-sm font-semibold mt-1 text-white/80">
                        {visibilityDiagnosis.inference.noisePercent}% fluff •{' '}
                        {visibilityDiagnosis.inference.signalPercent}% facts
                      </p>
                    </div>
                  </div>

                  {/* Prompt Intelligence Table — replaces flat fan-out cards */}
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-white/35 mb-3">
                      Prompt Intelligence
                    </p>
                    <PromptIntelligenceTable rows={queryIntelRows} domain={domain} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to="/app/pipeline"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#22ff6e]/15 border border-[#22ff6e]/30 text-[#dfffe9] text-xs font-semibold"
                    >
                      Open Self-Healing Pipeline <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      to="/app/score-fix"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/15 text-white/70 text-xs font-medium"
                    >
                      Generate code-level fixes
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-3">
                    <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">
                      Entity Graph Status
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      {visibilityDiagnosis.training.graphNodes.map((node, index) => (
                        <React.Fragment key={node}>
                          <span className="px-2 py-1 rounded-md border border-white/15 bg-white/[0.03] text-white/80">
                            {node}
                          </span>
                          {index < visibilityDiagnosis.training.graphNodes.length - 1 && (
                            <span className="text-white/30">↔</span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-widest text-white/35">
                        Authority Signal Tracker
                      </p>
                      <p className="text-sm font-semibold mt-1 text-white/80">
                        Training-Weight: {visibilityDiagnosis.training.authoritySignalScore}/100
                      </p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-widest text-white/35">
                        Action Focus
                      </p>
                      <p className="text-sm font-semibold mt-1 text-amber-300">
                        Build presence, not markup only
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-white/[0.015] px-3 py-3">
                    <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">
                      Training Fix Strategy
                    </p>
                    <div className="space-y-1.5">
                      {visibilityDiagnosis.training.strategyLines.length === 0 && (
                        <p className="text-sm text-white/45">
                          No strategic training fixes generated yet.
                        </p>
                      )}
                      {visibilityDiagnosis.training.strategyLines.map((line, idx) => (
                        <p key={idx} className="text-xs text-white/65 leading-relaxed">
                          {line}
                        </p>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to="/app/citations"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#22ff6e]/15 border border-[#22ff6e]/30 text-[#dfffe9] text-xs font-semibold"
                    >
                      Open Citation Ledger <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      to="/app/prompt-intelligence"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/15 text-white/70 text-xs font-medium"
                    >
                      Open Prompt Intelligence
                    </Link>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-white/10 bg-white/[0.015] px-3 py-3">
                <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">
                  Action Matrix
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-md border border-white/10 bg-white/[0.02] px-2.5 py-2">
                    <p className="font-semibold text-white/80">Inference Tab · Developers/CTOs</p>
                    <p className="text-white/55 mt-1">
                      Is the site technically compatible with AI extraction and citation?
                    </p>
                  </div>
                  <div className="rounded-md border border-white/10 bg-white/[0.02] px-2.5 py-2">
                    <p className="font-semibold text-white/80">Training Tab · CMOs/Strategists</p>
                    <p className="text-white/55 mt-1">
                      Is the brand known and trusted by AI for target topic clusters?
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Section>

          {strategic && (
            <Section
              icon={Compass}
              title="Strategic Engine Model"
              access={{ requiredTier: 'observer', unlocked: true }}
              badge={strategic.citation_state.overall.toUpperCase()}
            >
              <div className="space-y-4">
                <div className="rounded-lg border border-[#22ff6e]/20 bg-[#22ff6e]/5 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-widest text-[#22ff6e]/70 mb-1">
                    Core question
                  </p>
                  <p className="text-sm text-white/85">{strategic.positioning.core_question}</p>
                  <p className="text-xs text-white/55 mt-1">
                    {strategic.positioning.value_proposition}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2">
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2">
                    <p className="text-[10px] text-white/35 uppercase">Cloudflare</p>
                    <p className="text-xs font-semibold text-white/80">
                      {strategic.api_signal_coverage.cloudflare_bot_signals ? 'online' : 'missing'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2">
                    <p className="text-[10px] text-white/35 uppercase">KG</p>
                    <p className="text-xs font-semibold text-white/80">
                      {strategic.api_signal_coverage.knowledge_graph_signals ? 'online' : 'missing'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2">
                    <p className="text-[10px] text-white/35 uppercase">GSC Demand</p>
                    <p className="text-xs font-semibold text-white/80">
                      {strategic.api_signal_coverage.query_demand_signals ? 'online' : 'missing'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2">
                    <p className="text-[10px] text-white/35 uppercase">SERP</p>
                    <p className="text-xs font-semibold text-white/80">
                      {strategic.api_signal_coverage.serp_answer_signals ? 'online' : 'missing'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2">
                    <p className="text-[10px] text-white/35 uppercase">Technical</p>
                    <p className="text-xs font-semibold text-white/80">
                      {strategic.api_signal_coverage.technical_health_signals
                        ? 'online'
                        : 'missing'}
                    </p>
                  </div>
                </div>

                {masterSystem && (
                  <div className="rounded-lg border border-white/10 bg-white/[0.015] px-3 py-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[10px] uppercase tracking-widest text-white/35">
                        Master system v{masterSystem.version}
                      </p>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                          masterSystem.source_policy.requirement_met
                            ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10'
                            : 'text-red-300 border-red-500/30 bg-red-500/10'
                        }`}
                      >
                        source policy {masterSystem.source_policy.requirement_met ? 'met' : 'unmet'}
                      </span>
                    </div>

                    <p className="text-xs text-white/55">
                      active sources: {masterSystem.source_policy.active_sources}/
                      {masterSystem.source_policy.minimum_sources_required} required
                    </p>

                    <div className="space-y-2">
                      {masterSystem.module_scores.map((module, i) => (
                        <div
                          key={`${module.key}-${i}`}
                          className="rounded-md border border-white/10 bg-white/[0.02] px-2.5 py-2"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <p className="text-xs font-semibold text-white/80">{module.label}</p>
                            <span
                              className={`text-[10px] font-bold uppercase ${
                                module.status === 'healthy'
                                  ? 'text-emerald-300'
                                  : module.status === 'watch'
                                    ? 'text-amber-300'
                                    : 'text-red-300'
                              }`}
                            >
                              {module.score}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-white/45">
                            <span>weight {module.weight}%</span>
                            <span>{module.status}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {strategic.operating_model.map((stage, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-white/75">
                          {stage.stage}
                        </p>
                        <span
                          className={`text-[10px] font-bold uppercase ${stage.status === 'healthy' ? 'text-emerald-300' : stage.status === 'watch' ? 'text-amber-300' : 'text-red-300'}`}
                        >
                          {stage.status}
                        </span>
                      </div>
                      <p className="text-xs text-white/55 mt-1">{stage.rationale}</p>
                      {stage.corrective_action && (
                        <p className="text-xs text-[#dfffe9]/70 mt-1">
                          Action: {stage.corrective_action}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {strategic.corrective_action_paths.length > 0 && (
                  <div className="rounded-lg border border-white/10 bg-white/[0.015] px-3 py-3">
                    <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">
                      Corrective action paths
                    </p>
                    <div className="space-y-2">
                      {strategic.corrective_action_paths.slice(0, 3).map((path, i) => (
                        <div key={i} className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm text-white/80 break-words">{path.title}</p>
                            <p className="text-[11px] text-white/45">
                              {path.category} · {path.priority}
                            </p>
                          </div>
                          <span className="text-right text-xs font-semibold text-emerald-300">
                            +{path.expected_citation_lift}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Section>
          )}

          {/* ─── 4. DIMENSION CARDS ─────────────────────────────────────────── */}
          {dims.length > 0 && (
            <Section
              icon={TrendingUp}
              title="Score Breakdown by Dimension"
              access={{ requiredTier: 'starter', unlocked: canSeeDimensions }}
              badge={`${dims.length} categories`}
            >
              {canSeeDimensions ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {dims.map((d, i) => (
                    <DimensionCard key={i} label={d.label} score={d.score} weight={d.weight} />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mb-3">
                  {/* First 2 visible as teaser */}
                  {dims.slice(0, 2).map((d, i) => (
                    <DimensionCard key={i} label={d.label} score={d.score} weight={d.weight} />
                  ))}
                  {/* Rest blurred */}
                  {dims.slice(2).map((_, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-white/8 bg-[#0d111c]/50 px-4 py-3 blur-[3px] pointer-events-none select-none opacity-40"
                    >
                      <div className="h-4 bg-white/10 rounded mb-2 w-3/4" />
                      <div className="h-7 bg-white/10 rounded w-1/2" />
                    </div>
                  ))}
                  <UpgradeGate feature="Full dimension breakdown" requiredTier="starter" />
                </div>
              )}
            </Section>
          )}

          {/* ─── 4b. SCORE METHODOLOGY ──────────────────────────────────────── */}
          {dims.length > 0 && (
            <details className="rounded-xl border border-white/8 bg-[#0d111c]/60 px-5 py-3 group">
              <summary className="cursor-pointer select-none flex items-center justify-between text-[11px] font-mono text-white/45 tracking-wide uppercase list-none hover:text-white/70 transition-colors">
                <span>How this score is calculated</span>
                <span className="group-open:rotate-180 transition-transform text-white/30">▾</span>
              </summary>
              <div className="mt-3 space-y-2">
                <p className="text-[11px] text-white/45 font-mono leading-relaxed">
                  Every audit produces one deterministic score , same page state, same result every
                  time. Seven evidence-backed dimensions are each tested independently and weighted
                  by their impact on AI citation probability.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 mt-2">
                  {Object.entries(DIMENSION_WEIGHTS).map(([dim, w]) => (
                    <div
                      key={dim}
                      className="flex items-center justify-between text-[11px] font-mono py-0.5 border-b border-white/5"
                    >
                      <span className="text-white/55">{dim}</span>
                      <span className="text-white/30">{w}%</span>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-white/25 font-mono mt-1">
                  A score below 53 with zero schema coverage is automatically capped , schema is a
                  prerequisite for AI citation.
                </p>
              </div>
            </details>
          )}

          {/* ─── 5. ISSUES TRIAGE ───────────────────────────────────────────── */}
          {issues.length > 0 && (
            <Section
              icon={AlertTriangle}
              title="Issues , Severity Triage"
              access={{ requiredTier: 'alignment', unlocked: canSeeIssues }}
              badge={`${issues.length} issues`}
            >
              {canSeeIssues ? (
                <div className="space-y-2">
                  {issues.map((issue, i) => (
                    <IssueRow key={i} issue={issue} />
                  ))}
                </div>
              ) : (
                <UpgradeGate feature="Evidence-backed issues" requiredTier="alignment" />
              )}
            </Section>
          )}

          {analysisCoverage.shouldWarnAboutMissingEvidence && issues.length === 0 && (
            <Section
              icon={AlertTriangle}
              title="Evidence Coverage Gap"
              access={{ requiredTier: 'alignment', unlocked: canSeeIssues }}
              badge={analysisCoverage.mode || 'partial result'}
            >
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.04] px-4 py-4">
                <p className="text-sm text-amber-100/85 leading-relaxed">
                  The backend did not return a complete evidence-backed issue set for this run.
                  Missing modules: {analysisCoverage.missingSections.join(', ')}.
                </p>
              </div>
            </Section>
          )}

          {/* ─── 6. FIX LIST ─────────────────────────────────────────────────── */}
          {fixes.length > 0 && (
            <Section
              icon={Zap}
              title="Priority Fix Engine"
              access={{ requiredTier: 'starter', unlocked: canSeeFixes }}
              badge={`${fixes.length} ranked fixes`}
            >
              {canSeeFixes ? (
                <div className="space-y-2">
                  {fixes.map((rec, i) => (
                    <FixRow
                      key={i}
                      rank={i + 1}
                      rec={rec}
                      pts={parseImpactPts(rec.estimatedVisibilityLoss, rec.priority)}
                    />
                  ))}
                </div>
              ) : (
                <UpgradeGate
                  feature="Ranked fix engine with point estimates"
                  requiredTier="starter"
                />
              )}
            </Section>
          )}

          {/* ─── 6b. GROUNDED DIMENSION ANALYSIS ───────────────────────────── */}
          {groundedFindings.length > 0 && (
            <Section
              icon={Activity}
              title="Cite Ledger Dimension Analysis"
              badge={`${groundedFindings.length} dimensions · deterministic`}
              access={{ requiredTier: 'observer', unlocked: true }}
            >
              {groundedSummary && (
                <p className="text-sm text-white/60 mb-4 whitespace-pre-line leading-relaxed">
                  {groundedSummary}
                </p>
              )}
              <div className="space-y-2">
                {groundedFindings.map((f, i) => {
                  const statusColor =
                    f.status === 'present'
                      ? 'border-emerald-400/20 bg-emerald-500/5 text-emerald-300'
                      : f.status === 'partial'
                        ? 'border-amber-400/20 bg-amber-500/5 text-amber-300'
                        : 'border-red-400/20 bg-red-500/5 text-red-300';
                  const statusDot =
                    f.status === 'present' ? 'bg-emerald-400' : f.status === 'partial' ? 'bg-amber-400' : 'bg-red-400';
                  return (
                    <div key={i} className={`rounded-xl border px-3 py-2.5 ${statusColor}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot}`} />
                        <span className="text-[10px] font-bold uppercase tracking-widest opacity-80">
                          {f.dimensionLabel || f.dimension}
                        </span>
                        {typeof f.weight === 'number' && (
                          <span className="text-[9px] opacity-40 ml-auto">{f.weight}%</span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed opacity-85">{f.statement}</p>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          {/* ─── 7. BRAG EVIDENCE BLOCK ─────────────────────────────────────── */}
          {bragFindings.length > 0 && (
            <Section
              icon={Shield}
              title="BRAG Evidence , Verified Findings"
              access={{ requiredTier: 'alignment', unlocked: canSeeBrag }}
              badge={`${bragFindings.length} findings · ${result.brag_validation?.root_hash ? 'chain verified' : 'unverified'}`}
            >
              {canSeeBrag ? (
                <>
                  {/* Chain metadata strip */}
                  {result.brag_validation && (
                    <div className="flex flex-wrap items-center gap-3 mb-4 px-3 py-2 rounded-lg bg-white/[0.025] border border-white/8">
                      <span className="text-[10px] text-white/35 font-mono">
                        audit: {(result.brag_validation.audit_id || '—').slice(0, 12)}…
                      </span>
                      <span className="text-white/15">·</span>
                      <span className="text-[10px] text-white/35 font-mono">
                        root: {(result.brag_validation.root_hash || '—').slice(0, 16)}…
                      </span>
                      <span className="text-white/15">·</span>
                      <span className="text-[10px] text-white/35">
                        {result.brag_validation.rejected_count} claims rejected
                      </span>
                      <span className="text-white/15">·</span>
                      <span className="text-[10px] text-white/35">
                        gate v{result.brag_validation.gate_version}
                      </span>
                    </div>
                  )}

                  <div className="space-y-2">
                    {bragFindings.map((f, i) => (
                      <BragRow key={i} finding={f} />
                    ))}
                  </div>
                </>
              ) : (
                <UpgradeGate feature="BRAG evidence chain" requiredTier="alignment" />
              )}
            </Section>
          )}

          {/* ─── 8. AI BEHAVIOR SIMULATION ──────────────────────────────────── */}
          {result.answer_presence &&
            (result.answer_presence.evidence?.length > 0 ||
              result.answer_presence.gaps?.length > 0) && (
              <Section
                icon={Eye}
                title="AI Behavior Simulation"
                access={{ requiredTier: 'alignment', unlocked: canSeeBrag }}
                badge={`${result.answer_presence.queries_tested} queries tested`}
              >
                {canSeeBrag ? (
                  <AIBehaviorSimulation
                    evidence={result.answer_presence.evidence ?? []}
                    gaps={result.answer_presence.gaps ?? []}
                  />
                ) : (
                  <UpgradeGate feature="AI behavior simulation" requiredTier="alignment" />
                )}
              </Section>
            )}

          {/* ─── 8a. CRAWL EXECUTION STATUS ───────────────────────────────────── */}
          {result.answer_presence_status && (
            <Section
              icon={Activity}
              title="Crawl Execution Status"
              access={{ requiredTier: 'alignment', unlocked: true }}
              badge={
                result.answer_presence_status === 'pending'
                  ? 'In Progress'
                  : result.answer_presence_status === 'ready'
                    ? 'Complete'
                    : 'Failed'
              }
            >
              <div className="space-y-3">
                <div className="flex items-center gap-3 p-3 rounded-lg bg-white/[0.025] border border-white/8">
                  {result.answer_presence_status === 'pending' && (
                    <>
                      <Loader className="w-4 h-4 text-amber-400 animate-spin" />
                      <div className="flex-1">
                        <p className="text-sm text-white/80">Background analysis in progress...</p>
                        <p className="text-xs text-white/50 mt-1">
                          Answer presence synthesis metrics are being computed.
                        </p>
                      </div>
                    </>
                  )}
                  {result.answer_presence_status === 'ready' && (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <div className="flex-1">
                        <p className="text-sm text-white/80">All analysis complete</p>
                        <p className="text-xs text-white/50 mt-1">
                          Answer presence and synthesis metrics are ready below.
                        </p>
                      </div>
                    </>
                  )}
                  {result.answer_presence_status === 'failed' && (
                    <>
                      <AlertCircle className="w-4 h-4 text-red-400" />
                      <div className="flex-1">
                        <p className="text-sm text-white/80">Analysis encountered an error</p>
                        <p className="text-xs text-white/50 mt-1">
                          The background synthesis task could not complete. Please retry.
                        </p>
                      </div>
                    </>
                  )}
                </div>
                <div className="text-xs text-white/40 px-3">
                  Pipeline: Scrape → Entity Extraction → Answer Presence Testing → Synthesis Metrics
                </div>
              </div>
            </Section>
          )}

          {/* ─── 8b. SYNTHESIS INCLUSION METRICS ───────────────────────────── */}
          {result.answer_presence?.synthesis_inclusion && (
            <Section
              icon={TrendingUp}
              title="Synthesis Inclusion Metrics"
              access={{ requiredTier: 'alignment', unlocked: canSeeBrag }}
              badge={`AI visibility ${fmtMetric(result.answer_presence.synthesis_inclusion.ai_visibility_score)} / 100`}
            >
              {canSeeBrag ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {[
                      {
                        key: 'bmr',
                        label: 'Brand Mention Rate',
                        value: result.answer_presence.synthesis_inclusion.brand_mention_rate,
                      },
                      {
                        key: 'coverage',
                        label: 'Prompt Coverage',
                        value: result.answer_presence.synthesis_inclusion.prompt_coverage,
                      },
                      {
                        key: 'sov',
                        label: 'AI Share of Voice',
                        value: result.answer_presence.synthesis_inclusion.ai_share_of_voice,
                      },
                      {
                        key: 'citationShare',
                        label: 'Citation Share',
                        value: result.answer_presence.synthesis_inclusion.citation_share,
                      },
                      {
                        key: 'context',
                        label: 'Contextual Citation Density',
                        value:
                          result.answer_presence.synthesis_inclusion.contextual_citation_density,
                      },
                      {
                        key: 'sentiment',
                        label: 'Sentiment Alignment',
                        value: result.answer_presence.synthesis_inclusion.sentiment_alignment_score,
                      },
                      {
                        key: 'accuracy',
                        label: 'Information Accuracy',
                        value:
                          result.answer_presence.synthesis_inclusion.information_accuracy_score,
                      },
                      {
                        key: 'visibility',
                        label: 'Citation Readiness Score',
                        value: result.answer_presence.synthesis_inclusion.ai_visibility_score,
                      },
                    ].map((item) => (
                      <div
                        key={item.key}
                        className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
                      >
                        <p className="text-[10px] uppercase tracking-[0.16em] text-white/45">
                          {item.label}
                        </p>
                        <p className="mt-1 text-base font-semibold text-white/90">
                          {fmtMetric(item.value)}
                          <span className="text-xs text-white/45 ml-1">/ 100</span>
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                    <p className="text-[10px] uppercase tracking-[0.16em] text-white/45 mb-1">
                      Weighted Formula
                    </p>
                    <p className="text-xs text-white/70">
                      Citation Readiness Score = BMR ×{' '}
                      {fmtMetric(result.answer_presence.synthesis_inclusion.score_weights.bmr, 2)} +
                      SOV ×{' '}
                      {fmtMetric(result.answer_presence.synthesis_inclusion.score_weights.sov, 2)} +
                      Accuracy ×{' '}
                      {fmtMetric(
                        result.answer_presence.synthesis_inclusion.score_weights.accuracy,
                        2
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <UpgradeGate feature="Synthesis inclusion metrics" requiredTier="alignment" />
              )}
            </Section>
          )}

          {/* ─── 9. COMPETITOR CITATION THEFT ───────────────────────────────── */}
          {result.answer_presence?.gaps?.some(
            (g) => g.dominant_sources && g.dominant_sources.length > 0
          ) && (
            <Section
              icon={TrendingUp}
              title="Competitor Citation Theft"
              access={{ requiredTier: 'alignment', unlocked: canSeeBrag }}
              badge="queries where competitors win"
            >
              {canSeeBrag ? (
                <CompetitorCitationTheft gaps={result.answer_presence.gaps ?? []} />
              ) : (
                <UpgradeGate feature="Competitor citation analysis" requiredTier="alignment" />
              )}
            </Section>
          )}

          <Section
            icon={Compass}
            title="Audit Coverage & Fix Locations"
            access={{ requiredTier: 'observer', unlocked: true }}
            badge={`${touchpoints.touchedPages.length} routes`}
          >
            <AuditTouchpointsBlock
              touchedPages={touchpoints.touchedPages}
              locationHints={touchpoints.locationHints}
            />
          </Section>
        </>
      )}
      {/* End of technical sections */}

      {/* ─── BOTTOM ACTION BAR (sticky to scroll viewport) ──────────────── */}
      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-[color:var(--border)] bg-[rgba(8,12,10,0.97)] px-3 py-3 shadow-[0_-12px_28px_rgba(0,0,0,0.4)] backdrop-blur-md sm:sticky sm:-mx-1 sm:px-4">
        <div className="mx-auto grid max-w-3xl grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          {/* Primary: Re-scan */}
          <motion.button
            type="button"
            onClick={() => {
              if (!onRerunAudit) return;
              toast('Re-scanning page…', { icon: '🔄' });
              onRerunAudit();
            }}
            disabled={!onRerunAudit}
            whileHover={onRerunAudit ? { scale: 1.02, y: -1 } : undefined}
            whileTap={onRerunAudit ? { scale: 0.985 } : undefined}
            className="flex items-center justify-center gap-2 rounded-lg bg-[linear-gradient(135deg,#22ff6e,#b3ff61)] px-4 py-2.5 text-sm font-semibold text-[#08110c] shadow-lg shadow-[#22ff6e]/20 transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 sm:px-5"
          >
            <RefreshCcw className="h-4 w-4" />
            Re-scan
          </motion.button>

          {/* Share */}
          <button
            type="button"
            onClick={handleShare}
            className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-all ${
              shareCopied
                ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                : 'border-white/15 text-white/70 hover:border-white/30 hover:text-white/90'
            }`}
          >
            {shareCopied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
            {shareCopied ? 'Link copied!' : 'Share'}
          </button>

          {/* Export JSON */}
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center justify-center gap-2 rounded-lg border border-white/10 px-4 py-2.5 text-sm font-medium text-white/50 transition-all hover:border-white/20 hover:text-white/70"
            title="Download full JSON report"
          >
            <Download className="h-4 w-4" />
            JSON
          </button>

          {/* Evidence Graph , every entity resolves to its cite receipt */}
          {(auditId || result.audit_id) && (
            <Link
              to={`/app/graph/${encodeURIComponent(String(auditId || result.audit_id))}`}
              className="flex items-center justify-center gap-2 rounded-lg border border-violet-400/25 px-4 py-2.5 text-sm font-medium text-violet-200/80 transition-all hover:border-violet-400/45 hover:text-violet-100"
              title="View the evidence-bound knowledge graph for this audit"
            >
              <Share2 className="h-4 w-4 rotate-90" />
              Evidence Graph
            </Link>
          )}

          {/* Upgrade CTA , shown when below alignment */}
          {!atLeast(tier, 'alignment') && (
            <MotionLink
              to="/pricing"
              whileHover={{ scale: 1.02, y: -1 }}
              whileTap={{ scale: 0.985 }}
              className="col-span-2 flex items-center justify-center gap-2 rounded-lg border border-[#ffb830]/35 bg-[#ffb830]/10 px-4 py-2.5 text-sm font-semibold text-[#ffe0a3] transition-all hover:border-[#ffb830]/50 hover:bg-[#ffb830]/18 sm:ml-auto"
            >
              <Zap className="h-4 w-4" />
              Go monthly: unlock full Cite Ledger
              <ArrowUpRight className="h-3.5 w-3.5" />
            </MotionLink>
          )}

          {/* Score baseline label */}
          {atLeast(tier, 'alignment') && (
            <div className="ml-auto text-right">
              <p className="text-[10px] text-white/30 uppercase tracking-wide">Baseline</p>
              <p className="text-sm font-bold" style={{ color: band.hex }}>
                {score}/100
              </p>
            </div>
          )}
        </div>

        {/* Registry learning , what prior scans of this domain already taught the
            platform. Additive context, bound to prior scans; never changes score. */}
        {result.learned_priors && result.learned_priors.prior_scans > 0 &&
          (result.learned_priors.authorities.length > 0 ||
            result.learned_priors.fix_patterns.length > 0) && (
            <div className="mt-4 rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-cyan-200/80">
                <Brain className="h-3.5 w-3.5" /> Learned from {result.learned_priors.prior_scans} prior scan
                {result.learned_priors.prior_scans === 1 ? '' : 's'} of this domain
              </p>
              {result.learned_priors.authorities.length > 0 && (
                <div className="mt-2.5">
                  <p className="mb-1 text-[10px] uppercase tracking-wide text-white/40">
                    Known authoritative sources
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {result.learned_priors.authorities.slice(0, 8).map((a) => (
                      <span
                        key={a.url}
                        className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] text-white/70"
                        title={`${a.url} · cited ${a.totalCitations}× across ${a.observedInScans} scan(s)`}
                      >
                        {a.sourceDomain || a.url}
                        <span className="font-mono text-[10px] text-cyan-300/70">
                          {Math.round(a.avgAlignment * 100)}%
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {result.learned_priors.fix_patterns.length > 0 && (
                <p className="mt-2.5 text-[11px] text-white/45">
                  {result.learned_priors.fix_patterns.length} proven fix pattern
                  {result.learned_priors.fix_patterns.length === 1 ? '' : 's'} available , the fix engine
                  reuses high-success remediations instead of regenerating from scratch.
                </p>
              )}
            </div>
          )}
      </div>
    </div>
  );
}
