/**
 * Rule Engine - 30 deterministic rules across 9 scoring families.
 *
 * Each rule inspects evidence items from the ledger and emits:
 *   passed, severity, score_impact, hard_blocker, evidence_ids, remediation_key
 *
 * Hard blockers cap the final score:
 *   • ≥ 1 blocker → cap 79
 *   • ≥ 3 blockers → cap 89 (before blockers, if somehow scored higher)
 *
 * Score version: 'v1'
 */

import { SCORED_FAMILY_WEIGHT } from '../scoring/avsV3Registry.js';
import { getPool } from '../postgresql.js';
import { loadAccessibleAuditWithColumns } from '../auditAccess.js';
import type { EvidenceItem } from './evidenceLedger.js';
import { normalizeTrackedUrl } from '../../utils/normalizeUrl.js';
import { evaluateAndCreateForensicAlerts } from '../forensicAlertService.js';
import { loadCanonicalScoreCiteRows } from '../../workers/scoringWorker.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export type RuleFamily =
  | 'crawlability'
  | 'indexability'
  | 'renderability'
  | 'metadata'
  | 'schema'
  | 'entity'
  | 'content'
  | 'citation'
  | 'trust'
  | 'ecommerce'
  | 'authority';

export interface RuleResult {
  family: RuleFamily;
  ruleId: string;
  title: string;
  description: string;
  passed: boolean;
  severity: 'critical' | 'high' | 'medium' | 'low';
  scoreImpact: number;
  hardBlocker: boolean;
  evidenceIds: string[]; // EV-hash IDs for database traceability
  remediationKey: string | null;
  /** Failed rules only: the rule phrased as the gap ("robots.txt not reachable"), not the pass condition. */
  gapTitle?: string;
}

export interface ScoreBreakdown {
  crawlability: number;
  indexability: number;
  renderability: number;
  metadata: number;
  schema: number;
  entity: number;
  content: number;
  citation: number;
  trust: number;
  ecommerce: number;
  authority: number;
}

export type ScoringFamilyState = 'evaluated' | 'unverified' | 'not_applicable';

/** How much of the applicable scoring weight was actually checked. */
export interface ScoringCoverage {
  scoring_version: string;
  /** Weight of families in scope (100 when none are excluded). */
  applicable_weight: number;
  /** Weight of families where checks ran. */
  evaluated_weight: number;
  /** evaluated_weight / applicable_weight, 0-100. Shown beside the score. */
  coverage_pct: number;
  unverified_families: RuleFamily[];
  not_applicable_families: RuleFamily[];
}

export interface ScoreSnapshot {
  /** Coverage of the score. A 90 at 60% coverage is not a fully evaluated 90. */
  scoring_coverage?: ScoringCoverage;
  familyScores: ScoreBreakdown;
  hardBlockerCount: number;
  scoreCap: number | null;
  finalScore: number;
  scoreVersion: string;
  avs: AVSScoreSummary;
  /**
   * Page-only structural health (0-100).
   * Excludes the authority family (SERP/KG/ecosystem signals) so it reflects
   * only what is on the page or in crawlable metadata. This is the correct
   * denominator for the structural-vs-citation gap calculation.
   */
  structural_score: number;
  /** Authority family normalized to 0-100 (ecosystem signals: SERP, KG, backlinks). */
  authority_score: number;
}

export interface ScoreCitationLineage {
  crawl: string[];
  semantic: string[];
  authority: string[];
  citation: string[];
  trust: string[];
  final: string[];
}

export type AVSPillarKey = 'crawlability' | 'comprehension' | 'authority' | 'freshness';

export interface AVSPillarScore {
  key: AVSPillarKey;
  label: string;
  weightPercent: number;
  maxPoints: number;
  score: number;
  normalizedScore: number;
  signalCount: number;
  evidenceIds: string[];
  summary: string;
  confidence: number;
}

export interface AVSReason {
  pillar: AVSPillarKey;
  issue: string;
  impact: number;
  evidenceIds: string[];
  rationale: string;
}

export interface AVSConfidenceSummary {
  score: number;
  label: 'high' | 'medium' | 'low';
  components: {
    dataCompleteness: number;
    crawlDepth: number;
    evidenceAgreement: number;
  };
  basis: string;
}

export interface AVSScoreSummary {
  name: 'AI Visibility Score';
  methodology: string;
  pillars: Record<AVSPillarKey, AVSPillarScore>;
  reasons: AVSReason[];
  confidence: AVSConfidenceSummary;
}

const SCORE_VERSION = 'avs-v3';
// Family weights aligned to the avs-v3 ten-family model:
//   Schema & Structured Data 18% → schema family gets highest weight
//   Entity & Heading Signals 14% → entity + heading clarity
//   Authority & E-E-A-T 12%      → off-page authority + on-page E-E-A-T
//   Meta Tags & Open Graph 10%   → metadata family
//   Content Depth 10%            → extractable answer density
//   Crawlability & Bot Access 8% → crawlability + trust
//   Renderability & Page Speed 8%→ renderability
//   Citation Signal Quality 8%   → citation signal density
//   Indexability & Link Graph 6% → indexability + link graph
//   Security & Trust Signals 6%  → security posture
// avs-v3 (2026-06): rebalanced toward what actually drives AI citation rather
// than basic on-page hygiene. Authority (off-page citation + on-page E-E-A-T
// proxies) and entity clarity are now weighted; crawl/index/render/metadata
// hygiene was reduced from 52 → 32 because it is table-stakes, not a
// differentiator. A tidy but anonymous, uncited site now scores in the
// mid-50s–60s instead of the low-70s. Sum = 100.
// Weights come from the AVS-v3 registry (one source, shared with the canonical
// scoring contract). Bonus family `ecommerce` has no canonical dimension: 0.
export const FAMILY_WEIGHT: Record<RuleFamily, number> = {
  ...SCORED_FAMILY_WEIGHT,
  // Bonus family, conditional, no penalty when the vertical does not apply
  ecommerce: 0,
};

const AVS_PILLAR_CONFIG: Readonly<Record<AVSPillarKey, {
  label: string;
  maxPoints: number;
  families: RuleFamily[];
}>> = {
  crawlability: {
    label: 'Crawlability',
    maxPoints: 25,
    families: ['crawlability', 'indexability', 'renderability'],
  },
  comprehension: {
    label: 'Comprehension',
    maxPoints: 30,
    families: ['metadata', 'schema', 'entity', 'content'],
  },
  authority: {
    label: 'Authority',
    maxPoints: 30,
    families: ['citation', 'trust', 'authority', 'ecommerce'],
  },
  freshness: {
    label: 'Freshness',
    maxPoints: 15,
    families: [],
  },
};

const EXPECTED_CRAWL_KEYS = [
  'robots_ai_crawlers',
  'ai_crawler_access',
  'llms_txt',
  'sitemap',
  'canonical',
  'page_load_ms',
  'lcp_ms',
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function uniqueEvidenceIds(results: RuleResult[]): string[] {
  return [...new Set(results.flatMap((result) => result.evidenceIds))];
}

function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== 'string' || value.trim().length < 8) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function latestFreshnessDate(evidenceMap: Map<string, EvidenceItem>): Date | null {
  const candidates: Date[] = [];

  const sitemap = evidenceMap.get('sitemap');
  const sitemapValue = sitemap?.value as Record<string, unknown> | undefined;
  const freshestMod = parseIsoDate(sitemapValue?.freshestMod);
  if (freshestMod) candidates.push(freshestMod);

  const rawStructuredEntities = evidenceMap.get('structured_data')?.value as Record<string, unknown> | undefined;
  const rawEntities = Array.isArray(rawStructuredEntities?.raw)
    ? (rawStructuredEntities.raw as Array<Record<string, unknown>>)
    : [];
  for (const entity of rawEntities) {
    const dateModified = parseIsoDate(entity.dateModified ?? entity['schema:dateModified']);
    const datePublished = parseIsoDate(entity.datePublished ?? entity['schema:datePublished']);
    if (dateModified) candidates.push(dateModified);
    if (datePublished) candidates.push(datePublished);
  }

  if (candidates.length === 0) return null;
  return candidates.reduce((latest, current) => (current > latest ? current : latest));
}

function buildFreshnessPillar(evidenceMap: Map<string, EvidenceItem>): AVSPillarScore {
  const config = AVS_PILLAR_CONFIG.freshness;
  const sitemap = evidenceMap.get('sitemap');
  const sitemapValue = sitemap?.value as Record<string, unknown> | undefined;
  const structuredData = evidenceMap.get('structured_data');
  const latestDate = latestFreshnessDate(evidenceMap);
  const now = new Date().getTime();

  let recencyComponent = 0;
  if (latestDate) {
    const ageDays = (now - latestDate.getTime()) / (1000 * 60 * 60 * 24);
    if (ageDays <= 30) recencyComponent = 1;
    else if (ageDays <= 90) recencyComponent = 0.8;
    else if (ageDays <= 180) recencyComponent = 0.6;
    else if (ageDays <= 365) recencyComponent = 0.35;
    else recencyComponent = 0.1;
  }

  const updatesComponent = sitemapValue?.hasLastmod === true ? 1 : latestDate ? 0.6 : 0;
  const crawlFrequencyComponent = sitemapValue?.present === true
    ? sitemapValue?.hasLastmod === true
      ? 1
      : Number(sitemapValue?.urlCount ?? 0) > 0
        ? 0.6
        : 0.2
    : 0;
  const activityComponent = structuredData?.status === 'present' || latestDate ? 1 : 0;
  const normalizedScore = clamp(
    recencyComponent * 0.4 + updatesComponent * 0.3 + crawlFrequencyComponent * 0.2 + activityComponent * 0.1,
    0,
    1,
  );

  const signalCount = [latestDate, sitemapValue?.present, sitemapValue?.hasLastmod, structuredData?.status === 'present']
    .filter(Boolean).length;
  const evidenceIds = [sitemap?.evidence_id, structuredData?.evidence_id].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );

  let summary = 'No recency evidence detected; freshness confidence is low.';
  if (latestDate) {
    const ageDays = Math.max(0, Math.round((now - latestDate.getTime()) / (1000 * 60 * 60 * 24)));
    summary = ageDays <= 90
      ? `Recent freshness signal detected ${ageDays} day${ageDays === 1 ? '' : 's'} ago.`
      : `Latest observed freshness signal is ${ageDays} days old.`;
  } else if (sitemapValue?.hasLastmod === true) {
    summary = 'Sitemap lastmod is available, but the freshest date could not be parsed.';
  }

  return {
    key: 'freshness',
    label: config.label,
    weightPercent: config.maxPoints,
    maxPoints: config.maxPoints,
    score: roundTo(normalizedScore * config.maxPoints, 1),
    normalizedScore: roundTo(normalizedScore, 3),
    signalCount,
    evidenceIds,
    summary,
    confidence: signalCount >= 3 ? 0.9 : signalCount >= 2 ? 0.7 : signalCount >= 1 ? 0.45 : 0.2,
  };
}

function buildAVSReasons(
  ruleResults: RuleResult[],
  evidenceById: Map<string, EvidenceItem>,
  evidenceByKey: Map<string, EvidenceItem>,
): AVSReason[] {
  const reasons = ruleResults
    .filter((result) => !result.passed)
    .map((result) => {
      const pillar = (Object.entries(AVS_PILLAR_CONFIG).find(([, config]) =>
        config.families.includes(result.family)
      )?.[0] ?? 'authority') as AVSPillarKey;
      const pillarConfig = AVS_PILLAR_CONFIG[pillar];
      const denominator = Math.max(
        1,
        pillarConfig.families.reduce((sum, family) => sum + Math.max(0, FAMILY_WEIGHT[family]), 0),
      );
      const evidenceLabel = result.evidenceIds
        .map((id) => evidenceById.get(id)?.label)
        .filter((label): label is string => typeof label === 'string' && label.length > 0)
        .join(', ');

      return {
        pillar,
        issue: result.gapTitle ?? result.title,
        impact: -roundTo((Math.abs(result.scoreImpact) / denominator) * pillarConfig.maxPoints, 1),
        evidenceIds: result.evidenceIds,
        rationale: evidenceLabel
          ? `${result.description} Observed via ${evidenceLabel}.`
          : result.description,
      };
    })
    .sort((left, right) => left.impact - right.impact);

  const freshnessPillar = buildFreshnessPillar(evidenceByKey);
  if (freshnessPillar.score < 10) {
    reasons.push({
      pillar: 'freshness',
      issue: 'Weak recency signals',
      impact: -roundTo(freshnessPillar.maxPoints - freshnessPillar.score, 1),
      evidenceIds: freshnessPillar.evidenceIds,
      rationale: freshnessPillar.summary,
    });
  }

  return reasons.slice(0, 6);
}

function buildAVSConfidence(evidence: EvidenceItem[], contradictions: number): AVSConfidenceSummary {
  const observedEvidence = evidence.filter((item) => item.status === 'present' || item.status === 'partial').length;
  const dataCompleteness = evidence.length > 0 ? (observedEvidence / evidence.length) * 100 : 0;
  const observedCrawlKeys = EXPECTED_CRAWL_KEYS.filter((key) => {
    const item = evidence.find((candidate) => candidate.key === key);
    return item && item.status !== 'absent' && item.status !== 'error';
  }).length;
  const crawlDepth = (observedCrawlKeys / EXPECTED_CRAWL_KEYS.length) * 100;
  const evidenceAgreement = clamp(100 - contradictions * 20, 0, 100);
  const score = roundTo(dataCompleteness * 0.45 + crawlDepth * 0.3 + evidenceAgreement * 0.25, 0);

  return {
    score,
    label: score >= 80 ? 'high' : score >= 60 ? 'medium' : 'low',
    components: {
      dataCompleteness: roundTo(dataCompleteness, 0),
      crawlDepth: roundTo(crawlDepth, 0),
      evidenceAgreement: roundTo(evidenceAgreement, 0),
    },
    basis: 'Confidence is derived from evidence completeness, crawl-surface coverage, and contradiction-free agreement across extracted signals.',
  };
}

function buildAVSSummary(
  familyScores: ScoreBreakdown,
  ruleResults: RuleResult[],
  evidence: EvidenceItem[],
  contradictionCount: number,
): AVSScoreSummary {
  const evidenceMap = new Map<string, EvidenceItem>();
  const evidenceById = new Map<string, EvidenceItem>();
  for (const item of evidence) {
    evidenceMap.set(item.key, item);
    evidenceById.set(item.evidence_id, item);
  }

  const pillars = {} as Record<AVSPillarKey, AVSPillarScore>;
  for (const key of ['crawlability', 'comprehension', 'authority'] as const) {
    const config = AVS_PILLAR_CONFIG[key];
    const maxWeight = config.families.reduce((sum, family) => sum + Math.max(0, FAMILY_WEIGHT[family]), 0);
    const achieved = config.families.reduce((sum, family) => sum + familyScores[family], 0);
    const normalizedScore = maxWeight > 0 ? achieved / maxWeight : 0;
    const pillarResults = ruleResults.filter((result) => config.families.includes(result.family));
    const failedTitles = pillarResults.filter((result) => !result.passed).map((result) => result.title);

    pillars[key] = {
      key,
      label: config.label,
      weightPercent: config.maxPoints,
      maxPoints: config.maxPoints,
      score: roundTo(normalizedScore * config.maxPoints, 1),
      normalizedScore: roundTo(normalizedScore, 3),
      signalCount: pillarResults.length,
      evidenceIds: uniqueEvidenceIds(pillarResults),
      summary: failedTitles.length > 0
        ? `${failedTitles.slice(0, 2).join('; ')}${failedTitles.length > 2 ? '; more gaps detected.' : '.'}`
        : `${config.label} signals are consistently present.`,
      confidence: pillarResults.length > 0 ? 1 : 0.25,
    };
  }

  pillars.freshness = buildFreshnessPillar(evidenceMap);

  return {
    name: 'AI Visibility Score',
    methodology:
      'AVS combines evidence-backed crawlability, comprehension, authority, and freshness pillars while separating authority from extractability, answerability, and citation behavior. Each pillar is derived from deterministic rule results or direct recency evidence rather than opaque averages, so a high-authority entity can still surface structural noise without being labeled globally invisible.',
    pillars,
    reasons: buildAVSReasons(ruleResults, evidenceById, evidenceMap),
    confidence: buildAVSConfidence(evidence, contradictionCount),
  };
}

// ─── Gap phrasing ─────────────────────────────────────────────────────────────
// Rule titles state the pass condition ("Robots.txt fetched"). Shown as a gap
// they read like an achievement (peerpush.net 15 Dec 2026 share text:
// "Biggest gap: Robots.txt fetched."). Failed rules carry this phrasing instead.
export const RULE_GAP_TITLES: Readonly<Record<string, string>> = {
  C01: 'robots.txt could not be fetched',
  C02: 'AI crawlers are blocked in robots.txt',
  C03: 'No llms.txt file',
  I01: 'No canonical URL',
  I02: 'Too few internal links',
  I03: 'No external links',
  I04: 'No XML sitemap found',
  R01: 'Page loads slower than 3 seconds',
  R02: 'LCP over 2500ms',
  R03: 'No images on the page',
  R04: 'Image alt text coverage below 80%',
  M01: 'Missing title tag',
  M02: 'Missing meta description',
  M03: 'Missing OG title',
  M04: 'Missing OG description',
  M05: 'Missing OG image',
  M06: 'Missing HTML lang attribute',
  S01: 'No JSON-LD structured data',
  S02: 'No entity or product schema',
  S02b: 'No product or service intent schema',
  S03: 'Fewer than two schema types',
  S04: 'JSON-LD entities missing required properties',
  S05: 'Invalid JSON-LD syntax',
  E01: 'Page does not have exactly one H1',
  E02: 'Weak H2 section structure',
  E03: 'Title and OG title disagree',
  CT01: 'Word count below 300, insufficient content',
  CT02: 'No question-style headings',
  CT03: 'No TL;DR or summary block',
  CI01: 'Meta description is not a usable citation snippet',
  CI02: 'Description and OG description disagree',
  CI03: 'No TL;DR at the top of the page',
  T01: 'HTTPS or canonical URL missing',
  T02: 'No hreflang or language targeting',
  T03: 'Evidence contradictions found',
  EC01: 'No Product JSON-LD schema',
  EC02: 'No Offer or price schema',
  EC03: 'Reviews shown without AggregateRating schema',
  EC04: 'No BreadcrumbList schema',
  EC05: 'Missing merchant trust signals',
  AU01: 'Brand not confirmed in Google Knowledge Graph',
  AU02: 'Not in SERP top-10',
  AU03: 'No featured snippet or knowledge panel',
  AU04: 'No citations to external authoritative sources',
};

// ─── Rule definitions ─────────────────────────────────────────────────────────

interface RuleDef {
  id: string;
  family: RuleFamily;
  title: string;
  description: string;
  severity: RuleResult['severity'];
  hardBlocker: boolean;
  weight: number; // max points within family
  remediationKey: string | null;
  evaluate: (evidence: Map<string, EvidenceItem>) => { passed: boolean; keys: string[] };
}

function e(map: Map<string, EvidenceItem>, key: string): EvidenceItem | undefined {
  return map.get(key);
}

const RULES: RuleDef[] = [
  // ── Crawlability (10) ──
  {
    id: 'C01',
    family: 'crawlability',
    title: 'Robots.txt fetched',
    description: 'robots.txt must be accessible.',
    severity: 'high',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'fix_robots_txt',
    evaluate: (ev) => {
      const item = e(ev, 'robots_ai_crawlers');
      const val = item?.value as Record<string, unknown> | undefined;
      return { passed: val?.fetched === true, keys: ['robots_ai_crawlers'] };
    },
  },
  {
    id: 'C02',
    family: 'crawlability',
    title: 'AI crawlers not blocked',
    description: 'GPTBot and other AI agents must not be disallowed in robots.txt.',
    severity: 'critical',
    hardBlocker: true,
    weight: 4,
    remediationKey: 'unblock_ai_crawlers',
    evaluate: (ev) => {
      const item = e(ev, 'robots_ai_crawlers');
      const val = item?.value as Record<string, unknown> | undefined;
      return { passed: val?.allBlocked !== true, keys: ['robots_ai_crawlers'] };
    },
  },
  {
    id: 'C03',
    family: 'crawlability',
    title: 'llms.txt present',
    description: 'llms.txt is an optional, community-proposed advisory file (not an official standard). It provides curated context hints to AI crawlers that support it. Google AI Overviews does not use llms.txt, it relies on standard indexing signals. OpenAI, Anthropic, and Perplexity have partial adoption. Absence is not a hard failure; presence is a low-cost signal with marginal citation benefit for non-Google AI systems.',
    severity: 'low',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'create_llms_txt',
    evaluate: (ev) => {
      const item = e(ev, 'llms_txt');
      const val = item?.value as Record<string, unknown> | undefined;
      return { passed: val?.present === true, keys: ['llms_txt'] };
    },
  },

  // ── Indexability (10) ──
  {
    id: 'I01',
    family: 'indexability',
    title: 'Canonical URL set',
    description: 'A canonical URL must be defined.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'add_canonical',
    evaluate: (ev) => {
      const item = e(ev, 'canonical');
      return { passed: item?.status === 'present', keys: ['canonical'] };
    },
  },
  {
    id: 'I02',
    family: 'indexability',
    title: 'Internal links present',
    description: 'Page must have internal links for crawl graph connectivity.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_internal_links',
    evaluate: (ev) => {
      const item = e(ev, 'link_profile');
      const val = item?.value as Record<string, number> | undefined;
      return { passed: (val?.internal ?? 0) > 0, keys: ['link_profile'] };
    },
  },
  {
    id: 'I03',
    family: 'indexability',
    title: 'External links present',
    description: 'At least one authoritative external link should exist.',
    severity: 'low',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_external_links',
    evaluate: (ev) => {
      const item = e(ev, 'link_profile');
      const val = item?.value as Record<string, number> | undefined;
      return { passed: (val?.external ?? 0) > 0, keys: ['link_profile'] };
    },
  },
  {
    id: 'I04',
    family: 'indexability',
    title: 'XML sitemap present',
    description: 'A sitemap.xml helps AI crawlers and search engines discover all pages.',
    severity: 'medium',
    hardBlocker: false,
    weight: 2,
    remediationKey: 'add_sitemap',
    evaluate: (ev) => {
      const item = e(ev, 'sitemap');
      const val = item?.value as Record<string, unknown> | undefined;
      return { passed: val?.present === true, keys: ['sitemap'] };
    },
  },

  // ── Renderability (10) ──
  {
    id: 'R01',
    family: 'renderability',
    title: 'Page loads within 3 seconds',
    description: 'Page load time should be under 3000ms for AI crawler timeouts.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'optimize_page_speed',
    evaluate: (ev) => {
      const item = e(ev, 'page_load_ms');
      const val = typeof item?.value === 'number' ? item.value : null;
      if (val === null) return { passed: true, keys: ['page_load_ms'] }; // no data = pass by default
      return { passed: val < 3000, keys: ['page_load_ms'] };
    },
  },
  {
    id: 'R02',
    family: 'renderability',
    title: 'LCP under 2500ms',
    description: 'Largest Contentful Paint should be under 2500ms.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'optimize_lcp',
    evaluate: (ev) => {
      const item = e(ev, 'lcp_ms');
      const val = typeof item?.value === 'number' ? item.value : null;
      if (val === null) return { passed: true, keys: ['lcp_ms'] };
      return { passed: val < 2500, keys: ['lcp_ms'] };
    },
  },
  {
    id: 'R03',
    family: 'renderability',
    title: 'Images present',
    description: 'Page should contain images for rich snippet eligibility.',
    severity: 'low',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_images',
    evaluate: (ev) => {
      const item = e(ev, 'image_count');
      const val = typeof item?.value === 'number' ? item.value : 0;
      return { passed: val > 0, keys: ['image_count'] };
    },
  },
  {
    id: 'R04',
    family: 'renderability',
    title: 'Image alt text coverage ≥ 80%',
    description: 'At least 80% of images should have descriptive alt text for AI accessibility.',
    severity: 'medium',
    hardBlocker: false,
    weight: 2,
    remediationKey: 'add_image_alt_text',
    evaluate: (ev) => {
      const item = e(ev, 'image_alt_coverage');
      const val = item?.value as Record<string, number> | undefined;
      if (!val || val.total === 0) return { passed: true, keys: ['image_alt_coverage'] }; // no images = pass
      return { passed: (val.ratio ?? 0) >= 80, keys: ['image_alt_coverage'] };
    },
  },

  // ── Metadata (10) ──
  {
    id: 'M01',
    family: 'metadata',
    title: 'Title tag present',
    description: 'Page must have a non-empty title.',
    severity: 'critical',
    hardBlocker: true,
    weight: 3,
    remediationKey: 'add_title_tag',
    evaluate: (ev) => {
      const item = e(ev, 'title');
      return { passed: item?.status === 'present', keys: ['title'] };
    },
  },
  {
    id: 'M02',
    family: 'metadata',
    title: 'Meta description present',
    description: 'A meta description provides the primary snippet for AI citations.',
    severity: 'high',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_meta_description',
    evaluate: (ev) => {
      const item = e(ev, 'meta_description');
      return { passed: item?.status === 'present', keys: ['meta_description'] };
    },
  },
  {
    id: 'M03',
    family: 'metadata',
    title: 'OG title set',
    description: 'Open Graph title improves sharing + AI platform display.',
    severity: 'medium',
    hardBlocker: false,
    weight: 2,
    remediationKey: 'add_og_tags',
    evaluate: (ev) => {
      const item = e(ev, 'og_title');
      return { passed: item?.status === 'present', keys: ['og_title'] };
    },
  },
  {
    id: 'M04',
    family: 'metadata',
    title: 'OG description set',
    description: 'Open Graph description provides citation-friendly summary.',
    severity: 'medium',
    hardBlocker: false,
    weight: 2,
    remediationKey: 'add_og_tags',
    evaluate: (ev) => {
      const item = e(ev, 'og_description');
      return { passed: item?.status === 'present', keys: ['og_description'] };
    },
  },
  {
    id: 'M05',
    family: 'metadata',
    title: 'OG image set',
    description: 'An Open Graph image is essential for rich social and AI platform previews.',
    severity: 'medium',
    hardBlocker: false,
    weight: 2,
    remediationKey: 'add_og_image',
    evaluate: (ev) => {
      const item = e(ev, 'og_image');
      return { passed: item?.status === 'present', keys: ['og_image'] };
    },
  },
  {
    id: 'M06',
    family: 'metadata',
    title: 'HTML lang attribute set',
    description: 'The lang attribute helps AI crawlers identify content language for citation routing.',
    severity: 'low',
    hardBlocker: false,
    weight: 1,
    remediationKey: 'add_lang_attribute',
    evaluate: (ev) => {
      const item = e(ev, 'lang');
      return { passed: item?.status === 'present', keys: ['lang'] };
    },
  },

  // ── Schema (15) ──
  {
    id: 'S01',
    family: 'schema',
    title: 'JSON-LD structured data present',
    description: 'At least one JSON-LD block must exist.',
    severity: 'critical',
    hardBlocker: true,
    weight: 5,
    remediationKey: 'add_json_ld',
    evaluate: (ev) => {
      const item = e(ev, 'structured_data');
      const val = item?.value as Record<string, unknown> | undefined;
      return { passed: (val?.count as number ?? 0) > 0, keys: ['structured_data'] };
    },
  },
  {
    id: 'S02',
    family: 'schema',
    title: 'Entity or product schema present',
    description: 'Organization, SoftwareApplication, Product, LocalBusiness, Service, or FAQ schema enables AI entity grounding.',
    severity: 'high',
    hardBlocker: false,
    weight: 5,
    remediationKey: 'add_high_value_schema',
    evaluate: (ev) => {
      const item = e(ev, 'structured_data');
      const val = item?.value as Record<string, unknown> | undefined;
      const types = (val?.uniqueTypes as string[] | undefined) ?? [];
      const hasEntitySchema =
        val?.hasLocalBusiness === true ||
        val?.hasFAQ === true ||
        val?.hasService === true ||
        types.some((t) => /Organization|SoftwareApplication|Product|WebSite|Article|Person/i.test(t));
      return { passed: hasEntitySchema, keys: ['structured_data'] };
    },
  },
  {
    id: 'S02b',
    family: 'schema',
    title: 'Product or service intent schema present',
    description: 'SoftwareApplication, Product, Service, or LocalBusiness schema signals product intent to AI — stronger than bare Organization.',
    severity: 'medium',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'add_product_intent_schema',
    evaluate: (ev) => {
      const item = e(ev, 'structured_data');
      const val = item?.value as Record<string, unknown> | undefined;
      const types = (val?.uniqueTypes as string[] | undefined) ?? [];
      const hasProductIntent =
        val?.hasLocalBusiness === true ||
        val?.hasService === true ||
        types.some((t) => /SoftwareApplication|MobileApplication|WebApplication|Product|SaaS|Offer/i.test(t));
      return { passed: hasProductIntent, keys: ['structured_data'] };
    },
  },
  {
    id: 'S03',
    family: 'schema',
    title: 'Multiple schema types',
    description: 'Having 2+ distinct schema types demonstrates rich entity coverage.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'diversify_schema',
    evaluate: (ev) => {
      const item = e(ev, 'structured_data');
      const val = item?.value as Record<string, unknown> | undefined;
      const types = val?.uniqueTypes as string[] | undefined;
      return { passed: (types?.length ?? 0) >= 2, keys: ['structured_data'] };
    },
  },
  {
    id: 'S04',
    family: 'schema',
    title: 'JSON-LD entities have required properties',
    description: 'JSON-LD entities must include required properties per their schema type (name, url, etc.).',
    severity: 'high',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'complete_json_ld_properties',
    evaluate: (ev) => {
      const item = e(ev, 'json_ld_completeness');
      if (!item || item.status === 'absent') return { passed: true, keys: ['json_ld_completeness'] }; // no data = pass
      const val = item.value as Record<string, unknown> | undefined;
      return { passed: (val?.missingProperties as number ?? 0) === 0, keys: ['json_ld_completeness'] };
    },
  },
  {
    id: 'S05',
    family: 'schema',
    title: 'JSON-LD syntax is valid',
    description: 'Malformed JSON-LD blocks reduce machine trust and should be corrected.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'fix_invalid_json_ld',
    evaluate: (ev) => {
      const item = e(ev, 'structured_data');
      const val = item?.value as Record<string, unknown> | undefined;
      return {
        passed: (val?.malformedJsonLdCount as number ?? 0) === 0,
        keys: ['structured_data'],
      };
    },
  },

  // ── Entity (15) ──
  {
    id: 'E01',
    family: 'entity',
    title: 'Exactly one H1 heading',
    description: 'Exactly one H1 tag is required for entity identification.',
    severity: 'critical',
    hardBlocker: true,
    weight: 5,
    remediationKey: 'fix_h1_tag',
    evaluate: (ev) => {
      const item = e(ev, 'headings');
      const val = item?.value as Record<string, string[]> | undefined;
      return { passed: (val?.h1?.length ?? 0) === 1, keys: ['headings'] };
    },
  },
  {
    id: 'E02',
    family: 'entity',
    title: 'H2 section structure',
    description: 'H2 headings provide semantic section markers for AI extraction.',
    severity: 'high',
    hardBlocker: false,
    weight: 5,
    remediationKey: 'add_h2_headings',
    evaluate: (ev) => {
      const item = e(ev, 'headings');
      const val = item?.value as Record<string, string[]> | undefined;
      return { passed: (val?.h2?.length ?? 0) >= 2, keys: ['headings'] };
    },
  },
  {
    id: 'E03',
    family: 'entity',
    title: 'Title and OG title semantically consistent',
    description: 'Title and OG title share the same brand/entity tokens (exact match not required — separators and suffixes differ by convention).',
    severity: 'medium',
    hardBlocker: false,
    weight: 5,
    remediationKey: 'align_title_og',
    evaluate: (ev) => {
      const title = e(ev, 'title');
      const og = e(ev, 'og_title');
      if (title?.status !== 'present' || og?.status !== 'present') return { passed: true, keys: ['title', 'og_title'] };
      // Tokenise: strip separators (|, -, :, –), lowercase, compare token overlap.
      // Pass if the shorter title's tokens are ≥80% covered by the longer one.
      const tokenize = (s: string) =>
        s.toLowerCase().replace(/[|\-:–—]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
      const tTokens = new Set(tokenize(String(title.value || '')));
      const oTokens = tokenize(String(og.value || ''));
      if (tTokens.size === 0 || oTokens.length === 0) return { passed: true, keys: ['title', 'og_title'] };
      const overlap = oTokens.filter((tok) => tTokens.has(tok)).length;
      const coverage = overlap / Math.min(tTokens.size, oTokens.length);
      return { passed: coverage >= 0.6, keys: ['title', 'og_title'] };
    },
  },

  // ── Content (10) ──
  {
    id: 'CT01',
    family: 'content',
    title: 'Word count below 300, insufficient content',
    description: 'Content must have at least 300 words for meaningful AI extraction.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'add_content',
    evaluate: (ev) => {
      const item = e(ev, 'word_count');
      const val = typeof item?.value === 'number' ? item.value : 0;
      return { passed: val >= 300, keys: ['word_count'] };
    },
  },
  {
    id: 'CT02',
    family: 'content',
    title: 'Question-style headings',
    description: 'FAQ-style H2 headings improve snippet eligibility.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_question_headings',
    evaluate: (ev) => {
      const item = e(ev, 'question_h2s');
      const val = item?.value as Record<string, unknown> | undefined;
      return { passed: (val?.count as number ?? 0) >= 1, keys: ['question_h2s'] };
    },
  },
  {
    id: 'CT03',
    family: 'content',
    title: 'TL;DR / summary block present',
    description: 'A summary block helps AI extract concise answers.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_tldr',
    evaluate: (ev) => {
      const item = e(ev, 'tldr_block');
      const val = item?.value as Record<string, unknown> | undefined;
      return { passed: val?.present === true, keys: ['tldr_block'] };
    },
  },

  // ── Citation (10) ──
  {
    id: 'CI01',
    family: 'citation',
    title: 'Meta description qualifies as citation snippet',
    description: 'Meta description must be 25-160 chars for search engines and AI citation extraction.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'optimize_meta_description',
    evaluate: (ev) => {
      const item = e(ev, 'meta_description');
      if (item?.status !== 'present') return { passed: false, keys: ['meta_description'] };
      const len = String(item.value || '').length;
      return { passed: len >= 25 && len <= 160, keys: ['meta_description'] };
    },
  },
  {
    id: 'CI02',
    family: 'citation',
    title: 'Description and OG description consistent',
    description: 'Matching descriptions prevent citation confusion across platforms.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'align_descriptions',
    evaluate: (ev) => {
      const desc = e(ev, 'meta_description');
      const og = e(ev, 'og_description');
      if (desc?.status !== 'present' || og?.status !== 'present') return { passed: true, keys: ['meta_description', 'og_description'] };
      return { passed: String(desc.value || '').toLowerCase() === String(og.value || '').toLowerCase(), keys: ['meta_description', 'og_description'] };
    },
  },
  {
    id: 'CI03',
    family: 'citation',
    title: 'TL;DR positioned at top',
    description: 'Summary block should be at the top of content for snippet priority.',
    severity: 'low',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'move_tldr_top',
    evaluate: (ev) => {
      const item = e(ev, 'tldr_block');
      const val = item?.value as Record<string, unknown> | undefined;
      if (val?.present !== true) return { passed: false, keys: ['tldr_block'] };
      return { passed: val?.position === 'top', keys: ['tldr_block'] };
    },
  },

  // ── Trust (10) ──
  // Split into two distinct concerns: transport security (T01-T02) and
  // business trust signals (T03). Previously T01/T02 used schema-diversity and
  // word-count as proxies for trust — both are schema/content signals, not trust.
  {
    id: 'T01',
    family: 'trust',
    title: 'HTTPS and canonical URL present',
    description: 'Transport security (HTTPS) and a canonical link element are the baseline trust signals for AI crawlers.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'add_canonical_https',
    evaluate: (ev) => {
      const canonical = e(ev, 'canonical');
      // Pass if canonical is present and uses HTTPS, OR if canonical is absent but
      // the crawlability evidence shows HTTPS (checked by CR02 separately).
      // We read 'canonical' evidence: present + value starts with https.
      if (canonical?.status === 'present') {
        const url = String(canonical.value || '');
        return { passed: url.startsWith('https://'), keys: ['canonical'] };
      }
      // No canonical evidence — treat as pass with low confidence (CR02 handles HTTPS).
      return { passed: true, keys: ['canonical'] };
    },
  },
  {
    id: 'T02',
    family: 'trust',
    title: 'hreflang or language targeting present',
    description: 'Explicit language/locale targeting signals a mature, trusted publisher to AI indexers.',
    severity: 'low',
    hardBlocker: false,
    weight: 2,
    remediationKey: 'add_hreflang',
    evaluate: (ev) => {
      // hreflang is detected via the lang attribute on <html> evidence item.
      // A lang value of any kind passes; absence fails.
      const lang = e(ev, 'lang');
      return { passed: lang?.status === 'present', keys: ['lang'] };
    },
  },
  {
    id: 'T03',
    family: 'trust',
    title: 'No evidence contradictions',
    description: 'Zero contradictions in metadata indicates consistent entity presentation.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'resolve_contradictions',
    evaluate: () => {
      // Evaluated specially by the pipeline — passed = no contradictions found.
      return { passed: true, keys: [] };
    },
  },

  // ── Ecommerce / SaaS (0 base weight, only active when platform detected) ──
  {
    id: 'EC01',
    family: 'ecommerce',
    title: 'Product JSON-LD schema present',
    description: 'Sites with pricing must include Product or SoftwareApplication schema for AI citation eligibility.',
    severity: 'critical',
    hardBlocker: false,
    weight: 5,
    remediationKey: 'add_product_schema',
    evaluate: (ev) => {
      const platform = ev.get('ecommerce_platform');
      const val = platform?.value as Record<string, unknown> | undefined;
      if (!val?.isEcommerce) return { passed: true, keys: ['ecommerce_platform'] }; // not ecommerce = pass
      const product = ev.get('product_schema');
      const pVal = product?.value as Record<string, unknown> | undefined;
      // Accept Product schema OR SoftwareApplication schema (SaaS products)
      const structured = ev.get('structured_data');
      const sVal = structured?.value as Record<string, unknown> | undefined;
      const types = (sVal?.uniqueTypes as string[] | undefined) ?? [];
      // MobileApplication, WebApplication and VideoGame are SoftwareApplication
      // subtypes: seocontrol.app (MobileApplication + Offer) lost 15 points
      // for "no Product schema" on 17 Dec 2026.
      const hasSoftwareSchema = types.some((t) =>
        /SoftwareApplication|MobileApplication|WebApplication|VideoGame|SaaS/i.test(t),
      );
      return { passed: pVal?.present === true || hasSoftwareSchema, keys: ['ecommerce_platform', 'product_schema', 'structured_data'] };
    },
  },
  {
    id: 'EC02',
    family: 'ecommerce',
    title: 'Offer / price schema present',
    description: 'Price and availability markup is required for ecommerce AI citations.',
    severity: 'high',
    hardBlocker: false,
    weight: 4,
    remediationKey: 'add_offer_schema',
    evaluate: (ev) => {
      const platform = ev.get('ecommerce_platform');
      const val = platform?.value as Record<string, unknown> | undefined;
      if (!val?.isEcommerce) return { passed: true, keys: ['ecommerce_platform'] };
      const offer = ev.get('offer_schema');
      const oVal = offer?.value as Record<string, unknown> | undefined;
      return { passed: oVal?.present === true, keys: ['ecommerce_platform', 'offer_schema'] };
    },
  },
  {
    id: 'EC03',
    family: 'ecommerce',
    title: 'AggregateRating schema present',
    description: 'Review signals help AI platforms recommend and cite products and software with high trust.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_aggregate_rating_schema',
    evaluate: (ev) => {
      const platform = ev.get('ecommerce_platform');
      const val = platform?.value as Record<string, unknown> | undefined;
      // Also applies to SaaS/software products with structured data
      const structured = ev.get('structured_data');
      const sVal = structured?.value as Record<string, unknown> | undefined;
      const types = (sVal?.uniqueTypes as string[] | undefined) ?? [];
      const isSoftware = types.some((t) => /SoftwareApplication|SaaS/i.test(t));
      if (!val?.isEcommerce && !isSoftware) return { passed: true, keys: ['ecommerce_platform'] };
      const rating = ev.get('aggregate_rating_schema');
      const rVal = rating?.value as Record<string, unknown> | undefined;
      // Only ask for AggregateRating when the page shows reviews to mark up;
      // otherwise the advice would invite unsourced ratings.
      if (rVal?.present !== true && rVal?.visibleReviewsDetected !== true) {
        return { passed: true, keys: ['aggregate_rating_schema'] };
      }
      return { passed: rVal?.present === true, keys: ['ecommerce_platform', 'aggregate_rating_schema', 'structured_data'] };
    },
  },
  {
    id: 'EC04',
    family: 'ecommerce',
    title: 'BreadcrumbList schema present',
    description: 'Breadcrumb schema clarifies product hierarchy for AI navigation and citation.',
    severity: 'medium',
    hardBlocker: false,
    weight: 3,
    remediationKey: 'add_breadcrumb_schema',
    evaluate: (ev) => {
      const platform = ev.get('ecommerce_platform');
      const val = platform?.value as Record<string, unknown> | undefined;
      // Also applies to SaaS/software products with structured data
      const structured = ev.get('structured_data');
      const sVal = structured?.value as Record<string, unknown> | undefined;
      const types = (sVal?.uniqueTypes as string[] | undefined) ?? [];
      const isSoftware = types.some((t) => /SoftwareApplication|SaaS/i.test(t));
      if (!val?.isEcommerce && !isSoftware) return { passed: true, keys: ['ecommerce_platform'] };
      const breadcrumb = ev.get('breadcrumb_schema');
      const bVal = breadcrumb?.value as Record<string, unknown> | undefined;
      return {
        passed: bVal?.schemaBreadcrumb === true,
        keys: ['ecommerce_platform', 'breadcrumb_schema', 'structured_data'],
      };
    },
  },
  {
    id: 'EC05',
    family: 'ecommerce',
    title: 'Merchant trust signals present',
    description: 'Cart, checkout, availability and pricing signals confirm merchant legitimacy to AI.',
    severity: 'low',
    hardBlocker: false,
    weight: 2,
    remediationKey: 'add_merchant_signals',
    evaluate: (ev) => {
      const platform = ev.get('ecommerce_platform');
      const val = platform?.value as Record<string, unknown> | undefined;
      if (!val?.isEcommerce) return { passed: true, keys: ['ecommerce_platform'] };
      const merch = ev.get('merchant_signals');
      const mVal = merch?.value as Record<string, unknown> | undefined;
      return { passed: (mVal?.count as number ?? 0) >= 2, keys: ['ecommerce_platform', 'merchant_signals'] };
    },
  },

  // ── Authority, SERP / Knowledge Graph signals (0 base weight) ──
  // These rules contribute bonus notes and scoring only when SERP/KG keys
  // are configured. They pass by default when evidence is absent.
  {
    id: 'AU01',
    family: 'authority',
    title: 'Brand confirmed in Google Knowledge Graph',
    description: 'A Knowledge Graph entity record signals authoritative brand recognition to AI.',
    severity: 'medium',
    hardBlocker: false,
    weight: 5,
    remediationKey: 'build_kg_entity',
    evaluate: (ev) => {
      const item = ev.get('kg_entity_confirmed');
      if (!item || item.status === 'absent' && item.confidence < 0.9) {
        // No KG integration configured, pass silently
        return { passed: true, keys: [] };
      }
      const val = item.value as Record<string, unknown> | undefined;
      return { passed: val?.present === true, keys: ['kg_entity_confirmed'] };
    },
  },
  {
    id: 'AU02',
    family: 'authority',
    title: 'Appears in SERP top-10',
    description: 'Organic SERP presence is a strong co-citation signal for AI platforms.',
    severity: 'medium',
    hardBlocker: false,
    weight: 5,
    remediationKey: 'improve_seo_rankings',
    evaluate: (ev) => {
      const item = ev.get('serp_organic_position');
      if (!item || item.confidence < 0.9) return { passed: true, keys: [] }; // no SERP API = pass
      const val = item.value as Record<string, unknown> | undefined;
      return { passed: val?.found === true, keys: ['serp_organic_position'] };
    },
  },
  {
    id: 'AU03',
    family: 'authority',
    title: 'Featured snippet or knowledge panel present',
    description: 'Ownership of a snippet or knowledge panel is the highest AI visibility signal.',
    severity: 'high',
    hardBlocker: false,
    weight: 5,
    remediationKey: 'target_featured_snippet',
    evaluate: (ev) => {
      const snippet = ev.get('serp_featured_snippet');
      const kp = ev.get('serp_knowledge_panel');
      if (!snippet && !kp) return { passed: true, keys: [] }; // no SERP API = pass
      const hasSnippet = (snippet?.value as Record<string, unknown> | undefined)?.present === true;
      const hasKp = (kp?.value as Record<string, unknown> | undefined)?.present === true;
      return {
        passed: hasSnippet || hasKp,
        keys: ['serp_featured_snippet', 'serp_knowledge_panel'].filter((k) => ev.has(k)),
      };
    },
  },
  {
    // Always-on on-page authority proxy (no SERP/KG API required). A page that
    // references zero external sources reads as isolated/low-authority to AI
    // answer engines, exactly the "no visible primary sources / anonymous"
    // weakness that inflated scores for tidy-but-uncited sites.
    id: 'AU04',
    family: 'authority',
    title: 'Cites external authoritative sources',
    description: 'Pages that reference external primary or authoritative sources earn more trust and citation weight from AI answer engines. No outbound references reads as low-authority.',
    severity: 'medium',
    hardBlocker: false,
    weight: 6,
    remediationKey: 'add_external_citations',
    evaluate: (ev) => {
      const lp = ev.get('link_profile');
      if (!lp) return { passed: true, keys: [] };
      const external = Number((lp.value as Record<string, unknown> | undefined)?.external ?? 0);
      return { passed: external > 0, keys: ['link_profile'] };
    },
  },
];

// ─── Rule execution ───────────────────────────────────────────────────────────

export function evaluateRules(
  evidence: EvidenceItem[],
  contradictions: number | Array<{ a: string; b: string }>,
): RuleResult[] {
  const contradictionCount = Array.isArray(contradictions) ? contradictions.length : contradictions;
  // T03 cites the evidence on both sides of each contradiction. Before
  // 15 Dec 2026 it had no evidence keys, so a failed T03 surfaced as a
  // recommendation with evidence_ids [] (coupleup.xyz).
  const contradictionKeys = Array.isArray(contradictions)
    ? [...new Set(contradictions.flatMap((c) => [c.a, c.b]))]
    : [];
  const evidenceMap = new Map<string, EvidenceItem>();
  for (const item of evidence) evidenceMap.set(item.key, item);

  const results: RuleResult[] = [];

  for (const rule of RULES) {
    const evaluated = rule.evaluate(evidenceMap);
    const passed = evaluated.passed;
    const keys = rule.id === 'T03' && contradictionKeys.length > 0 ? contradictionKeys : evaluated.keys;

    // Special case: T03 overrides based on contradiction count
    const actualPassed = rule.id === 'T03' ? contradictionCount === 0 : passed;

    // Resolve evidence keys to their corresponding evidence IDs (EV-hashes)
    const evidenceIds = keys
      .map((key) => evidenceMap.get(key)?.evidence_id)
      .filter((id): id is string => id !== undefined);

    results.push({
      family: rule.family,
      ruleId: rule.id,
      title: rule.title,
      description: rule.description,
      passed: actualPassed,
      severity: rule.severity,
      scoreImpact: actualPassed ? 0 : -rule.weight,
      hardBlocker: rule.hardBlocker && !actualPassed,
      evidenceIds,
      remediationKey: actualPassed ? null : rule.remediationKey,
      ...(actualPassed ? {} : { gapTitle: RULE_GAP_TITLES[rule.id] ?? rule.title }),
    });
  }

  return results;
}

// ─── Score computation ────────────────────────────────────────────────────────

/**
 * Authority is earned only from evidence. AU01-AU04 pass with no evidence keys
 * when the KG / SERP / link data is unavailable; counting those as passes gave
 * every site (example.com included) authority 100. A rule with no evidence
 * earns nothing, and the family scales by the verified share of rule weight.
 */
function authorityPoints(rules: RuleResult[], maxWeight: number): number {
  const ruleWeight = (id: string) => RULES.find((r) => r.id === id)?.weight ?? 0;
  const total = rules.reduce((sum, r) => sum + ruleWeight(r.ruleId), 0);
  if (total <= 0) return 0;
  const earned = rules
    .filter((r) => r.passed && r.evidenceIds.length > 0)
    .reduce((sum, r) => sum + ruleWeight(r.ruleId), 0);
  return roundTo(maxWeight * (earned / total), 2);
}

export function computeScore(
  ruleResults: RuleResult[],
  evidence: EvidenceItem[] = [],
  contradictionCount = 0,
  notApplicableFamilies: ReadonlySet<RuleFamily> = new Set(),
): ScoreSnapshot {
  const familyScores: ScoreBreakdown = {
    crawlability: 0,
    indexability: 0,
    renderability: 0,
    metadata: 0,
    schema: 0,
    entity: 0,
    content: 0,
    citation: 0,
    trust: 0,
    ecommerce: 0,
    authority: 0,
  };

  // Per-family state (AVS-v3 scoring coverage):
  //  - evaluated:      checks ran; start at max weight, subtract failures.
  //  - unverified:     no checks ran for an applicable family. Earns 0 and keeps
  //                    its weight in the denominator. Absence of checks is never
  //                    full points.
  //  - not_applicable: the caller declared the family out of scope. Its weight is
  //                    excluded and the remaining weights are normalised.
  const families = Object.keys(FAMILY_WEIGHT) as RuleFamily[];
  const familyState: Record<RuleFamily, ScoringFamilyState> = {} as Record<RuleFamily, ScoringFamilyState>;
  for (const family of families) {
    const maxWeight = FAMILY_WEIGHT[family];
    const familyRules = ruleResults.filter((r) => r.family === family);
    if (maxWeight <= 0) {
      // Bonus family with no weight (ecommerce): never part of the score.
      familyState[family] = 'not_applicable';
      continue;
    }
    if (notApplicableFamilies.has(family)) {
      familyState[family] = 'not_applicable';
      continue;
    }
    if (familyRules.length === 0) {
      familyState[family] = 'unverified';
      continue;
    }
    familyState[family] = 'evaluated';
    if (family === 'authority') {
      familyScores[family] = authorityPoints(familyRules, maxWeight);
      continue;
    }
    const totalPenalty = familyRules.reduce((sum, r) => sum + (r.passed ? 0 : Math.abs(r.scoreImpact)), 0);
    familyScores[family] = Math.max(0, maxWeight - totalPenalty);
  }

  // Applicable weight is the weight of every family that is not out of scope.
  // With no excluded families this is 100, so the score is unchanged for
  // fully evaluated audits.
  const applicableWeight = families.reduce(
    (sum, f) => (familyState[f] === 'not_applicable' ? sum : sum + FAMILY_WEIGHT[f]),
    0,
  );
  const evaluatedWeight = families.reduce(
    (sum, f) => (familyState[f] === 'evaluated' ? sum + FAMILY_WEIGHT[f] : sum),
    0,
  );
  const earnedRaw = families.reduce((sum, f) => sum + familyScores[f], 0);
  const rawScore = applicableWeight > 0 ? (earnedRaw / applicableWeight) * 100 : 0;
  const unverifiedFamilies = families.filter((f) => familyState[f] === 'unverified');
  const notApplicableList = families.filter((f) => familyState[f] === 'not_applicable' && FAMILY_WEIGHT[f] > 0);
  const scoring_coverage: ScoringCoverage = {
    scoring_version: SCORE_VERSION,
    applicable_weight: applicableWeight,
    evaluated_weight: evaluatedWeight,
    coverage_pct: applicableWeight > 0 ? roundTo((evaluatedWeight / applicableWeight) * 100, 1) : 0,
    unverified_families: unverifiedFamilies,
    not_applicable_families: notApplicableList,
  };

  // Apply hard blocker caps
  const hardBlockerCount = ruleResults.filter((r) => r.hardBlocker).length;
  let scoreCap: number | null = null;
  if (hardBlockerCount >= 3) {
    scoreCap = 59;
  } else if (hardBlockerCount >= 1) {
    scoreCap = 79;
  }

  const finalScore = scoreCap !== null ? Math.min(rawScore, scoreCap) : rawScore;

  // Structural score: page-only families (authority is ecosystem — SERP/KG/backlinks).
  // Weight of structural families = 100 - FAMILY_WEIGHT.authority = 88.
  // Normalise to 0-100 so the number is directly comparable to citation_coverage.
  const STRUCTURAL_MAX = families.reduce(
    (sum, f) => (f !== 'authority' ? sum + FAMILY_WEIGHT[f] : sum),
    0,
  );
  const structuralRaw = families.reduce(
    (sum, f) => (f !== 'authority' ? sum + familyScores[f] : sum),
    0,
  );
  const structural_score = STRUCTURAL_MAX > 0
    ? roundTo((structuralRaw / STRUCTURAL_MAX) * 100, 1)
    : 0;

  const authority_score = FAMILY_WEIGHT.authority > 0
    ? roundTo((familyScores.authority / FAMILY_WEIGHT.authority) * 100, 1)
    : 0;

  return {
    familyScores,
    hardBlockerCount,
    scoreCap,
    finalScore: Math.round(finalScore * 100) / 100,
    scoreVersion: SCORE_VERSION,
    avs: buildAVSSummary(familyScores, ruleResults, evidence, contradictionCount),
    structural_score,
    authority_score,
    scoring_coverage,
  };
}

// ─── Persistence ──────────────────────────────────────────────────────────────

export async function persistRuleResults(
  auditRunId: string,
  results: RuleResult[],
  userId?: string,
): Promise<void> {
  const pool = getPool();

  if (!userId) {
    throw new Error('persistRuleResults requires userId for access validation');
  }

  const accessibleAudit = await loadAccessibleAuditWithColumns(
    auditRunId,
    userId,
    'a.id',
    pool,
  );
  if (!accessibleAudit) {
    throw new Error('audit access mismatch for rule results');
  }

  const auditId = accessibleAudit.id ?? auditRunId;

  for (const r of results) {
    await pool.query(
      `INSERT INTO audit_rule_results
         (audit_run_id, audit_id, family, rule_id, title, description, passed, severity, score_impact, hard_blocker, evidence_ids_json, remediation_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        auditRunId,
        auditId,
        r.family,
        r.ruleId,
        r.title,
        r.description,
        r.passed,
        r.severity,
        r.scoreImpact,
        r.hardBlocker,
        JSON.stringify(r.evidenceIds),
        r.remediationKey,
      ],
    );
  }
}

export async function persistScoreSnapshot(
  auditRunId: string,
  userId: string,
  url: string,
  snapshot: ScoreSnapshot,
  frameworkDetected?: string,
): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  const fs = snapshot.familyScores;
  const normalizedUrl = normalizeTrackedUrl(url);

  const requiredLayers: Array<keyof ScoreCitationLineage> = [
    'crawl',
    'semantic',
    'authority',
    'citation',
    'trust',
    'final',
  ];

  try {
    const owner = await loadAccessibleAuditWithColumns(
      auditRunId,
      userId,
      'a.user_id, a.workspace_id',
      client,
    );
    if (!owner) {
      throw new Error('audit ownership mismatch for score snapshot');
    }
    const workspaceId = (owner.workspace_id as string | null) ?? null;

    // NOTE: must stay INSIDE the try. Acquiring the client (pool.connect) and
    // then running any query before the try begins leaks the connection if that
    // query throws — the finally{ client.release() } below would never run.
    // 20 such leaks exhaust the pool and every worker then fails with
    // "timeout exceeded when trying to connect".
    const citeRows = await loadCanonicalScoreCiteRows(client, auditRunId);

    await client.query('BEGIN');

    await client.query(
      `INSERT INTO audit_score_snapshots
         (audit_id, user_id, workspace_id, url, normalized_url,
          visibility_score,
          crawlability_score, indexability_score, renderability_score,
          metadata_score, schema_score, entity_score,
          content_score, citation_score, trust_score,
          blocker_count, score_cap, final_score,
          score_version, framework_detected,
          structural_score, authority_score)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
       ON CONFLICT (audit_id)
       DO UPDATE SET
         workspace_id = EXCLUDED.workspace_id,
         normalized_url = EXCLUDED.normalized_url,
         visibility_score = EXCLUDED.visibility_score,
         crawlability_score = EXCLUDED.crawlability_score,
         indexability_score = EXCLUDED.indexability_score,
         renderability_score = EXCLUDED.renderability_score,
         metadata_score = EXCLUDED.metadata_score,
         schema_score = EXCLUDED.schema_score,
         entity_score = EXCLUDED.entity_score,
         content_score = EXCLUDED.content_score,
         citation_score = EXCLUDED.citation_score,
         trust_score = EXCLUDED.trust_score,
         blocker_count = EXCLUDED.blocker_count,
         score_cap = EXCLUDED.score_cap,
         final_score = EXCLUDED.final_score,
         score_version = EXCLUDED.score_version,
         framework_detected = EXCLUDED.framework_detected,
         structural_score = EXCLUDED.structural_score,
         authority_score = EXCLUDED.authority_score`,
      [
        auditRunId, userId, workspaceId, url, normalizedUrl,
        snapshot.finalScore,
        fs.crawlability, fs.indexability, fs.renderability,
        fs.metadata, fs.schema, fs.entity,
        fs.content, fs.citation, fs.trust,
        snapshot.hardBlockerCount, snapshot.scoreCap, snapshot.finalScore,
        snapshot.scoreVersion, frameworkDetected ?? null,
        snapshot.structural_score, snapshot.authority_score,
      ],
    );

    await client.query(`DELETE FROM audit_score_citation_refs WHERE audit_id = $1`, [auditRunId]);

    for (const layer of requiredLayers) {
      for (const citeRow of citeRows) {
        await client.query(
          `INSERT INTO audit_score_citation_refs
             (audit_id, layer, cite_hash, cite_ledger_id, evidence_hash)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (audit_id, layer, cite_ledger_id) DO NOTHING`,
          [auditRunId, layer, citeRow.evidence_hash, citeRow.id, citeRow.evidence_hash],
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original snapshot error if rollback also fails.
    }
    throw err;
  } finally {
    client.release();
  }

  // Observer hook: score commit -> deterministic forensic alert event evaluation.
  await evaluateAndCreateForensicAlerts({
    auditRunId,
    userId,
    normalizedUrl,
    snapshot,
  }).catch((err: any) => {
    console.warn(`[rule-engine] forensic alert evaluation failed: ${err?.message || err}`);
  });
}
