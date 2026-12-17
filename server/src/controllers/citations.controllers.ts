import type { Request, Response } from 'express';
import { createHash, randomInt } from 'crypto';
import { getPool } from '../services/postgresql.js';
import { sanitizeHtmlServer } from '../middleware/securityMiddleware.js';
import { mapExistence } from '../services/existenceMapper.js';
import type { SiteProfile } from '@aivis/shared-types';
import { generateBixInsights } from '../services/bixInsightService.js';
import { generateQueries, prioritizeQueries } from '../services/queryGenerator.js';
import { testMultipleQueries, calculateCitationSummary, buildCitationPrompt, excerptHasSubstantiveSupport, containsNegativeMentionContext } from '../services/citationTester.js';
import type { CitationTest, AICitationResult } from '@aivis/shared-types';
import {
  runNicheRanking,
  getNicheRankingById,
  getLatestNicheRanking,
  listNicheRankings,
} from '../services/citationRankingEngine.js';
import {
  createScheduledJob,
  listScheduledJobs,
  getScheduledJob,
  toggleScheduledJob,
  deleteScheduledJob,
  updateScheduledJobInterval,
} from '../services/citationScheduler.js';
import type {
  AuthorityCheckResponse,
  AuthorityCitationItem,
  AuthorityPlatform,
  CitationIdentityResponse,
  ContentNature,
} from '@aivis/shared-types';
import { normalizePublicHttpUrl } from '../lib/urlSafety.js';
import {
  getFingerprint,
  getBlocklist,
  isEntityRelevant,
  recordAuditRun,
  computeAnchorScore,
  matchesBlocklist,
} from '../services/entityFingerprint.js';
import { resolveEntityFromKG } from '../services/googleKnowledgeGraph.js';
import { getUserKgApiKey } from '../services/userKgKeyService.js';
import { runCitationEvolutionEngine } from '../services/citationEvolutionEngine.js';
import { getLatestCloudflareSignal, deriveAiTrustScore, listCloudflareSignalHistory } from '../services/cloudflareMetricsService.js';
import { fetchGeekflareEnrichment, isGeekflareAvailable } from '../services/geekflareService.js';
import { fetchBrowserWorkerCitableSignals } from '../services/browserWorkerClient.js';
import { uiTierFromCanonical, TIER_LIMITS, meetsMinimumTier } from '@aivis/shared-types/server';
import { checkCitationTrialQuota } from '../services/citationTrialLimit.js';
import type { CanonicalTier } from '@aivis/shared-types';

/**
 * Law 2: template-generated queries (all AI providers failed) must carry the
 * verbatim SYNTHETIC labels so the UI can never present them as AI output.
 */
const TEMPLATE_QUERY_SYNTHETIC_REASON =
  'AI query generation unavailable; template-generated queries';
function queryGenerationProvenance(fallback: boolean) {
  return fallback ? syntheticProvenance(TEMPLATE_QUERY_SYNTHETIC_REASON) : undefined;
}

/** Safe JSON.parse with fallback, prevents one corrupted record from crashing entire response */
function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

import { scrapeBingRaw, scrapeSearchRaw } from '../services/webSearch.js';
import { hasDirectApi, searchPlatformDirect } from '../services/platformDirectSearch.js';
import { gateToolAction } from '../services/toolCreditGate.js';
import { checkCitationMilestones } from '../services/milestoneService.js';
import {
  computeCitationRankScore,
  saveCitationRankSnapshot,
  getLatestCitationRankSnapshot,
  getCitationRankHistory,
} from '../services/citationRankScoreService.js';
import {
  getMentionTrendHistory,
  aggregateCompetitorShare,
  buildConsistencyMatrix,
  detectAndStoreDropAlert,
  checkAndStoreCoOccurrences,
  getStoredCoOccurrences,
  recordMentionTrendSnapshot,
  computeMentionQuality,
} from '../services/citationIntelligenceService.js';
import { sendAiError } from '../utils/aiErrorResponse.js';
import { syntheticProvenance } from '../services/audit/forensicProvenance.js';
import { userCanAccessAudit } from '../services/auditAccess.js';
import type {
  CitationMentionTrend,
  CitationCompetitorShareEntry,
  CitationDropAlert,
  CitationCoOccurrence,
  ConsistencyMatrixCell,
} from '@aivis/shared-types';
import {
  enqueueCitationResult,
  computeCitationJobId,
  type CitationResultData,
  type CitationPromptLedgerData,
} from '../infra/queues/citationQueue.js';

function getServerApiKey(): string | null {
  return process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || null;
}

function getCitationLimits(tier: string): { maxQueries: number; monthlyTestLimit: number } {
  const canonical = uiTierFromCanonical(tier as any);
  const limits = TIER_LIMITS[canonical] ?? TIER_LIMITS.observer;
  return {
    maxQueries: limits.maxCitationQueries,
    monthlyTestLimit: limits.maxCitationTestsPerMonth,
  };
}

const ALL_CITATION_PLATFORMS = ['chatgpt', 'perplexity', 'claude', 'google_ai'] as const;
type CitationPlatformKey = (typeof ALL_CITATION_PLATFORMS)[number];
type CitationQuerySource = 'user_authored' | 'system_generated';

function getWorkspaceId(req: Request): string | null {
  return String((req as any).workspace?.id || '').trim() || null;
}

function normalizeCitationQuerySource(raw: unknown): CitationQuerySource {
  return raw === 'system_generated' ? 'system_generated' : 'user_authored';
}

function normalizeAuditTargetKey(input: string): string {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (raw.startsWith('upload://')) return raw.toLowerCase();

  const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return normalized.toLowerCase();
  }
}

function shortenSiteTitle(input: string): string {
  const raw = String(input || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const [short] = raw.split(/\s[|\-–-•]\s|\| | - | – | - | • /).filter(Boolean);
  return String(short || raw).trim().slice(0, 80);
}

function extractDomainLabel(input: string): string {
  try {
    const parsed = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const host = parsed.hostname.replace(/^www\./i, '').split('.')[0] || '';
    return host ? host.charAt(0).toUpperCase() + host.slice(1) : '';
  } catch {
    return '';
  }
}

async function findLatestAuditForTarget(userId: string, rawUrl: string, workspaceId?: string | null) {
  const targetKey = normalizeAuditTargetKey(rawUrl);
  if (!targetKey) return null;

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT url, result, created_at
     FROM audits
     WHERE user_id = $1
       AND workspace_id IS NOT DISTINCT FROM $2
     ORDER BY created_at DESC
     LIMIT 250`,
    [userId, workspaceId ?? null]
  );

  return rows.find((row: any) => normalizeAuditTargetKey(String(row.url || '')) === targetKey) || null;
}

interface PageBrandSignals {
  title: string;
  ogSiteName: string;
  schemaOrgName: string;
  metaDescription: string;
}

async function fetchPageBrandSignals(targetUrl: string): Promise<PageBrandSignals> {
  const empty: PageBrandSignals = { title: '', ogSiteName: '', schemaOrgName: '', metaDescription: '' };
  try {
    const response = await fetchWithTimeout(targetUrl, 6000);
    if (!response.ok) return empty;
    const html = await response.text();

    const title = stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim();

    // og:site_name - attribute order may vary
    const ogSiteName = (
      html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i)?.[1] ||
      ''
    ).trim();

    // JSON-LD Organization or WebSite name
    let schemaOrgName = '';
    const jsonLdMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    for (const m of jsonLdMatches) {
      try {
        const parsed = JSON.parse(m[1].trim());
        const items: any[] = Array.isArray(parsed) ? parsed : parsed?.['@graph'] ? parsed['@graph'] : [parsed];
        for (const item of items) {
          if (typeof item?.name !== 'string') continue;
          if (item['@type'] === 'Organization') { schemaOrgName = item.name.trim(); break; }
          if (item['@type'] === 'WebSite' && !schemaOrgName) schemaOrgName = item.name.trim();
        }
        if (schemaOrgName) break;
      } catch (e: any) {
        console.warn('[PageBrand] JSON-LD block parse failed:', e?.message);
      }
    }

    const metaDescription = stripHtml(
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i)?.[1] ||
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      '',
    ).trim();

    return { title, ogSiteName, schemaOrgName, metaDescription };
  } catch (e: any) {
    console.warn('[PageBrand] extractPageBrand failed:', e?.message);
    return empty;
  }
}

/** True if a name looks like a short acronym/abbreviation rather than a full business name. */
function isShortAcronym(name: string): boolean {
  return name.length <= 12 && !name.includes(' ');
}

async function resolveCitationIdentity(
  userId: string,
  rawUrl: string,
  workspaceId?: string | null,
): Promise<CitationIdentityResponse | null> {
  return (await resolveCitationIdentityWithSignals(userId, rawUrl, workspaceId))?.identity ?? null;
}

/**
 * Same as resolveCitationIdentity, plus the live page title and meta
 * description it fetched. Query generation needs those when the URL has no
 * saved audit; without them the prompt said "Page title: N/A" and the
 * template fallback had no topic at all.
 */
async function resolveCitationIdentityWithSignals(
  userId: string,
  rawUrl: string,
  workspaceId?: string | null,
): Promise<{ identity: CitationIdentityResponse; live: PageBrandSignals | null } | null> {
  const normalized = normalizePublicHttpUrl(rawUrl);
  if (!normalized.ok) return null;

  const recentAudit = await findLatestAuditForTarget(userId, normalized.url, workspaceId);
  const audit = recentAudit?.result;
  const auditBrand = String(audit?.brand_entities?.[0] || '').trim();
  const auditTitle = String(audit?.domain_intelligence?.page_title || audit?.summary || '').replace(/\s+/g, ' ').trim();
  const derivedDomain = extractDomainLabel(normalized.url);

  // If the audit brand looks like a full name (has spaces, > 12 chars), trust it directly
  if (auditBrand && !isShortAcronym(auditBrand)) {
    return {
      identity: {
        normalized_url: normalized.url,
        business_name: auditBrand,
        business_name_source: 'audit_evidence',
        page_title: auditTitle || undefined,
        evidence_updated_at: recentAudit?.created_at ? new Date(recentAudit.created_at).toISOString() : undefined,
        evidence_url: recentAudit?.url ? String(recentAudit.url) : normalized.url,
        recent_audit_found: true,
      },
      live: null,
    };
  }

  // Fetch live page signals for explicit brand metadata
  const live = await fetchPageBrandSignals(normalized.url);

  // Priority: schema.org org name > og:site_name > full page title > audit brand > domain
  let businessName = '';
  let businessNameSource: CitationIdentityResponse['business_name_source'] = 'domain';

  if (live.schemaOrgName) {
    businessName = live.schemaOrgName;
    businessNameSource = 'schema_org';
  } else if (live.ogSiteName) {
    businessName = live.ogSiteName;
    businessNameSource = 'og_site_name';
  } else if (auditTitle) {
    businessName = shortenSiteTitle(auditTitle);
    businessNameSource = 'page_title';
  } else if (live.title) {
    businessName = shortenSiteTitle(live.title);
    businessNameSource = 'page_title';
  } else if (auditBrand) {
    businessName = auditBrand;
    businessNameSource = 'audit_evidence';
  } else {
    businessName = derivedDomain;
    businessNameSource = 'domain';
  }

  return {
    identity: {
      normalized_url: normalized.url,
      business_name: businessName,
      business_name_source: businessNameSource,
      page_title: auditTitle || live.title || undefined,
      evidence_updated_at: recentAudit?.created_at ? new Date(recentAudit.created_at).toISOString() : undefined,
      evidence_url: recentAudit?.url ? String(recentAudit.url) : normalized.url,
      recent_audit_found: Boolean(recentAudit),
    },
    live,
  };
}

function normalizeQueries(input: unknown, maxQueries: number): string[] {
  if (!Array.isArray(input)) return [];
  const unique = new Set<string>();
  for (const raw of input) {
    const next = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!next) continue;
    if (next.length < 3 || next.length > 220) continue;
    unique.add(next);
    if (unique.size >= maxQueries) break;
  }
  return Array.from(unique);
}

interface PromptCoverageDiagnostics {
  coverage_score: number;
  reasons: string[];
  strengths: string[];
  content_gaps: string[];
}

interface PromptMappingHint {
  prompt: string;
  intent: string;
  recommended_block: 'definition' | 'steps' | 'faq' | 'comparison' | 'proof';
  recommended_schema: 'FAQPage' | 'HowTo' | 'QAPage' | 'Article';
  reason: string;
}

function inferPromptIntent(prompt: string): string {
  const lower = prompt.toLowerCase();
  if (lower.includes(' vs ') || lower.includes('compare') || lower.includes('alternative')) return 'comparison';
  if (lower.includes('how to') || lower.startsWith('how ') || lower.includes('steps')) return 'procedural';
  if (lower.includes('best') || lower.includes('top') || lower.includes('tool')) return 'commercial';
  if (lower.includes('what is') || lower.includes('define') || lower.includes('meaning')) return 'informational';
  if (lower.includes('proof') || lower.includes('review') || lower.includes('trust')) return 'trust';
  return 'informational';
}

function buildPromptMappingHints(rawQueries: any[]): PromptMappingHint[] {
  const toPromptText = (item: any) => {
    if (typeof item === 'string') return item;
    if (typeof item?.query === 'string') return item.query;
    if (typeof item?.text === 'string') return item.text;
    return '';
  };

  return rawQueries
    .map((item) => toPromptText(item).trim())
    .filter(Boolean)
    .slice(0, 16)
    .map((prompt) => {
      const intent = inferPromptIntent(prompt);

      if (intent === 'procedural') {
        return {
          prompt,
          intent,
          recommended_block: 'steps' as const,
          recommended_schema: 'HowTo' as const,
          reason: 'Procedural prompts convert when the page contains explicit numbered actions AI can extract.',
        };
      }
      if (intent === 'comparison') {
        return {
          prompt,
          intent,
          recommended_block: 'comparison' as const,
          recommended_schema: 'FAQPage' as const,
          reason: 'Comparison prompts need side-by-side distinctions and citation-ready criteria.',
        };
      }
      if (intent === 'trust') {
        return {
          prompt,
          intent,
          recommended_block: 'proof' as const,
          recommended_schema: 'Article' as const,
          reason: 'Trust prompts require evidence claims, sourceable statements, and verification context.',
        };
      }
      if (intent === 'commercial') {
        return {
          prompt,
          intent,
          recommended_block: 'faq' as const,
          recommended_schema: 'FAQPage' as const,
          reason: 'Commercial prompts are favored when objections and fit criteria are answered directly in FAQ form.',
        };
      }

      return {
        prompt,
        intent,
        recommended_block: 'definition' as const,
        recommended_schema: 'QAPage' as const,
        reason: 'Informational prompts require a crisp entity definition and explicit topical scope.',
      };
    });
}

function buildPromptCoverageDiagnostics(params: {
  faqCount: number;
  entityCount: number;
  topicCount: number;
  recommendationCount: number;
}): PromptCoverageDiagnostics {
  const reasons: string[] = [];
  const strengths: string[] = [];
  const contentGaps: string[] = [];
  let score = 34;

  if (params.faqCount >= 4) {
    score += 16;
    strengths.push('Your page already contains multiple FAQ-style answers that AI systems can parse quickly.');
  } else {
    reasons.push('Low FAQ density weakens extraction for direct question prompts.');
    contentGaps.push('Add 5-8 high-intent FAQ pairs aligned to prompt variants.');
  }

  if (params.entityCount >= 3) {
    score += 18;
    strengths.push('Entity signals are present, helping AI disambiguate your brand from lookalikes.');
  } else {
    reasons.push('Entity definitions are too thin for consistent citation selection.');
    contentGaps.push('Publish a canonical entity block: who you are, what you do, and what makes you distinct.');
  }

  if (params.topicCount >= 5) {
    score += 14;
    strengths.push('Topic breadth is sufficient for varied AI prompt phrasing.');
  } else {
    reasons.push('Topic coverage is narrow, so many prompt phrasings have no matching section.');
    contentGaps.push('Expand topical clusters to cover adjacent user intent language.');
  }

  if (params.recommendationCount > 0) {
    score -= Math.min(18, params.recommendationCount * 3);
    reasons.push('Open recommendations indicate unresolved extraction or trust issues that suppress mentions.');
  } else {
    score += 8;
    strengths.push('No unresolved recommendation backlog was detected in the latest audit context.');
  }

  if (contentGaps.length === 0) {
    contentGaps.push('Run prompt coverage tests weekly and keep schema + FAQ blocks aligned with top prompt shifts.');
  }

  score = Math.max(8, Math.min(95, score));

  return {
    coverage_score: score,
    reasons,
    strengths,
    content_gaps: contentGaps,
  };
}

type CitationQueryBundle = {
  identity: CitationIdentityResponse;
  queries: string[];
  queriesWithIntent?: Array<{ query: string; intent: string }>;
  top20Queries: string[];
  querySuggestions: Array<{
    query: string;
    intent?: string;
    query_source: 'system_generated';
    system_generated: true;
    generation_mode: 'ai_generated' | 'fallback';
  }>;
  industry: string;
  topics: string[];
  fallback: boolean;
  generatingModel?: string;
  workerEnrichment: {
    enabled: boolean;
    citable_block_count?: number;
    extracted_query_count?: number;
    fetched_at?: string;
  };
  coverageDiagnostics: PromptCoverageDiagnostics;
  promptMapping: PromptMappingHint[];
  /** GSC-verified queries, present only when user has an active GSC connection */
  gscVerified: string[];
  /** Gap queries: high-impression / low-CTR terms from GSC, entity visible but not cited */
  gscGaps: string[];
  /** Competitor pages surfaced by web-search enrichment, fed into citation parity audit */
  competitorPages: string[];
  /** Citation patterns observed in competitor AI answers */
  citationPatterns: string[];
};

async function buildCitationQueryBundle(params: {
  userId: string;
  workspaceId?: string | null;
  rawUrl: string;
  count: number;
  apiKey: string;
}): Promise<CitationQueryBundle | null> {
  const resolved = await resolveCitationIdentityWithSignals(params.userId, String(params.rawUrl), params.workspaceId);
  if (!resolved) return null;
  const { identity, live } = resolved;

  const auditRecord = await findLatestAuditForTarget(params.userId, identity.normalized_url, params.workspaceId);
  const audit = auditRecord?.result;
  const content = {
    title: audit?.domain_intelligence?.page_title || live?.title || '',
    description: audit?.domain_intelligence?.page_description || live?.metaDescription || '',
    keywords: audit?.topical_keywords || [],
    topics: audit?.primary_topics || audit?.domain_intelligence?.primary_topics || [],
    brandName: identity.business_name || extractDomainLabel(identity.normalized_url),
    entities: Array.isArray(audit?.brand_entities) ? audit.brand_entities : [],
    contentHighlights: Array.isArray(audit?.content_highlights) ? audit.content_highlights : [],
    recommendations: Array.isArray(audit?.recommendations) ? audit.recommendations : [],
    keywordIntelligence: Array.isArray(audit?.keyword_intelligence) ? audit.keyword_intelligence : [],
    faqCount: Number(audit?.faq_count || audit?.content_analysis?.faq_count || 0),
    seoDiagnostics: audit?.seo_diagnostics || null,
  };

  const workerEnrichmentPayload = await fetchBrowserWorkerCitableSignals({
    url: identity.normalized_url,
    brandName: content.brandName || extractDomainLabel(identity.normalized_url),
    maxQueries: 10,
    maxBlocks: 12,
  });

  if (workerEnrichmentPayload) {
    if (!content.title && workerEnrichmentPayload.page_signals?.title) {
      content.title = String(workerEnrichmentPayload.page_signals.title);
    }
    if (!content.description && workerEnrichmentPayload.page_signals?.meta_description) {
      content.description = String(workerEnrichmentPayload.page_signals.meta_description);
    }

    const mergedTopics = [
      ...(Array.isArray(content.topics) ? content.topics : []),
      ...(Array.isArray(workerEnrichmentPayload.topic_candidates) ? workerEnrichmentPayload.topic_candidates : []),
    ]
      .map((topic: any) => String(topic || '').trim())
      .filter(Boolean);
    content.topics = Array.from(new Set(mergedTopics)).slice(0, 12);

    const mergedEntities = [
      ...(Array.isArray(content.entities) ? content.entities : []),
      ...(Array.isArray(workerEnrichmentPayload.entity_candidates) ? workerEnrichmentPayload.entity_candidates : []),
    ]
      .map((entity: any) => String(entity || '').trim())
      .filter(Boolean);
    content.entities = Array.from(new Set(mergedEntities)).slice(0, 10);

    const workerHighlights = Array.isArray(workerEnrichmentPayload.citable_blocks)
      ? workerEnrichmentPayload.citable_blocks.map((block) => ({
        found: String(block?.text || '').trim(),
        note: `browser-worker:${String(block?.reason || 'citable-context')}`,
        area: 'content',
      }))
      : [];

    const mergedHighlights = [
      ...(Array.isArray(content.contentHighlights) ? content.contentHighlights : []),
      ...workerHighlights,
    ];
    content.contentHighlights = mergedHighlights
      .map((item: any) => ({
        found: String(item?.found || '').trim(),
        note: String(item?.note || '').trim(),
        area: String(item?.area || 'content').trim(),
      }))
      .filter((item) => item.found.length >= 18)
      .slice(0, 14);
  }

  const generated = await generateQueries(identity.normalized_url, content, params.count, params.apiKey, params.userId);

  const workerQueries = Array.isArray(workerEnrichmentPayload?.brand_queries)
    ? workerEnrichmentPayload.brand_queries.map((query) => String(query || '').trim()).filter(Boolean)
    : [];
  const mergedQueryUniverse = Array.from(new Set([
    ...workerQueries,
    ...(Array.isArray(generated.queries) ? generated.queries : []),
  ]));

  const prioritized = prioritizeQueries(
    mergedQueryUniverse,
    content.brandName || extractDomainLabel(identity.normalized_url),
  );
  const top20Queries = prioritized.slice(0, 5);
  const generationMode = generated.fallback === true ? 'fallback' : 'ai_generated';

  // Build intent map from AI-generated queries with intent labels
  const intentMap = new Map<string, string>(
    (generated.queriesWithIntent ?? []).map((q) => [q.query, q.intent]),
  );
  // Rebuild queriesWithIntent aligned to the prioritized order
  const prioritizedWithIntent = prioritized.map((q) => ({
    query: q,
    intent: intentMap.get(q) ?? 'product',
  }));

  const coverageDiagnostics = buildPromptCoverageDiagnostics({
    faqCount: content.faqCount,
    entityCount: Array.isArray(content.entities) ? content.entities.length : 0,
    topicCount: Array.isArray(content.topics) ? content.topics.length : 0,
    recommendationCount: Array.isArray(content.recommendations) ? content.recommendations.length : 0,
  });

  return {
    identity,
    queries: prioritized,
    queriesWithIntent: prioritizedWithIntent,
    top20Queries,
    querySuggestions: top20Queries.map((query) => ({
      query,
      intent: intentMap.get(query) ?? 'product',
      query_source: 'system_generated',
      system_generated: true,
      generation_mode: generationMode,
    })),
    industry: generated.industry,
    topics: generated.topics,
    fallback: generated.fallback === true,
    generatingModel: generated.generatingModel,
    workerEnrichment: workerEnrichmentPayload
      ? {
        enabled: true,
        citable_block_count: Array.isArray(workerEnrichmentPayload.citable_blocks)
          ? workerEnrichmentPayload.citable_blocks.length
          : 0,
        extracted_query_count: Array.isArray(workerEnrichmentPayload.brand_queries)
          ? workerEnrichmentPayload.brand_queries.length
          : 0,
        fetched_at: workerEnrichmentPayload.fetched_at,
      }
      : { enabled: false },
    coverageDiagnostics,
    promptMapping: buildPromptMappingHints(prioritized),
    gscVerified: generated.gscVerified ?? [],
    gscGaps: generated.gscGaps ?? [],
    competitorPages: generated.competitorPages ?? [],
    citationPatterns: generated.citationPatterns ?? [],
  };
}

const PLATFORM_DOMAINS: Record<AuthorityPlatform, string> = {
  reddit: 'reddit.com',
  linkedin: 'linkedin.com',
  substack: 'substack.com',
  medium: 'medium.com',
  github: 'github.com',
  stackoverflow: 'stackoverflow.com',
  wikipedia: 'wikipedia.org',
  youtube: 'youtube.com',
  g2: 'g2.com',
  trustpilot: 'trustpilot.com',
  crunchbase: 'crunchbase.com',
  producthunt: 'producthunt.com',
  techcrunch: 'techcrunch.com',
  blogger: 'blogger.com',
  facebook: 'facebook.com',
  devpost: 'devpost.com',
  hackernews: 'news.ycombinator.com',
  chrome_web_store: 'chrome.google.com/webstore',
  twitter: 'x.com',
  devto: 'dev.to',
  bluesky: 'bsky.app',
};

const PLATFORM_BASE_AUTHORITY: Record<AuthorityPlatform, number> = {
  reddit: 75,
  linkedin: 80,
  substack: 70,
  medium: 72,
  github: 88,
  stackoverflow: 86,
  wikipedia: 92,
  youtube: 82,
  g2: 84,
  trustpilot: 80,
  crunchbase: 85,
  producthunt: 83,
  techcrunch: 87,
  blogger: 78,
  facebook: 76,
  devpost: 81,
  hackernews: 89,
  chrome_web_store: 86,
  twitter: 78,
  devto: 79,
  bluesky: 72,
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function stripHtml(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function extractOfficialDomain(input: string): string | null {
  try {
    const normalized = input.startsWith('http://') || input.startsWith('https://') ? input : `https://${input}`;
    return new URL(normalized).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function isUrlLike(input: string): boolean {
  return /^https?:\/\//i.test(input) || /^www\./i.test(input) || /\.[a-z]{2,}(\/|$)/i.test(input);
}

function normalizeUrl(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const normalized = normalizePublicHttpUrl(input);
  return normalized.ok ? normalized.url : null;
}

function extractMetaContent(html: string, attr: 'name' | 'property', value: string): string {
  const regex = new RegExp(`<meta[^>]+${attr}=["']${value}["'][^>]+content=["']([^"']+)["'][^>]*>`, 'i');
  const reverseRegex = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attr}=["']${value}["'][^>]*>`, 'i');
  const direct = html.match(regex)?.[1] || html.match(reverseRegex)?.[1] || '';
  return stripHtml(direct).trim();
}

function extractTagText(html: string, tag: string): string[] {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'gi');
  const values: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const text = stripHtml(match[1] || '');
    if (text) values.push(text);
  }
  return values;
}

function deriveSearchPhrases(input: {
  target: string;
  domain?: string | null;
  html?: string;
}): { title: string; description: string; headline: string; phrases: string[]; quoteables: string[] } {
  const html = String(input.html || '');
  const title = stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
  const description = extractMetaContent(html, 'name', 'description') || extractMetaContent(html, 'property', 'og:description');
  const headline = extractTagText(html, 'h1')[0] || '';
  const headings = [...extractTagText(html, 'h2'), ...extractTagText(html, 'h3')].slice(0, 6);
  const quoteables = [headline, ...headings]
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter((item) => item.length >= 18 && item.length <= 110)
    .slice(0, 4);

  const candidates = [input.target, title, headline, description, ...headings]
    .map((item) => String(item || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((item) => item.replace(/[|•·–-]+/g, ' ').trim());

  const phrases: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    const normalized = raw.toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    if (raw.length < 3) continue;
    if (input.domain && normalized.includes(String(input.domain).toLowerCase())) {
      phrases.push(raw);
      continue;
    }
    if (raw.length <= 80) phrases.push(raw);
    if (phrases.length >= 6) break;
  }

  return {
    title,
    description,
    headline,
    phrases: phrases.slice(0, 6),
    quoteables,
  };
}

async function analyzeTargetTrustSignals(targetUrl: string | null) {
  if (!targetUrl) {
    return {
      security: undefined,
      phishingRisk: undefined,
      compliance: undefined,
      searchProfile: deriveSearchPhrases({ target: '' }),
      brandSignals: { title: '', ogSiteName: '', schemaOrgName: '', description: '', schemaDescription: '' },
    };
  }

  let response: globalThis.Response | null = null;
  let html = '';
  try {
    response = await fetchWithTimeout(targetUrl, 7000);
    if (response.ok) {
      html = await response.text();
    }
  } catch {
    response = null;
  }

  const urlObj = (() => {
    try {
      return new URL(targetUrl);
    } catch {
      return null;
    }
  })();

  const host = urlObj?.hostname || '';
  const lowerHtml = html.toLowerCase();

  const headerPresent = {
    hsts: Boolean(response?.headers.get('strict-transport-security')),
    csp: Boolean(response?.headers.get('content-security-policy')),
    x_content_type_options: Boolean(response?.headers.get('x-content-type-options')),
    x_frame_options: Boolean(response?.headers.get('x-frame-options')),
    referrer_policy: Boolean(response?.headers.get('referrer-policy')),
  };

  const missingHeaderCount = Object.values(headerPresent).filter((value) => !value).length;
  const hardeningScore = Math.max(0, Math.min(100, (urlObj?.protocol === 'https:' ? 20 : 0) + ((5 - missingHeaderCount) * 16)));

  const phishingReasons: string[] = [];
  if (/^xn--/i.test(host)) phishingReasons.push('Punycode domain detected');
  if ((host.match(/-/g) || []).length >= 3) phishingReasons.push('High-hyphen domain pattern');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) phishingReasons.push('Raw IP domain used');
  if (/(secure|verify|wallet|login|update|account)/i.test(host) && /(now|free|bonus|gift)/i.test(host)) {
    phishingReasons.push('Suspicious brandless credential lure pattern');
  }

  // Niche detection requires ≥2 distinct keyword hits to avoid false positives
  // (e.g. a single mention of "patient" shouldn't flag Healthcare)
  const nicheKeywords = {
    healthcare: ['hipaa', 'patient portal', 'medical record', 'clinic', 'healthcare', 'ehr', 'telemedicine', 'diagnosis'],
    finance: ['finra', 'sec filing', 'investment', 'trading platform', 'bank account', 'financial advisor', 'portfolio'],
    legal: ['attorney', 'law firm', 'legal advice', 'case law', 'jurisdiction', 'litigation'],
    ecommerce: ['add to cart', 'checkout', 'shipping policy', 'refund policy', 'return policy', 'payment method'],
  } as const;

  const NICHE_MIN_HITS = 2;
  let detectedNiche: 'healthcare' | 'finance' | 'legal' | 'ecommerce' | 'general' = 'general';
  let bestNicheHits = 0;
  for (const [niche, terms] of Object.entries(nicheKeywords) as Array<[typeof detectedNiche, readonly string[]]>) {
    const hits = terms.filter((term) => lowerHtml.includes(term)).length;
    if (hits >= NICHE_MIN_HITS && hits > bestNicheHits) {
      detectedNiche = niche;
      bestNicheHits = hits;
    }
  }

  const baseSignals = ['privacy policy', 'terms', 'contact'];
  const nicheRequiredSignals: Record<'general' | 'healthcare' | 'finance' | 'legal' | 'ecommerce', string[]> = {
    general: baseSignals,
    healthcare: [...baseSignals, 'hipaa', 'disclaimer'],
    finance: [...baseSignals, 'risk disclosure', 'disclaimer'],
    legal: [...baseSignals, 'disclaimer', 'jurisdiction'],
    ecommerce: [...baseSignals, 'refund policy', 'shipping'],
  };

  const requiredSignals = nicheRequiredSignals[detectedNiche];
  const presentSignals = requiredSignals.filter((signal) => lowerHtml.includes(signal));
  const missingSignals = requiredSignals.filter((signal) => !presentSignals.includes(signal));

  const phishingLevel: 'low' | 'medium' | 'high' = phishingReasons.length >= 3
    ? 'high'
    : phishingReasons.length >= 1
      ? 'medium'
      : 'low';

  return {
    security: {
      https: urlObj?.protocol === 'https:',
      hardening_score: hardeningScore,
      missing_header_count: missingHeaderCount,
    },
    phishingRisk: {
      level: phishingLevel,
      reasons: phishingReasons,
    },
    compliance: {
      detected_niche: detectedNiche,
      required_signals: requiredSignals,
      present_signals: presentSignals,
      missing_signals: missingSignals,
    },
    searchProfile: deriveSearchPhrases({
      target: targetUrl,
      domain: host.replace(/^www\./i, '').toLowerCase(),
      html,
    }),
    brandSignals: extractBrandSignalsFromHtml(html),
  };
}


// ── Brand signal extraction & multi-signal relevance filtering ────────

interface BrandSignals {
  title: string;
  ogSiteName: string;
  schemaOrgName: string;
  description: string;
  schemaDescription: string;
}

function extractBrandSignalsFromHtml(html: string): BrandSignals {
  const empty: BrandSignals = { title: '', ogSiteName: '', schemaOrgName: '', description: '', schemaDescription: '' };
  if (!html) return empty;
  const title = stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
  const ogSiteName = (
    html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i)?.[1] ||
    ''
  ).trim();
  const description = (
    extractMetaContent(html, 'name', 'description') ||
    extractMetaContent(html, 'property', 'og:description') ||
    ''
  );
  let schemaOrgName = '';
  let schemaDescription = '';
  const jsonLdMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of jsonLdMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items: any[] = Array.isArray(parsed) ? parsed : parsed?.['@graph'] ? parsed['@graph'] : [parsed];
      for (const item of items) {
        if (typeof item?.name !== 'string') continue;
        if (item['@type'] === 'Organization') {
          schemaOrgName = item.name.trim();
          if (typeof item?.description === 'string') schemaDescription = item.description.trim();
          break;
        }
        if (item['@type'] === 'WebSite' && !schemaOrgName) {
          schemaOrgName = item.name.trim();
          if (typeof item?.description === 'string' && !schemaDescription) schemaDescription = item.description.trim();
        }
      }
      if (schemaOrgName) break;
    } catch { /* malformed JSON-LD */ }
  }
  return { title, ogSiteName, schemaOrgName, description, schemaDescription };
}

interface BrandContext {
  /** Primary brand name as it appears on the site (e.g. "AiVIS Cite Ledger") */
  primaryName: string;
  /** Domain of the brand's website (e.g. "aivis.biz") */
  domain: string | null;
  /** Domain label without TLD (e.g. "aivis") */
  domainLabel: string | null;
  /** All valid name forms: exact, uppercase, full expansion, title segments */
  nameVariants: string[];
  /** Niche/context keywords extracted from title, description, schema - what the brand DOES */
  nicheKeywords: string[];
  /** Whether the brand name requires strict (case-sensitive) matching */
  strictMatch: boolean;
}

function buildBrandContext(
  target: string,
  mode: 'url' | 'entity',
  domain: string | null,
  brandSignals: BrandSignals,
  searchProfile?: { title: string; description: string; headline: string },
): BrandContext {
  // ─── Derive primary brand name ───────────────────────────────────────
  let primaryName = target.trim();
  if (mode === 'url' && domain) {
    primaryName = brandSignals.schemaOrgName || brandSignals.ogSiteName || '';
    if (!primaryName) {
      const titleBrand = brandSignals.title.split(/[-|–·•:]/)[0].trim();
      if (titleBrand && titleBrand.length >= 2 && titleBrand.length < 50) {
        primaryName = titleBrand;
      } else {
        primaryName = domain.split('.')[0];
      }
    }
  }

  const domainLabel = domain ? domain.split('.')[0].toLowerCase() : null;

  // ─── Strict matching for short or mixed-case brand names ─────────────
  const hasMixedCase = /[a-z][A-Z]/.test(primaryName) ||
    (/[A-Z]{2,}/.test(primaryName) && /[a-z]/.test(primaryName));
  const isShort = primaryName.length <= 12 && !primaryName.includes(' ');
  const strictMatch = hasMixedCase || (isShort && /[A-Z]/.test(primaryName));

  // ─── Build all valid name variants ───────────────────────────────────
  const nameVariants: string[] = [];
  nameVariants.push(primaryName);               // exact: "AiVIS Cite Ledger"
  nameVariants.push(primaryName.toUpperCase());  // ALLCAPS: "AIVIS"
  if (domain) nameVariants.push(domain);         // domain: "aivis.biz"
  if (brandSignals.schemaOrgName && brandSignals.schemaOrgName !== primaryName) {
    nameVariants.push(brandSignals.schemaOrgName);
  }
  if (brandSignals.ogSiteName && brandSignals.ogSiteName !== primaryName) {
    nameVariants.push(brandSignals.ogSiteName);
  }
  // Title segments (e.g. "Evidence-backed site analysis for AI answers Platform" from "AiVIS Cite Ledger.biz -> evidence-backed site analysis for AI answers")
  if (brandSignals.title) {
    const parts = brandSignals.title.split(/[-|–·•:]/).map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
      if (part.length >= 10 && part.length <= 80) nameVariants.push(part);
    }
  }

  // ─── Extract niche/context keywords that describe what the brand DOES ─
  // These are used to verify that a result is about the RIGHT entity, not
  // just any entity with the same name.
  const nicheKeywords: string[] = [];
  const nicheSource = [
    brandSignals.description,
    brandSignals.schemaDescription,
    brandSignals.title,
    searchProfile?.description || '',
    searchProfile?.headline || '',
  ].join(' ').toLowerCase();

  // Extract meaningful 2+ char words, skip stop words and the brand name itself
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'you', 'are',
    'has', 'have', 'will', 'can', 'not', 'all', 'its', 'our', 'was', 'were',
    'been', 'being', 'how', 'what', 'which', 'who', 'when', 'where', 'why',
    'get', 'got', 'more', 'most', 'also', 'just', 'than', 'into', 'about',
    'over', 'out', 'one', 'two', 'new', 'now', 'way', 'may', 'let', 'but',
  ]);
  const brandLower = primaryName.toLowerCase();
  const domainLower = domainLabel || '';
  const wordRegex = /[a-z]{3,}/gi;
  let wm: RegExpExecArray | null;
  const kwSeen = new Set<string>();
  while ((wm = wordRegex.exec(nicheSource)) !== null) {
    const w = wm[0].toLowerCase();
    if (stopWords.has(w) || w === brandLower || w === domainLower || kwSeen.has(w)) continue;
    kwSeen.add(w);
    nicheKeywords.push(w);
  }
  // Also extract multi-word phrases (2-3 word combinations)
  const phraseRegex = /\b([a-z]{3,}\s+[a-z]{3,}(?:\s+[a-z]{3,})?)\b/gi;
  let pm: RegExpExecArray | null;
  while ((pm = phraseRegex.exec(nicheSource)) !== null) {
    const phrase = pm[1].toLowerCase().trim();
    if (phrase.length >= 6 && !kwSeen.has(phrase)) {
      kwSeen.add(phrase);
      nicheKeywords.push(phrase);
    }
  }

  return {
    primaryName,
    domain,
    domainLabel,
    nameVariants: [...new Set(nameVariants.filter(Boolean))],
    nicheKeywords: nicheKeywords.slice(0, 40),
    strictMatch,
  };
}

/**
 * Multi-signal relevance scoring for authority check results.
 *
 * Each result is scored across 5 dimensions:
 *   - Domain match (URL contains the brand's domain)
 *   - Exact name match (case-sensitive brand name in text)
 *   - Name variant match (ALLCAPS, full expansion, schema name)
 *   - Niche keyword overlap (does the result context match what the brand does?)
 *   - URL path context (does the URL path suggest a company/product page vs personal profile?)
 *
 * A result needs to clear a minimum combined score to be accepted.
 */
const BRAND_RELEVANCE_THRESHOLD = 3;

function scoreBrandRelevance(
  result: { title: string; snippet: string; href: string },
  ctx: BrandContext,
): number {
  const blob = `${result.title} ${result.snippet}`;
  const blobLower = blob.toLowerCase();
  const hrefLower = result.href.toLowerCase();
  let score = 0;

  // ─── Signal 1: Domain in URL or text (strong - confirms identity) ──
  if (ctx.domain) {
    if (hrefLower.includes(ctx.domain)) score += 5;
    else if (blobLower.includes(ctx.domain)) score += 4;
  }

  // ─── Signal 2: Exact primary name (case-sensitive) ─────────────────
  if (blob.includes(ctx.primaryName)) score += 3;
  // ─── Signal 2b: Case-insensitive primary name match (weaker) ───────
  // Catches "aivis" when brand is "AiVIS Cite Ledger", common in user-generated content
  else if (ctx.primaryName.length >= 3 && blobLower.includes(ctx.primaryName.toLowerCase())) score += 2;

  // ─── Signal 3: Name variant match ─────────────────────────────────
  for (const variant of ctx.nameVariants) {
    if (variant === ctx.primaryName) continue; // already checked above
    if (variant.length > 15) {
      // Long variants (full name expansions): case-insensitive is safe
      if (blobLower.includes(variant.toLowerCase())) { score += 3; break; }
    } else {
      // Short variants: try case-sensitive first, fall back to case-insensitive
      if (blob.includes(variant)) {
        const isAllCapsOnly = ctx.strictMatch && variant === ctx.primaryName.toUpperCase();
        score += isAllCapsOnly ? 1 : 2;
        break;
      }
      // Case-insensitive fallback for short variants (weaker signal)
      if (blobLower.includes(variant.toLowerCase())) {
        score += 1;
        break;
      }
    }
  }

  // ─── Signal 4: URL path context ────────────────────────────────────
  // Company/product pages vs personal profiles
  try {
    const urlPath = new URL(result.href).pathname.toLowerCase();
    // Brand name in URL path, require word-boundary match to avoid
    // substring false positives (e.g. "AivisSpeech" matching "aivis")
    if (ctx.domainLabel) {
      const pathSegments = urlPath.split(/[-/_.]+/).filter(Boolean);
      if (pathSegments.some(seg => seg === ctx.domainLabel)) score += 2;
    }
    // Positive: company pages, products, apps
    if (/\/(company|organization|product|app|software|tool|startup)\//i.test(urlPath)) score += 1;
    // Negative: personal profile patterns (people/in/users followed by a name)
    if (/^\/(in|people|user|users|profile)\//i.test(urlPath)) {
      // Only penalize if the domain label isn't in the URL path
      if (!ctx.domainLabel || !urlPath.includes(ctx.domainLabel)) score -= 1;
    }
  } catch { /* invalid URL, skip */ }

  // ─── Signal 5: Niche keyword overlap ───────────────────────────────
  // If the result mentions terms related to what the brand actually does,
  // it's more likely about the right entity - critical for disambiguation.
  if (ctx.nicheKeywords.length > 0) {
    let nicheHits = 0;
    for (const kw of ctx.nicheKeywords) {
      if (blobLower.includes(kw)) nicheHits++;
      if (nicheHits >= 4) break;
    }
    if (nicheHits >= 3) score += 3;
    else if (nicheHits >= 2) score += 2;
    else if (nicheHits >= 1) score += 1;
  }

  // ─── Signal 6: Person-name heuristic (negative) ────────────────────
  // If a result title looks like "Firstname Lastname - Platform", it's
  // likely a personal profile, not a product mention.
  const personProfilePattern = /^#?\d*\s*[A-Z][a-zāčēģīķļņšūž]+\s+[A-Z][a-zāčēģīķļņšūž]+\s*[-–-]\s*(Facebook|LinkedIn|Twitter|Instagram)/i;
  if (personProfilePattern.test(result.title.trim())) score -= 2;

  // ─── Signal 7: Compound-word disambiguation (negative) ────────────
  // If the brand name appears only as a substring of a longer compound word
  // (e.g. "AivisSpeech" when brand is "AiVIS Cite Ledger"), this is very likely a
  // different entity. Apply a strong penalty.
  if (ctx.strictMatch && ctx.primaryName.length <= 12) {
    const nameLC = ctx.primaryName.toLowerCase();
    const titleLC = result.title.toLowerCase();
    const snippetLC = result.snippet.toLowerCase();
    const combined = `${titleLC} ${snippetLC}`;
    let hasStandalone = false;
    let hasCompound = false;
    const nameRegex = new RegExp(nameLC.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    let rm: RegExpExecArray | null;
    while ((rm = nameRegex.exec(combined)) !== null) {
      const before = rm.index > 0 ? combined[rm.index - 1] : ' ';
      const after = combined[rm.index + nameLC.length] || ' ';
      if (/[a-z0-9]/i.test(before) || /[a-z0-9]/i.test(after)) {
        hasCompound = true;
      } else {
        hasStandalone = true;
      }
    }
    // Only penalize if name appears SOLELY as part of compound words, never standalone
    if (hasCompound && !hasStandalone) score -= 3;
  }

  return score;
}

function isBrandRelevantResult(
  result: { title: string; snippet: string; href: string },
  ctx: BrandContext,
): boolean {
  const score = scoreBrandRelevance(result, ctx);
  // Results on the brand's own domain need minimal proof
  const isOnOwnDomain = ctx.domain ? result.href.toLowerCase().includes(ctx.domain) : false;
  if (isOnOwnDomain) return score >= 2;

  const blob = `${result.title} ${result.snippet}`.toLowerCase();
  const hasDomainInUrl = ctx.domain ? result.href.toLowerCase().includes(ctx.domain) : false;

  // For strict-match brands (short/mixed-case like "AiVIS Cite Ledger"), always require
  // niche keyword overlap for off-domain results to disambiguate from unrelated
  // entities sharing the same name (e.g. "AivisSpeech" TTS, "AIVIS" biomarker)
  if (ctx.strictMatch && ctx.nicheKeywords.length > 0 && !hasDomainInUrl) {
    const nicheHits = ctx.nicheKeywords.filter(kw => blob.includes(kw)).length;
    if (nicheHits < 1) return false;
  }

  // When brand has niche context, require at least 1 niche keyword hit for
  // off-domain results, prevents false positives from unrelated entities
  // that share a similar name (e.g. "AiVIS Cite Ledger" visibility vs "AiVIS" voice software)
  if (ctx.nicheKeywords.length >= 3 && !hasDomainInUrl) {
    const nicheHits = ctx.nicheKeywords.filter(kw => blob.includes(kw)).length;
    if (nicheHits === 0) return false;
  }

  // Third-party sites with ambiguous/short brand names need stronger evidence:
  // name-letter matching alone isn't enough - need niche context or domain proof
  const threshold = ctx.strictMatch ? 4 : BRAND_RELEVANCE_THRESHOLD;
  return score >= threshold;
}

function classifyContentNature(text: string): { nature: ContentNature; confidence: number } {
  const lower = text.toLowerCase();
  const spamSignals = [
    'guaranteed', '100%', 'bot traffic', 'blackhat', 'click here', 'dm now', 'scam', 'fake review', 'buy followers',
  ];
  const promoSignals = [
    'buy now', 'limited time', 'promo code', 'discount', 'sign up', 'affiliate', 'free trial', 'sales', 'book a demo',
  ];
  const organicSignals = [
    'how do i', 'anyone else', 'struggling', 'problem', 'issue', 'need help', 'worked for me', 'solution', 'recommend', 'pain point',
  ];

  const spamScore = spamSignals.reduce((sum, signal) => sum + (lower.includes(signal) ? 1 : 0), 0);
  const promoScore = promoSignals.reduce((sum, signal) => sum + (lower.includes(signal) ? 1 : 0), 0);
  const organicScore = organicSignals.reduce((sum, signal) => sum + (lower.includes(signal) ? 1 : 0), 0);

  const topScore = Math.max(spamScore, promoScore, organicScore);
  if (topScore <= 0) return { nature: 'neutral', confidence: 0.35 };
  const confidence = Math.min(0.95, 0.45 + topScore * 0.18);

  if (spamScore >= promoScore && spamScore >= organicScore) return { nature: 'spammy', confidence };
  if (promoScore >= spamScore && promoScore >= organicScore) return { nature: 'direct_promo', confidence };
  return { nature: 'organic_pain_solution', confidence };
}

function scoreAuthority(platform: AuthorityPlatform, rank: number, snippet: string, title: string): number {
  const base = PLATFORM_BASE_AUTHORITY[platform];
  const rankBoost = Math.max(0, 22 - rank * 3);
  const hintText = `${title} ${snippet}`.toLowerCase();
  const engagementHints = ['comments', 'discussion', 'case study', 'analysis', 'community', 'thread'];
  const hintBoost = engagementHints.reduce((sum, hint) => sum + (hintText.includes(hint) ? 1 : 0), 0) * 2;
  return Math.max(0, Math.min(100, base + rankBoost + hintBoost));
}


const BROWSER_USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];

function pickUserAgent(): string {
  return BROWSER_USER_AGENTS[randomInt(0, BROWSER_USER_AGENTS.length)];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': pickUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

// POST /api/citations/authority-check - Paid-tier granular authority/citation/backlink check
export async function authorityGranularCheck(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const { target, officialUrl, platforms: requestedPlatforms } = req.body || {};
    if (!target || typeof target !== 'string') {
      return res.status(400).json({ error: 'target is required (URL or org/app name)' });
    }

    const trimmedTarget = target.trim();
    const mode: 'url' | 'entity' = isUrlLike(trimmedTarget) ? 'url' : 'entity';

    let inspectTargetUrl: string | null = null;
    if (mode === 'url') {
      const normalizedTarget = normalizePublicHttpUrl(trimmedTarget);
      if (!normalizedTarget.ok) {
        return res.status(400).json({ error: normalizedTarget.error, code: 'INVALID_TARGET_URL' });
      }
      inspectTargetUrl = normalizedTarget.url;
    } else if (officialUrl) {
      const normalizedOfficial = normalizePublicHttpUrl(String(officialUrl));
      if (!normalizedOfficial.ok) {
        return res.status(400).json({ error: normalizedOfficial.error, code: 'INVALID_OFFICIAL_URL' });
      }
      inspectTargetUrl = normalizedOfficial.url;
    }

    const officialDomain = extractOfficialDomain(inspectTargetUrl || '');
    const targetDomain = mode === 'url' ? extractOfficialDomain(inspectTargetUrl || trimmedTarget) : officialDomain;

    const normalizedRequestedPlatforms = Array.isArray(requestedPlatforms)
      ? requestedPlatforms
        .map((item) => String(item || '').trim().toLowerCase())
        .filter((item): item is AuthorityPlatform => (Object.keys(PLATFORM_DOMAINS) as AuthorityPlatform[]).includes(item as AuthorityPlatform))
      : [];

    const platforms = normalizedRequestedPlatforms.length > 0
      ? normalizedRequestedPlatforms
      : (Object.keys(PLATFORM_DOMAINS) as AuthorityPlatform[]);

    // ── Cache lookup (valid for 6 hours) ────────────────────────────────
    const AUTHORITY_CACHE_TTL_HOURS = 6;
    const cacheKey = createHash('sha256')
      .update(`${trimmedTarget.toLowerCase()}|${platforms.sort().join(',')}`)
      .digest('hex');

    try {
      const pool = getPool();
      const cached = await pool.query(
        `SELECT result FROM authority_check_cache
         WHERE user_id = $1 AND cache_key = $2 AND created_at > NOW() - make_interval(hours => $3)
         ORDER BY created_at DESC LIMIT 1`,
        [userId, cacheKey, AUTHORITY_CACHE_TTL_HOURS]
      );
      if (cached.rows.length > 0) {
        console.log(`[AuthorityCheck] Cache hit for target="${trimmedTarget.slice(0, 40)}" user=${userId}`);
        return res.json({ success: true, report: cached.rows[0].result, cached: true });
      }
    } catch (cacheErr: any) {
      console.warn('[AuthorityCheck] Cache lookup failed, proceeding with live check:', cacheErr?.message);
    }

    const trustSignals = await analyzeTargetTrustSignals(inspectTargetUrl);
    const searchProfile = trustSignals.searchProfile || deriveSearchPhrases({ target: trimmedTarget, domain: targetDomain || undefined });
    const brandCtx = buildBrandContext(trimmedTarget, mode, targetDomain, trustSignals.brandSignals, searchProfile);
    console.log(`[AuthorityCheck] Brand context: primary="${brandCtx.primaryName}" domain=${brandCtx.domain} strict=${brandCtx.strictMatch} variants=${brandCtx.nameVariants.length} nicheKW=${brandCtx.nicheKeywords.length}`);

    // ── Load entity fingerprint + blocklist for entity-aware filtering ──
    const entityFingerprint = await getFingerprint(userId).catch(() => null);
    const entityBlocklist = entityFingerprint ? await getBlocklist(userId).catch(() => []) : [];
    if (entityFingerprint) {
      console.log(`[AuthorityCheck] Entity fingerprint loaded: brand="${entityFingerprint.brand_name}" domain=${entityFingerprint.canonical_domain} anchor=${computeAnchorScore(entityFingerprint)}`);
    }

    type PlatformSummary = {
      platform: AuthorityPlatform;
      authority_score: number;
      citation_count: number;
      backlink_count: number;
      content_breakdown: Record<ContentNature, number>;
      items: AuthorityCitationItem[];
      /** The platform's own search failed; any results came from fallback web search only. */
      search_incomplete: boolean;
    };

    let totalEntityBlockedCount = 0;

    const platformSummaries = await (async () => {
      const BATCH_SIZE = 3;
      const BATCH_DELAY_MS = 800;
      const results: PlatformSummary[] = [];

      for (let batchStart = 0; batchStart < platforms.length; batchStart += BATCH_SIZE) {
        if (batchStart > 0) await sleep(BATCH_DELAY_MS);
        const batch = platforms.slice(batchStart, batchStart + BATCH_SIZE);

        const batchResults = await Promise.all(
          batch.map(async (platform) => {
            const domain = PLATFORM_DOMAINS[platform];
            // Build probe queries, include niche context keywords for disambiguation
            // so that a brand like "AiVIS Cite Ledger" (AI visibility) doesn't match unrelated
            // projects like "AivisSpeech" (AI voice).
            const topNicheKw = brandCtx.nicheKeywords.slice(0, 2).join(' ');
            const primaryTerm = mode === 'url' ? (targetDomain || trimmedTarget) : trimmedTarget;
            const probeQueries = Array.from(new Set([
              // Primary: brand + niche context for disambiguation
              topNicheKw ? `site:${domain} "${primaryTerm}" ${topNicheKw}` : `site:${domain} "${primaryTerm}"`,
              // Fallback: brand only (no niche context)
              `site:${domain} "${primaryTerm}"`,
              // For twitter/x, also search the legacy domain
              ...(platform === 'twitter' ? [
                `site:twitter.com "${primaryTerm}"`,
              ] : []),
              ...searchProfile.phrases.slice(0, 3).map((phrase) => `site:${domain} "${phrase}"`),
              ...searchProfile.quoteables.slice(0, 2).map((phrase) => `site:${domain} "${phrase}"`),
            ].filter(Boolean)));

            const parsedRows: Array<{ title: string; snippet: string; href: string }> = [];
            const seenHref = new Set<string>();
            let directSearchFailed = false;

            // ── Direct API path for platforms that expose free JSON endpoints ──
            if (hasDirectApi(platform)) {
              try {
                // Build diverse search queries for better recall:
                // 1. Domain (most specific for the right entity)
                // 2. Primary brand name (common reference)
                // 3. Long name variants like full expansion (highly unique)
                const directQueries = [targetDomain || trimmedTarget];
                if (brandCtx.primaryName && brandCtx.primaryName.toLowerCase() !== (targetDomain || '').toLowerCase()) {
                  directQueries.push(brandCtx.primaryName);
                }
                // Add long, unique name variants (e.g. "Evidence-backed site analysis for AI answers Platform")
                for (const variant of brandCtx.nameVariants) {
                  if (variant.length >= 15 && !directQueries.some(q => q.toLowerCase() === variant.toLowerCase())) {
                    directQueries.push(variant);
                    break; // one long variant is enough
                  }
                }
                for (const directQuery of directQueries) {
                  const directRows = await searchPlatformDirect(platform, directQuery, 10);
                  for (const row of directRows) {
                    if (!row.href || seenHref.has(row.href)) continue;
                    seenHref.add(row.href);
                    parsedRows.push(row);
                  }
                  if (parsedRows.length >= 5) break;
                }
                console.log(`[AuthorityCheck] platform=${platform} direct API found ${parsedRows.length} results`);
              } catch (directErr: any) {
                directSearchFailed = true;
                console.warn(`[AuthorityCheck] direct API failed for platform=${platform}: ${directErr?.message}`);
              }
            }

            // ── You.com/Geekflare/Bing scrape path for platforms without a direct API ──
            if (parsedRows.length === 0) {
              const primaryProbe = probeQueries[0];

              const primaryResults = await scrapeSearchRaw(primaryProbe, 10).catch(() => []);

              for (const row of primaryResults) {
                if (!row.href || seenHref.has(row.href)) continue;
                seenHref.add(row.href);
                parsedRows.push(row);
              }

              // Try additional site: probes if primary returned nothing
              if (parsedRows.length === 0 && probeQueries.length > 1) {
                for (const altProbe of probeQueries.slice(1, 3)) {
                  try {
                    const altResults = await scrapeBingRaw(altProbe, 10);
                    for (const row of altResults) {
                      if (!row.href || seenHref.has(row.href)) continue;
                      seenHref.add(row.href);
                      parsedRows.push(row);
                    }
                    if (parsedRows.length > 0) break;
                  } catch { /* skip */ }
                }
              }

              // Final fallback: branded query WITHOUT site: operator, then filter to domain
              if (parsedRows.length === 0) {
                const brandQueries = [
                  `"${targetDomain || trimmedTarget}" ${domain}`,
                  ...(brandCtx.primaryName && brandCtx.primaryName.toLowerCase() !== (targetDomain || '').toLowerCase()
                    ? [`"${brandCtx.primaryName}" ${domain}`]
                    : []),
                ];
                for (const brandedQuery of brandQueries) {
                  try {
                    const brandedResults = await scrapeBingRaw(brandedQuery, 15);
                    const platformHost = domain.replace(/^www\./, '').toLowerCase();
                    for (const row of brandedResults) {
                      if (!row.href || seenHref.has(row.href)) continue;
                      try {
                        const resultHost = new URL(row.href).hostname.replace(/^www\./, '').toLowerCase();
                        if (!resultHost.includes(platformHost) && !platformHost.includes(resultHost)) continue;
                      } catch { continue; }
                      seenHref.add(row.href);
                      parsedRows.push(row);
                    }
                    if (parsedRows.length > 0) {
                      console.log(`[AuthorityCheck] Branded fallback for platform=${platform} found ${parsedRows.length} results`);
                      break;
                    }
                  } catch { /* skip */ }
                }
              }
            }

            // ── Google News RSS universal fallback (covers all 18 platforms) ──
            if (parsedRows.length === 0) {
              const rssQueries = [
                `site:${domain} ${targetDomain || trimmedTarget}`,
                ...(brandCtx.primaryName && brandCtx.primaryName.toLowerCase() !== (targetDomain || '').toLowerCase()
                  ? [`site:${domain} ${brandCtx.primaryName}`]
                  : []),
              ];
              for (const rssQuery of rssQueries) {
                try {
                  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(rssQuery)}&hl=en-US&gl=US&ceid=US:en`;
                  const rssResp = await fetchWithTimeout(rssUrl, 8000);
                  if (rssResp.ok) {
                    const xml = await rssResp.text();
                    const rssBlockRegex = /<item>([\s\S]*?)<\/item>/gi;
                    let rssBlock: RegExpExecArray | null;
                    const platformHost = domain.replace(/^www\./, '').toLowerCase();
                    while ((rssBlock = rssBlockRegex.exec(xml)) !== null) {
                      const block = rssBlock[1];
                      const titleMatch = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
                      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
                      // Try to extract actual article URL from description <a href="">
                      const descHrefMatch = block.match(/<description>[\s\S]*?href="(https?:\/\/[^"]+)"/i);

                      const rssTitle = titleMatch?.[1]?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() || '';
                      const rawLink = linkMatch?.[1]?.trim() || '';

                      // Prefer real platform URL from description over Google News redirect
                      let rssHref = rawLink;
                      if (descHrefMatch?.[1]) {
                        try {
                          const descHost = new URL(descHrefMatch[1]).hostname.replace(/^www\./, '').toLowerCase();
                          if (descHost.includes(platformHost) || platformHost.includes(descHost)) {
                            rssHref = descHrefMatch[1];
                          }
                        } catch { /* keep rawLink */ }
                      }

                      if (!rssTitle || !rssHref || seenHref.has(rssHref)) continue;
                      seenHref.add(rssHref);
                      parsedRows.push({ title: rssTitle, snippet: '', href: rssHref });
                    }
                    if (parsedRows.length > 0) {
                      console.log(`[AuthorityCheck] Google News RSS fallback for platform=${platform} found ${parsedRows.length} results`);
                    }
                  }
                } catch { /* skip */ }
                if (parsedRows.length > 0) break;
              }
            }

            // ── Filter results for brand relevance ──────────────────────
            const relevantRows = parsedRows.filter(row => {
              const accepted = isBrandRelevantResult(row, brandCtx);
              if (!accepted) {
                const s = scoreBrandRelevance(row, brandCtx);
                console.log(`[AuthorityCheck] REJECTED platform=${platform} score=${s} title="${row.title.slice(0, 60)}" url=${row.href.slice(0, 80)}`);
              }
              return accepted;
            });

            // ── Entity fingerprint second-pass filter ───────────────────
            let entityFilteredRows = relevantRows;
            let entityBlockedCount = 0;
            if (entityFingerprint && entityBlocklist.length > 0) {
              entityFilteredRows = relevantRows.filter(row => {
                const check = isEntityRelevant(
                  { title: row.title, snippet: row.snippet, url: row.href },
                  entityFingerprint,
                  entityBlocklist,
                );
                if (!check.relevant) {
                  entityBlockedCount++;
                  totalEntityBlockedCount++;
                  console.log(`[AuthorityCheck] ENTITY-BLOCKED platform=${platform} reason="${check.reason}" title="${row.title.slice(0, 60)}"`);
                }
                return check.relevant;
              });
            }

            if (relevantRows.length < parsedRows.length || entityBlockedCount > 0) {
              console.log(`[AuthorityCheck] platform=${platform} filtered ${parsedRows.length} -> ${relevantRows.length} brand-relevant -> ${entityFilteredRows.length} entity-verified`);
            } else {
              console.log(`[AuthorityCheck] platform=${platform} found ${entityFilteredRows.length} results (all relevant)`);
            }

            const items: AuthorityCitationItem[] = [];
            for (let index = 0; index < entityFilteredRows.length; index++) {
              const row = entityFilteredRows[index];
              const blob = `${row.title} ${row.snippet}`;
              const { nature, confidence } = classifyContentNature(blob);
              const authorityScore = scoreAuthority(platform, index + 1, row.snippet, row.title);

              const backlinkFound = !!targetDomain && (
                row.href.toLowerCase().includes(targetDomain) ||
                row.snippet.toLowerCase().includes(targetDomain) ||
                row.title.toLowerCase().includes(targetDomain)
              );

              items.push({
                platform,
                rank: index + 1,
                title: row.title,
                snippet: row.snippet,
                source_url: row.href,
                backlink_found: backlinkFound,
                authority_score: authorityScore,
                content_nature: nature,
                confidence: Number(confidence.toFixed(2)),
              });
            }

            const contentBreakdown: Record<ContentNature, number> = {
              spammy: 0,
              direct_promo: 0,
              organic_pain_solution: 0,
              neutral: 0,
            };
            items.forEach((item) => {
              contentBreakdown[item.content_nature] += 1;
            });

            const authorityScore = items.length
              ? Math.round(items.reduce((sum, item) => sum + item.authority_score, 0) / items.length)
              : 0;

            return {
              platform,
              authority_score: authorityScore,
              citation_count: items.length,
              backlink_count: items.filter((item) => item.backlink_found).length,
              content_breakdown: contentBreakdown,
              items,
              search_incomplete: directSearchFailed,
            };
          })
        );

        results.push(...batchResults);
      }

      return results;
    })();

    const allItems = platformSummaries.flatMap((p) => p.items);
    const overall = {
      authority_index: platformSummaries.length
        ? Math.round(platformSummaries.reduce((sum, p) => sum + p.authority_score, 0) / platformSummaries.length)
        : 0,
      total_citations: allItems.length,
      total_backlinks: allItems.filter((item) => item.backlink_found).length,
      spammy_count: allItems.filter((item) => item.content_nature === 'spammy').length,
      direct_promo_count: allItems.filter((item) => item.content_nature === 'direct_promo').length,
      organic_pain_solution_count: allItems.filter((item) => item.content_nature === 'organic_pain_solution').length,
    };

    const payload: AuthorityCheckResponse = {
      target: trimmedTarget,
      mode,
      official_domain: targetDomain || undefined,
      checked_at: new Date().toISOString(),
      platforms: platformSummaries,
      overall,
      audit: {
        policy: 'brag-style-citation-granular-v1',
        citation_density: Number(((overall.total_citations || 0) / Math.max(1, platforms.length)).toFixed(2)),
        refusal: overall.total_citations === 0,
        refusal_reason: overall.total_citations === 0 ? 'insufficient_evidence' : undefined,
        notes: [
          'Only externally discoverable evidence is scored.',
          'Search probes include direct entity/domain checks plus live product, service, and quotable-phrase lenses from the audited page.',
          'Each item is classified as spammy, direct promo, organic pain/solution, or neutral.',
          'Backlink signals are heuristic and should be confirmed manually for legal/compliance workflows.',
        ],
      },
      security: trustSignals.security ?? { https: false, hardening_score: 0, missing_header_count: 5 },
      phishing_risk: trustSignals.phishingRisk ?? { level: 'low' as const, reasons: [] },
      compliance: trustSignals.compliance ?? { detected_niche: 'general', required_signals: [], present_signals: [], missing_signals: [] },
      entity: entityFingerprint ? {
        fingerprint_active: true,
        anchor_score: computeAnchorScore(entityFingerprint),
        false_positives_blocked: totalEntityBlockedCount,
        brand_name: entityFingerprint.brand_name,
        canonical_domain: entityFingerprint.canonical_domain,
      } : {
        fingerprint_active: false,
        anchor_score: 0,
        false_positives_blocked: 0,
      },
    };

    // ── Cache write (fire-and-forget) ────────────────────────────────────
    try {
      const pool = getPool();
      await pool.query(
        `INSERT INTO authority_check_cache (user_id, cache_key, result) VALUES ($1, $2, $3)`,
        [userId, cacheKey, JSON.stringify(payload)]
      );
    } catch (cacheWriteErr: any) {
      console.warn('[AuthorityCheck] Cache write failed:', cacheWriteErr?.message);
    }

    // ── Record entity audit run (fire-and-forget) ────────────────────────
    if (entityFingerprint) {
      recordAuditRun(
        userId,
        'authority_check',
        platforms.length,
        allItems.length,
        totalEntityBlockedCount,
        computeAnchorScore(entityFingerprint),
        0,
      ).catch(err => console.warn('[AuthorityCheck] Audit run record failed:', err?.message));
    }

    return res.json({ success: true, report: payload });
  } catch (err: any) {
    console.error('[Citations] Authority granular check error:', err);
    return sendAiError(
      res,
      err,
      'Failed to run authority granular check',
      'AUTHORITY_CHECK_FAILED'
    );
  }
}

// POST /api/citations/generate-queries - Generate test queries for a URL
export async function generateTestQueries(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const { url, count = 10 } = req.body;

    if (!url) {
      return res.status(400).json({ error: 'URL is required' });
    }

    const apiKey = getServerApiKey();
    if (!apiKey) {
      return res.status(503).json({
        error: 'AI provider unavailable: key not configured',
        code: 'AI_PROVIDER_UNAVAILABLE',
      });
    }

    const queryBundle = await buildCitationQueryBundle({
      userId,
      workspaceId,
      rawUrl: String(url),
      count,
      apiKey,
    });
    if (!queryBundle) {
      return res.status(400).json({ error: 'URL is invalid or cannot be normalized' });
    }

    return res.json({
      success: true,
      identity: queryBundle.identity,
      query_source: 'system_generated',
      system_generated_queries: true,
      queries: queryBundle.queries,
      queries_with_intent: queryBundle.queriesWithIntent,
      top20_queries: queryBundle.top20Queries,
      query_suggestions: queryBundle.querySuggestions,
      industry: queryBundle.industry,
      topics: queryBundle.topics,
      fallback: queryBundle.fallback,
      provenance: queryGenerationProvenance(queryBundle.fallback),
      generating_model: queryBundle.generatingModel,
      worker_enrichment: queryBundle.workerEnrichment,
      coverage_diagnostics: queryBundle.coverageDiagnostics,
      prompt_mapping: queryBundle.promptMapping,
      gsc_verified: queryBundle.gscVerified,
      gsc_gaps: queryBundle.gscGaps,
      competitor_pages: queryBundle.competitorPages,
      citation_patterns: queryBundle.citationPatterns,
    });
  } catch (err: any) {
    console.error('[Citations] Generate queries error:', err);
    return sendAiError(res, err, 'Failed to generate queries', 'CITATION_QUERY_GENERATION_FAILED');
  }
}

// POST /api/citations/test - Start a citation test
export async function startCitationTest(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const { url, queries, platforms } = req.body;
    const querySource = normalizeCitationQuerySource(req.body?.query_source);
    const queryGenerationMeta = req.body?.query_generation && typeof req.body.query_generation === 'object'
      ? req.body.query_generation
      : null;

    if (!url || !queries || !Array.isArray(queries)) {
      return res.status(400).json({ error: 'URL and queries array required' });
    }

    const normalizedUrl = normalizePublicHttpUrl(String(url));
    if (!normalizedUrl.ok) {
      return res.status(400).json({ error: normalizedUrl.error, code: 'INVALID_URL' });
    }

    const user = (req as any).user;
    const tier: string = user.tier || 'observer';
    const { maxQueries, monthlyTestLimit } = getCitationLimits(tier);

    // Citation testing starts at Alignment. The route gate already enforces this;
    // repeat it here because a monthly limit of 0 below means "no cap".
    if (!meetsMinimumTier(tier as any, 'alignment')) {
      return res.status(403).json({
        error: 'Citation testing is included from the Alignment plan up.',
        code: 'TIER_REQUIRED',
        requiredTier: 'alignment',
      });
    }

    // Enforce monthly test cap for limited tiers
    if (monthlyTestLimit > 0) {
      const pool = getPool();
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);
      const { rows: usageRows } = await pool.query<{ count: string }>(
        `SELECT COUNT(*) AS count
         FROM citation_tests
         WHERE user_id = $1
           AND workspace_id IS NOT DISTINCT FROM $2
           AND created_at >= $3`,
        [userId, workspaceId, startOfMonth.toISOString()]
      );
      const usedThisMonth = parseInt(usageRows[0]?.count ?? '0', 10);
      if (usedThisMonth >= monthlyTestLimit) {
        return res.status(402).json({
          error: `Your ${tier} plan allows ${monthlyTestLimit} citation tests per month. Upgrade for more.`,
          code: 'MONTHLY_TEST_LIMIT_EXCEEDED',
          used: usedThisMonth,
          limit: monthlyTestLimit,
        });
      }
    }

    // Alignment free trial: 2 citation tests per week, 4 in total.
    const trialQuota = await checkCitationTrialQuota(userId);
    if (!trialQuota.allowed) {
      return res.status(402).json({
        error: trialQuota.error,
        code: trialQuota.code,
        used: trialQuota.usedTotal,
        used_this_week: trialQuota.usedThisWeek,
        limit: trialQuota.totalLimit,
        weekly_limit: trialQuota.weeklyLimit,
      });
    }

    const normalizedQueries = normalizeQueries(queries, maxQueries);

    if (!normalizedQueries.length) {
      return res.status(400).json({
        error: 'At least one valid query is required (3-220 chars each).',
        code: 'INVALID_QUERIES',
      });
    }

    if (normalizedQueries.length > maxQueries) {
      return res.status(403).json({
        error: `Your ${tier} plan allows ${maxQueries} queries per test. Upgrade for more.`,
        code: 'QUERY_LIMIT_EXCEEDED',
      });
    }

    // Tool credit gate - deducts credits if free monthly allowance exhausted
    const gate = await gateToolAction(userId, 'citation_query', user.tier || 'observer');
    if (!gate.allowed) {
      return res.status(402).json({
        error: gate.reason,
        code: 'CREDITS_REQUIRED',
        creditCost: gate.creditCost,
        creditsRemaining: gate.creditsRemaining,
      });
    }

    const apiKey = getServerApiKey();
    if (!apiKey) {
      return res.status(503).json({
        error: 'AI provider unavailable: key not configured',
        code: 'AI_PROVIDER_UNAVAILABLE',
      });
    }

    const pool = getPool();

    // Create citation test record
    const { rows: created } = await pool.query(
      `INSERT INTO citation_tests (user_id, workspace_id, url, queries, status, query_source, query_generation_meta)
       VALUES ($1, $2, $3, $4, 'pending', $5, $6)
       RETURNING id`,
      [
        userId,
        workspaceId,
        normalizedUrl.url,
        JSON.stringify(normalizedQueries),
        querySource,
        queryGenerationMeta ? JSON.stringify(queryGenerationMeta) : null,
      ]
    );

    const testId = created[0].id;

    // Start test asynchronously (don't wait for completion)
    runCitationTestAsync(
      testId,
      userId,
      workspaceId,
      normalizedUrl.url,
      normalizedQueries,
      platforms || ['chatgpt', 'perplexity', 'claude', 'google_ai'],
      apiKey,
    );

    // Check citation milestones in background
    checkCitationMilestones(userId).catch((e: any) => console.warn('[Citations] Milestone check failed:', e?.message));

    return res.json({
      success: true,
      test_id: testId,
      status: 'pending',
      query_source: querySource,
      message: 'Citation test started. Check status at /api/citations/test/:id',
      creditInfo: gate.creditCost > 0
        ? { creditCost: gate.creditCost, creditsRemaining: gate.creditsRemaining }
        : { freeUsesRemaining: gate.freeUsesRemaining },
    });
  } catch (err: any) {
    console.error('[Citations] Start test error:', err);
    return sendAiError(res, err, 'Failed to start citation test', 'CITATION_TEST_START_FAILED');
  }
}

export async function getCitationIdentity(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const rawUrl = String(req.query.url || req.body?.url || '').trim();
    if (!rawUrl) return res.status(400).json({ error: 'URL is required' });

    const identity = await resolveCitationIdentity(userId, rawUrl, workspaceId);
    if (!identity) {
      return res.status(400).json({ error: 'URL is invalid or cannot be normalized', code: 'INVALID_URL' });
    }

    return res.json({ success: true, identity });
  } catch (err: any) {
    console.error('[Citations] Identity error:', err);
    return res.status(500).json({ error: 'Failed to resolve citation identity' });
  }
}

export async function exportCitationTestCsv(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const testId = req.params.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, status, summary, results, created_at, completed_at, query_source
       FROM citation_tests
       WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3`,
      [testId, userId, workspaceId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Citation test not found' });

    const test = rows[0] as any;
    let parsedResults = test.results;
    if (typeof parsedResults === 'string') {
      try { parsedResults = JSON.parse(parsedResults); } catch { parsedResults = []; }
    }
    const results = parsedResults && !Array.isArray(parsedResults) && parsedResults.citations
      ? parsedResults.citations
      : Array.isArray(parsedResults) ? parsedResults : [];
    const summary = (test.summary && typeof test.summary === 'object') ? test.summary : {};

    const escapeCsv = (value: unknown) => {
      const raw = value === null || value === undefined ? '' : String(value);
      return /[",\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
    };

    const lines: string[] = [];
    lines.push(['test_id', test.id].map(escapeCsv).join(','));
    lines.push(['url', test.url].map(escapeCsv).join(','));
    lines.push(['status', test.status].map(escapeCsv).join(','));
    lines.push(['created_at', test.created_at].map(escapeCsv).join(','));
    lines.push(['completed_at', test.completed_at || ''].map(escapeCsv).join(','));
    lines.push(['total_queries', summary.total_queries ?? ''].map(escapeCsv).join(','));
    lines.push(['mention_rate', summary.mention_rate ?? ''].map(escapeCsv).join(','));
    lines.push(['avg_position', summary.avg_position ?? ''].map(escapeCsv).join(','));
    lines.push('');
    lines.push(['query', 'platform', 'mentioned', 'position', 'excerpt', 'competitors_mentioned'].join(','));

    for (const row of results) {
      lines.push([
        row?.query || '',
        row?.platform || '',
        row?.mentioned ? 'true' : 'false',
        row?.position ?? '',
        row?.excerpt || '',
        Array.isArray(row?.competitors_mentioned) ? row.competitors_mentioned.join(' | ') : '',
      ].map(escapeCsv).join(','));
    }

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=aivis-citation-test-${test.id}-${stamp}.csv`);
    return res.status(200).send(lines.join('\n'));
  } catch (err: any) {
    console.error('[Citations] Export CSV error:', err);
    return res.status(500).json({ error: 'Failed to export citation test CSV' });
  }
}

export async function listCitationPromptLedger(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const testId = String(req.query.test_id || '').trim() || null;
    const rawUrl = String(req.query.url || '').trim();
    const normalizedUrl = rawUrl ? normalizePublicHttpUrl(rawUrl) : null;

    if (rawUrl && (!normalizedUrl || !normalizedUrl.ok)) {
      return res.status(400).json({ error: 'Invalid URL filter', code: 'INVALID_URL' });
    }

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, citation_test_id, url, query, validation_status, platform, model_used, model_role,
              mentioned, position, evidence_excerpt, metadata, created_at, updated_at
       FROM citation_prompt_ledger
       WHERE user_id = $1
         AND citation_test_id IN (
           SELECT id FROM citation_tests WHERE user_id = $1 AND workspace_id IS NOT DISTINCT FROM $2
         )
         AND ($3::uuid IS NULL OR citation_test_id = $3::uuid)
         AND ($4::text IS NULL OR url = $4::text)
       ORDER BY created_at DESC
       LIMIT $5 OFFSET $6`,
      [userId, workspaceId, testId, normalizedUrl?.ok ? normalizedUrl.url : null, limit, offset]
    );

    return res.json({
      success: true,
      prompts: rows,
      limit,
      offset,
    });
  } catch (err: any) {
    console.error('[Citations] Prompt ledger list error:', err);
    return res.status(500).json({ error: 'Failed to fetch prompt ledger' });
  }
}

// Async test runner
async function runCitationTestAsync(
  testId: string,
  userId: string,
  workspaceId: string | null,
  url: string,
  queries: string[],
  platforms: Array<'chatgpt' | 'perplexity' | 'claude' | 'google_ai'>,
  apiKey: string
) {
  const pool = getPool();

  try {
    // Update status to running — scope to owning user to prevent cross-tenant mutation
    await pool.query(
      'UPDATE citation_tests SET status = $1 WHERE id = $2 AND user_id = $3',
      ['running', testId, userId]
    );

    // Get brand name, prefer entity fingerprint if set
    const entityFp = await getFingerprint(userId).catch(() => null);
    const auditRecord = await findLatestAuditForTarget(userId, url, workspaceId);
    const audit = auditRecord?.result;
    const identity = await resolveCitationIdentity(userId, url, workspaceId);
    const rawBrandName = entityFp?.brand_name || identity?.business_name || audit?.brand_entities?.[0] || extractDomainLabel(url);
    const brandName = (typeof rawBrandName === 'string' && rawBrandName.trim()) ? rawBrandName.trim() : extractDomainLabel(url) || 'unknown';

    // Build entity context for disambiguated citation prompts
    let entityDomain = '';
    try { entityDomain = new URL(url).hostname.replace(/^www\./, ''); } catch { /* skip */ }
    let kgDescription = '';
    try {
      const userKgApiKey = await getUserKgApiKey(userId).catch(() => null);
      const kgEntity = await resolveEntityFromKG(brandName, entityFp?.canonical_domain || entityDomain, { apiKey: userKgApiKey });
      if (kgEntity) {
        kgDescription = kgEntity.detailed_description || kgEntity.description || '';
        // Auto-populate KG ID on fingerprint if missing
        if (entityFp && !entityFp.google_kg_id && kgEntity.kg_id) {
          const fpPool = getPool();
          await fpPool.query(
            'UPDATE entity_fingerprints SET google_kg_id = $1, updated_at = NOW() WHERE user_id = $2 AND (google_kg_id IS NULL OR google_kg_id = \'\')',
            [kgEntity.kg_id, userId],
          ).catch(() => { /* non-fatal */ });
        }
      }
    } catch { /* KG lookup non-fatal */ }

    const entityContext = {
      brandName: brandName || undefined,
      domain: entityFp?.canonical_domain || entityDomain || undefined,
      description: kgDescription || (entityFp?.description_keywords?.length ? entityFp.description_keywords.join(', ') : undefined),
      niche: entityFp?.product_category || undefined,
    };

    // Load entity blocklist for false-positive filtering on results
    const entityBl = entityFp ? await getBlocklist(userId).catch(() => []) : [];

    // Get competitor URLs
    const { rows: competitors } = await pool.query(
      'SELECT competitor_url FROM competitor_tracking WHERE user_id = $1',
      [userId]
    );
    const competitorUrls = competitors.map((c: any) => c.competitor_url);

    const requestedPlatforms = Array.from(new Set((platforms || ALL_CITATION_PLATFORMS).filter((p): p is CitationPlatformKey =>
      (ALL_CITATION_PLATFORMS as readonly string[]).includes(String(p))
    )));
    const activePlatforms = requestedPlatforms.length > 0 ? requestedPlatforms : [...ALL_CITATION_PLATFORMS];

    // Run tests
    let results = await testMultipleQueries(
      queries,
      brandName,
      url,
      activePlatforms,
      competitorUrls,
      apiKey,
      (current, total) => {
        console.log(`[CitationTest ${testId}] Progress: ${current}/${total}`);
      },
      entityContext,
    );

    let summary = calculateCitationSummary(results);

    if (summary.mention_rate < 50) {
      const missingPlatforms = ALL_CITATION_PLATFORMS.filter((p) => !activePlatforms.includes(p));
      if (missingPlatforms.length > 0) {
        const expandedResults = await testMultipleQueries(
          queries,
          brandName,
          url,
          missingPlatforms,
          competitorUrls,
          apiKey,
          undefined,
          entityContext,
        );
        results = [...results, ...expandedResults];
        summary = calculateCitationSummary(results);
      }
    }

    // Store results
    const allCitationResults: AICitationResult[] = results.flatMap(r => r.results);

    // Collect web search presence data keyed by query
    const webSearchByQuery: Record<string, any> = {};
    const bingSearchByQuery: Record<string, any> = {};
    const ddgSearchByQuery: Record<string, any> = {};
    const braveSearchByQuery: Record<string, any> = {};
    const wikipediaSearchByQuery: Record<string, any> = {};
    const yahooSearchByQuery: Record<string, any> = {};
    for (const r of results) {
      if (r.web_search) {
        webSearchByQuery[r.query] = r.web_search;
      }
      if (r.bing_search) {
        bingSearchByQuery[r.query] = r.bing_search;
      }
      if (r.ddg_search) {
        ddgSearchByQuery[r.query] = r.ddg_search;
      }
      if (r.brave_search) {
        braveSearchByQuery[r.query] = r.brave_search;
      }
      if ((r as any).wikipedia_search) {
        wikipediaSearchByQuery[r.query] = (r as any).wikipedia_search;
      }
      if ((r as any).yahoo_search) {
        yahooSearchByQuery[r.query] = (r as any).yahoo_search;
      }
    }

    // QUEUE-ROUTED: Enqueue all citation results for persistent, isolated processing
    // This decouples HTTP response from DB write lifecycle, enables retry/DLQ, and enforces supervision
    for (const citationResult of allCitationResults) {
      const excerpt = citationResult.excerpt || '';
      const query = citationResult.query || '';

      // --- Strengthened false-positive detection ---
      // A result is a false positive when any of the following conditions hold:
      //   1. Entity blocklist match (entity name collision with a known false entity)
      //   2. The excerpt contains a negative mention context ("could not find X", etc.)
      //   3. The site was "mentioned" but the excerpt has no substantive support
      //      (too short, no brand/host hit, no meaningful verbs)
      //   4. Low quality score on a claimed mention (mention_quality_score < 15)
      const blocklistHit = entityFp && entityBl.length > 0
        ? matchesBlocklist(`${excerpt} ${query}`, entityBl).blocked
        : false;

      const negativeContext = citationResult.mentioned
        ? containsNegativeMentionContext(excerpt.toLowerCase(), brandName, entityDomain)
        : false;

      const lacksSubstantiveSupport = citationResult.mentioned
        ? !excerptHasSubstantiveSupport(excerpt, brandName, entityDomain)
        : false;

      const qualityScore = computeMentionQuality(
        Boolean(citationResult.mentioned),
        Number(citationResult.position || 0),
        String(excerpt),
      );
      const lowQualityMention = Boolean(citationResult.mentioned) && qualityScore < 15;

      const isFalsePositive = blocklistHit || negativeContext || lacksSubstantiveSupport || lowQualityMention;

      // Build prompt ledger data (calculated here but sent through queue)
      const promptText = buildCitationPrompt(citationResult.query);
      const promptHash = createHash('sha256')
        .update(`${url}::${citationResult.query}::${promptText}`)
        .digest('hex');

      const resultData: CitationResultData = {
        citationTestId: testId,
        userId,
        url,
        query: citationResult.query,
        platform: citationResult.platform,
        mentioned: citationResult.mentioned,
        position: citationResult.position,
        excerpt,
        competitorsMentioned: Array.isArray(citationResult.competitors_mentioned)
          ? citationResult.competitors_mentioned
          : [],
        mentionQualityScore: qualityScore,
        isFalsePositive,
        modelUsed: citationResult.model_used,
        modelRole: citationResult.model_role,
        traceId: undefined,
      };

      const promptLedgerData: CitationPromptLedgerData = {
        citationTestId: testId,
        userId,
        url,
        query: citationResult.query,
        promptText,
        promptHash,
        platform: citationResult.platform,
        modelUsed: citationResult.model_used,
        modelRole: citationResult.model_role,
        mentioned: citationResult.mentioned,
        position: citationResult.position,
        evidenceExcerpt: String(citationResult.excerpt || '').slice(0, 2000),
        competitorsMentioned: Array.isArray(citationResult.competitors_mentioned)
          ? citationResult.competitors_mentioned
          : [],
        createdAt: citationResult.created_at || new Date().toISOString(),
        mentionRateAtWrite: summary.mention_rate,
      };

      // Enqueue for asynchronous, supervised, retryable persistence
      try {
        await enqueueCitationResult(resultData, promptLedgerData);
      } catch (enqueueErr: any) {
        console.warn(
          `[CitationTest ${testId}] Failed to enqueue result (${citationResult.query}/${citationResult.platform}):`,
          enqueueErr?.message || String(enqueueErr),
        );
        // Don't fail the whole test if a single result enqueue fails, continue with others
      }
    }

    // Update test as completed
    const storedPayload = {
      citations: allCitationResults,
      web_search_by_query: Object.keys(webSearchByQuery).length > 0 ? webSearchByQuery : undefined,
      bing_search_by_query: Object.keys(bingSearchByQuery).length > 0 ? bingSearchByQuery : undefined,
      ddg_search_by_query: Object.keys(ddgSearchByQuery).length > 0 ? ddgSearchByQuery : undefined,
      brave_search_by_query: Object.keys(braveSearchByQuery).length > 0 ? braveSearchByQuery : undefined,
      wikipedia_search_by_query: Object.keys(wikipediaSearchByQuery).length > 0 ? wikipediaSearchByQuery : undefined,
      yahoo_search_by_query: Object.keys(yahooSearchByQuery).length > 0 ? yahooSearchByQuery : undefined,
    };
    await pool.query(
      `UPDATE citation_tests SET status = $1, results = $2, summary = $3, completed_at = NOW() WHERE id = $4 AND user_id = $5`,
      ['completed', JSON.stringify(storedPayload), JSON.stringify(summary), testId, userId]
    );

    console.log(`[CitationTest ${testId}] Completed successfully`);

    // Bix Visibility Analyst: turn citation gained/lost movement into user-facing
    // alerts with BRAG evidence IDs (non-fatal, fire-and-forget).
    void generateBixInsights(userId, url).catch((bixErr: any) =>
      console.warn('[CitationTest] Bix insight generation failed (non-fatal):', bixErr?.message),
    );

    // Record trend snapshot for sparkline (non-fatal)
    try {
      const mentionedCount = allCitationResults.filter(r => r.mentioned).length;
      await recordMentionTrendSnapshot(
        userId, url, testId,
        summary.mention_rate,
        allCitationResults.length,
        mentionedCount,
        summary.platforms
      );
    } catch (trendErr: any) {
      console.warn('[CitationTest] Trend snapshot failed (non-fatal):', trendErr?.message);
    }
  } catch (err: any) {
    console.error(`[CitationTest ${testId}] Error:`, err);

    // Update test as failed — scope to owning user
    await pool.query(
      `UPDATE citation_tests SET status = $1, results = $2 WHERE id = $3 AND user_id = $4`,
      ['failed', JSON.stringify({ error: err.message }), testId, userId]
    );
  }
}

// GET /api/citations/test/:id - Get citation test status/results
export async function getCitationTest(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const testId = req.params.id;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, status, summary, results, queries, query_source, query_generation_meta,
              created_at, completed_at
       FROM citation_tests
       WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3`,
      [testId, userId, workspaceId]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Citation test not found' });
    }

    const test = rows[0];

    // Backward-compat: results can be either the new {citations, web_search_by_query} envelope
    // or the legacy flat AICitationResult[] array.
    let parsedResults = test.results;
    if (typeof parsedResults === 'string') {
      try { parsedResults = JSON.parse(parsedResults); } catch { parsedResults = []; }
    }

    let citations: any[];
    let webSearchByQuery: Record<string, any> | undefined;
    let bingSearchByQuery: Record<string, any> | undefined;
    let ddgSearchByQuery: Record<string, any> | undefined;
    let braveSearchByQuery: Record<string, any> | undefined;
    let wikipediaSearchByQuery: Record<string, any> | undefined;
    let yahooSearchByQuery: Record<string, any> | undefined;
    if (parsedResults && !Array.isArray(parsedResults) && parsedResults.citations) {
      citations = parsedResults.citations;
      webSearchByQuery = parsedResults.web_search_by_query;
      bingSearchByQuery = parsedResults.bing_search_by_query;
      ddgSearchByQuery = parsedResults.ddg_search_by_query;
      braveSearchByQuery = parsedResults.brave_search_by_query;
      wikipediaSearchByQuery = parsedResults.wikipedia_search_by_query;
      yahooSearchByQuery = parsedResults.yahoo_search_by_query;
    } else if (parsedResults && !Array.isArray(parsedResults) && parsedResults.error) {
      // Failed test, propagate error string to the client
      citations = [];
    } else {
      citations = Array.isArray(parsedResults) ? parsedResults : [];
    }

    // Surface the stored error message for failed tests
    const failedError = (test.status === 'failed' && parsedResults?.error)
      ? String(parsedResults.error).slice(0, 200)
      : undefined;

    return res.json({
      success: true,
      test: {
        id: test.id,
        url: test.url,
        queries: test.queries,
        query_source: test.query_source,
        query_generation: test.query_generation_meta,
        status: test.status,
        ...(failedError ? { error: failedError } : {}),
        results: citations,
        web_search_by_query: webSearchByQuery,
        bing_search_by_query: bingSearchByQuery,
        ddg_search_by_query: ddgSearchByQuery,
        brave_search_by_query: braveSearchByQuery,
        wikipedia_search_by_query: wikipediaSearchByQuery,
        yahoo_search_by_query: yahooSearchByQuery,
        summary: test.summary,
        created_at: test.created_at,
        completed_at: test.completed_at,
      },
    });
  } catch (err: any) {
    console.error('[Citations] Get test error:', err);
    return res.status(500).json({ error: 'Failed to fetch citation test' });
  }
}

// GET /api/citations/tests - List all citation tests for user
export async function listCitationTests(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, url, status, summary, query_source, created_at, completed_at
       FROM citation_tests
       WHERE user_id = $1
         AND workspace_id IS NOT DISTINCT FROM $2
       ORDER BY created_at DESC
       LIMIT $3 OFFSET $4`,
      [userId, workspaceId, limit, offset]
    );

    const { rows: countResult } = await pool.query(
      'SELECT COUNT(*) as total FROM citation_tests WHERE user_id = $1 AND workspace_id IS NOT DISTINCT FROM $2',
      [userId, workspaceId]
    );

    return res.json({
      success: true,
      tests: rows,
      total: Number(countResult[0]?.total || 0),
      limit,
      offset,
    });
  } catch (err: any) {
    console.error('[Citations] List tests error:', err);
    return res.status(500).json({ error: 'Failed to list citation tests' });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// QUERY PACK MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════

export async function createQueryPack(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const { name, description, queries, tags = [], client_name } = req.body;

    if (!name || !Array.isArray(queries) || queries.length === 0) {
      return res.status(400).json({
        error: 'name and non-empty queries array required',
        code: 'INVALID_PACK',
      });
    }

    const normalizedQueries = normalizeQueries(queries, 500);

    const pool = getPool();
    const { rows } = await pool.query(
      `INSERT INTO query_packs (user_id, workspace_id, name, description, queries, tags, client_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [userId, workspaceId, name, description || null, JSON.stringify(normalizedQueries), tags, client_name || null]
    );

    const pack = rows[0];

    return res.json({
      success: true,
      pack: {
        id: pack.id,
        name: pack.name,
        description: pack.description,
        queries: safeParseJson(pack.queries, []),
        tags: pack.tags,
        client_name: pack.client_name,
        execution_count: pack.execution_count,
        created_at: pack.created_at,
      },
    });
  } catch (err: any) {
    console.error('[Citations] Create pack error:', err);
    return res.status(500).json({ error: 'Failed to create query pack' });
  }
}

export async function listQueryPacks(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, name, description, queries, tags, client_name, execution_count, last_executed_at, created_at, updated_at
       FROM query_packs
       WHERE user_id = $1
         AND workspace_id IS NOT DISTINCT FROM $2
       ORDER BY updated_at DESC
       LIMIT $3 OFFSET $4`,
      [userId, workspaceId, limit, offset]
    );

    const { rows: countResult } = await pool.query(
      'SELECT COUNT(*) as total FROM query_packs WHERE user_id = $1 AND workspace_id IS NOT DISTINCT FROM $2',
      [userId, workspaceId]
    );

    const packs = rows.map((p: any) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      queries: safeParseJson(p.queries, []),
      tags: p.tags,
      client_name: p.client_name,
      execution_count: p.execution_count,
      last_executed_at: p.last_executed_at,
      created_at: p.created_at,
      updated_at: p.updated_at,
    }));

    return res.json({
      success: true,
      packs,
      total: Number(countResult[0]?.total || 0),
    });
  } catch (err: any) {
    console.error('[Citations] List packs error:', err);
    return res.status(500).json({ error: 'Failed to list query packs' });
  }
}

export async function getQueryPack(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const packId = req.params.id;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const pool = getPool();
    const { rows } = await pool.query(
      'SELECT * FROM query_packs WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3',
      [packId, userId, workspaceId]
    );

    if (!rows.length) return res.status(404).json({ error: 'Query pack not found' });

    const p = rows[0];

    return res.json({
      success: true,
      pack: {
        id: p.id,
        name: p.name,
        description: p.description,
        queries: safeParseJson(p.queries, []),
        tags: p.tags,
        client_name: p.client_name,
        execution_count: p.execution_count,
        last_executed_at: p.last_executed_at,
        created_at: p.created_at,
        updated_at: p.updated_at,
      },
    });
  } catch (err: any) {
    console.error('[Citations] Get pack error:', err);
    return res.status(500).json({ error: 'Failed to get query pack' });
  }
}

export async function updateQueryPack(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const packId = req.params.id;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const { name, description, queries, tags, client_name } = req.body;
    const pool = getPool();

    const { rows: existing } = await pool.query(
      'SELECT id FROM query_packs WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3',
      [packId, userId, workspaceId]
    );

    if (!existing.length) return res.status(404).json({ error: 'Query pack not found' });

    const normalizedQueries = queries ? normalizeQueries(queries, 500) : undefined;
    const updates: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(sanitizeHtmlServer(String(name)));
    }
    if (description !== undefined) {
      updates.push(`description = $${paramIndex++}`);
      values.push(description ? sanitizeHtmlServer(String(description)) : null);
    }
    if (normalizedQueries) {
      updates.push(`queries = $${paramIndex++}`);
      values.push(JSON.stringify(normalizedQueries));
    }
    if (tags !== undefined) {
      updates.push(`tags = $${paramIndex++}`);
      values.push(tags);
    }
    if (client_name !== undefined) {
      updates.push(`client_name = $${paramIndex++}`);
      values.push(client_name ? sanitizeHtmlServer(String(client_name)) : null);
    }

    if (updates.length === 0) {
      return res.json({ success: true, message: 'No updates provided' });
    }

    updates.push(`updated_at = NOW()`);
    values.push(packId, userId, workspaceId);

    const { rows } = await pool.query(
      `UPDATE query_packs SET ${updates.join(', ')} WHERE id = $${paramIndex++} AND user_id = $${paramIndex++} AND workspace_id IS NOT DISTINCT FROM $${paramIndex} RETURNING *`,
      values
    );

    const p = rows[0];

    return res.json({
      success: true,
      pack: {
        id: p.id,
        name: p.name,
        description: p.description,
        queries: safeParseJson(p.queries, []),
        tags: p.tags,
        client_name: p.client_name,
        execution_count: p.execution_count,
        updated_at: p.updated_at,
      },
    });
  } catch (err: any) {
    console.error('[Citations] Update pack error:', err);
    return res.status(500).json({ error: 'Failed to update query pack' });
  }
}

export async function deleteQueryPack(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const packId = req.params.id;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const pool = getPool();
    const { rows } = await pool.query(
      'DELETE FROM query_packs WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3 RETURNING id',
      [packId, userId, workspaceId]
    );

    if (!rows.length) return res.status(404).json({ error: 'Query pack not found' });

    return res.json({ success: true, message: 'Query pack deleted' });
  } catch (err: any) {
    console.error('[Citations] Delete pack error:', err);
    return res.status(500).json({ error: 'Failed to delete query pack' });
  }
}

export async function executeQueryPack(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const packId = req.params.id;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const { url, platforms } = req.body;

    if (!url) {
      return res.status(400).json({ error: 'URL is required' });
    }

    const normalizedUrl = normalizePublicHttpUrl(String(url));
    if (!normalizedUrl.ok) {
      return res.status(400).json({ error: normalizedUrl.error, code: 'INVALID_URL' });
    }

    const pool = getPool();

    // Verify pack ownership
    const { rows: packRows } = await pool.query(
      'SELECT queries, execution_count FROM query_packs WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3',
      [packId, userId, workspaceId]
    );

    if (!packRows.length) return res.status(404).json({ error: 'Query pack not found' });

    const pack = packRows[0];
    const queries = safeParseJson(pack.queries, [] as string[]);

    // Start citation test with pack queries
    const user = (req as any).user;
    const { maxQueries } = getCitationLimits(user.tier || 'observer');
    const normalizedQueries = normalizeQueries(queries, maxQueries);

    if (!normalizedQueries.length) {
      return res.status(400).json({ error: 'Pack has no valid queries', code: 'INVALID_QUERIES' });
    }

    const apiKey = getServerApiKey();
    if (!apiKey) {
      return res.status(503).json({
        error: 'AI provider unavailable: key not configured',
        code: 'AI_PROVIDER_UNAVAILABLE',
      });
    }

    // Alignment free trial: 2 citation tests per week, 4 in total.
    const trialQuota = await checkCitationTrialQuota(userId);
    if (!trialQuota.allowed) {
      return res.status(402).json({
        error: trialQuota.error,
        code: trialQuota.code,
        used: trialQuota.usedTotal,
        used_this_week: trialQuota.usedThisWeek,
        limit: trialQuota.totalLimit,
        weekly_limit: trialQuota.weeklyLimit,
      });
    }

    // Create citation test
    const { rows: created } = await pool.query(
      `INSERT INTO citation_tests (user_id, workspace_id, url, queries, status, query_source, query_generation_meta)
       VALUES ($1, $2, $3, $4, 'pending', 'user_authored', $5)
       RETURNING id`,
      [
        userId,
        workspaceId,
        normalizedUrl.url,
        JSON.stringify(normalizedQueries),
        JSON.stringify({
          query_pack_id: packId,
          data_scope: 'workspace_private',
          tenant_boundary: 'workspace_id',
        }),
      ]
    );

    const testId = created[0].id;

    // Record pack execution
    await pool.query(
      `INSERT INTO query_pack_executions (query_pack_id, citation_test_id)
       VALUES ($1, $2)`,
      [packId, testId]
    );

    // Update pack execution count — scope to owning user/workspace
    await pool.query(
      `UPDATE query_packs SET execution_count = execution_count + 1, last_executed_at = NOW() WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3`,
      [packId, userId, workspaceId]
    );

    // Start test asynchronously
    runCitationTestAsync(
      testId,
      userId,
      workspaceId,
      normalizedUrl.url,
      normalizedQueries,
      platforms || ['chatgpt', 'perplexity', 'claude', 'google_ai'],
      apiKey
    );

    return res.json({
      success: true,
      test_id: testId,
      status: 'pending',
      message: 'Query pack test started',
    });
  } catch (err: any) {
    console.error('[Citations] Execute pack error:', err);
    return sendAiError(res, err, 'Failed to execute query pack', 'QUERY_PACK_EXECUTION_FAILED');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// CITATION EVIDENCE MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════

export async function getCitationEvidence(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const testId = req.params.testId;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const pool = getPool();

    // Verify test ownership
    const { rows: testRows } = await pool.query(
      'SELECT id FROM citation_tests WHERE id = $1 AND user_id = $2 AND workspace_id IS NOT DISTINCT FROM $3',
      [testId, userId, workspaceId]
    );

    if (!testRows.length) return res.status(404).json({ error: 'Citation test not found' });

    // Get high-confidence evidences (only mentioned citations, position <= 5)
    const { rows: evidences } = await pool.query(
      `SELECT e.*, cr.query, cr.platform, cr.position, cr.excerpt, cr.mentioned
       FROM citation_evidences e
       JOIN citation_results cr ON cr.id = e.citation_result_id
       WHERE cr.citation_test_id = $1 AND cr.mentioned = true AND cr.position <= 5
       ORDER BY e.confidence_score DESC, cr.position ASC`,
      [testId]
    );

    const results = evidences.map((e: any) => ({
      id: e.id,
      evidence_key: e.evidence_key,
      query: e.query,
      platform: e.platform,
      position: e.position,
      excerpt: e.excerpt,
      confidence_score: Number(e.confidence_score),
      curated: e.curated,
      curation_note: e.curation_note,
      starred: e.starred,
      rev_cite_suggestions: safeParseJson(e.rev_cite_suggestions, []),
    }));

    return res.json({
      success: true,
      evidences: results,
      total: results.length,
    });
  } catch (err: any) {
    console.error('[Citations] Get evidence error:', err);
    return res.status(500).json({ error: 'Failed to fetch citation evidence' });
  }
}

export async function curateEvidence(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const evidenceId = req.params.id;
    const { starred, curated, curation_note } = req.body;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const pool = getPool();

    // Verify evidence ownership via test ownership
    const { rows: verify } = await pool.query(
      `SELECT e.id FROM citation_evidences e
       JOIN citation_results cr ON cr.id = e.citation_result_id
       JOIN citation_tests ct ON ct.id = cr.citation_test_id
       WHERE e.id = $1 AND ct.user_id = $2 AND ct.workspace_id IS NOT DISTINCT FROM $3`,
      [evidenceId, userId, workspaceId]
    );

    if (!verify.length) return res.status(404).json({ error: 'Evidence not found' });

    const updates: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (starred !== undefined) {
      updates.push(`starred = $${paramIndex++}`);
      values.push(starred);
    }
    if (curated !== undefined) {
      updates.push(`curated = $${paramIndex++}`);
      values.push(curated);
    }
    if (curation_note !== undefined) {
      updates.push(`curation_note = $${paramIndex++}`);
      values.push(curation_note ? sanitizeHtmlServer(String(curation_note)) : null);
    }

    if (updates.length === 0) {
      return res.json({ success: true, message: 'No updates provided' });
    }

    updates.push(`updated_at = NOW()`);
    values.push(evidenceId);

    const { rows } = await pool.query(
      `UPDATE citation_evidences SET ${updates.join(', ')} WHERE id = $${paramIndex++} RETURNING *`,
      values
    );

    return res.json({
      success: true,
      evidence: rows[0],
    });
  } catch (err: any) {
    console.error('[Citations] Curate evidence error:', err);
    return res.status(500).json({ error: 'Failed to curate evidence' });
  }
}

export async function getRevCiteSuggestions(req: Request, res: Response) {
  try {
    const userId = (req as any).user?.id;
    const evidenceId = req.params.id;

    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const workspaceId = getWorkspaceId(req);

    const pool = getPool();

    // Get evidence with original query
    const { rows: evidence } = await pool.query(
      `SELECT e.*, cr.query, cr.excerpt
       FROM citation_evidences e
       JOIN citation_results cr ON cr.id = e.citation_result_id
       JOIN citation_tests ct ON ct.id = cr.citation_test_id
       WHERE e.id = $1 AND ct.user_id = $2 AND ct.workspace_id IS NOT DISTINCT FROM $3`,
      [evidenceId, userId, workspaceId]
    );

    if (!evidence.length) return res.status(404).json({ error: 'Evidence not found' });

    const ev = evidence[0];
    const originalQuery = ev.query;
    const excerpt = ev.excerpt;

    // Generate Rev-Cite suggestions (alternative queries with similar intent but less competitive)
    const suggestions = generateRevCiteSuggestions(originalQuery, excerpt);

    // Store suggestions — re-assert ownership via JOIN to prevent cross-tenant write
    await pool.query(
      `UPDATE citation_evidences e
       SET rev_cite_suggestions = $1
       FROM citation_results cr
       JOIN citation_tests ct ON ct.id = cr.citation_test_id
       WHERE e.id = $2 AND e.citation_result_id = cr.id AND ct.user_id = $3 AND ct.workspace_id IS NOT DISTINCT FROM $4`,
      [JSON.stringify(suggestions), evidenceId, userId, workspaceId]
    );

    return res.json({
      success: true,
      original_query: originalQuery,
      suggestions,
    });
  } catch (err: any) {
    console.error('[Citations] Get Rev-Cite error:', err);
    return res.status(500).json({ error: 'Failed to generate Rev-Cite suggestions' });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════

function generateRevCiteSuggestions(
  originalQuery: string,
  excerpt: string
): Array<{ query: string; rationale: string; expected_competition: 'low' | 'medium' | 'high'; intent_alignment: number }> {
  const suggestions: Array<{ query: string; rationale: string; expected_competition: 'low' | 'medium' | 'high'; intent_alignment: number }> = [];

  // Variation 1: Focus on specific problem/pain point (less competitive)
  const problemVariation = `how to ${originalQuery.replace(/^(how|what|why|when)\s+/i, '').toLowerCase()}`;
  suggestions.push({
    query: problemVariation,
    rationale: 'Problem-focused variation targets users seeking solutions',
    expected_competition: 'low',
    intent_alignment: 0.85,
  });

  // Variation 2: Long-tail, conversational version
  const conversationalVariation = `${originalQuery.toLowerCase()} for beginners`;
  suggestions.push({
    query: conversationalVariation,
    rationale: 'Long-tail version attracts learners with less competition',
    expected_competition: 'low',
    intent_alignment: 0.8,
  });

  // Variation 3: Use domain-specific terminology from excerpt
  const domainTerms = extractDomainTerms(excerpt);
  if (domainTerms.length > 0) {
    const domainVariation = `${originalQuery} ${domainTerms[0]}`.toLowerCase();
    suggestions.push({
      query: domainVariation,
      rationale: `Incorporates domain terminology (${domainTerms[0]}) for niche targeting`,
      expected_competition: 'medium',
      intent_alignment: 0.88,
    });
  }

  // Variation 4: Question-format for FAQ/PAA targeting
  if (!originalQuery.toLowerCase().startsWith('what') && !originalQuery.toLowerCase().startsWith('how')) {
    const questionVariation = `what is ${originalQuery.toLowerCase()}?`;
    suggestions.push({
      query: questionVariation,
      rationale: 'Question format targets People Also Ask and FAQ snippets',
      expected_competition: 'medium',
      intent_alignment: 0.75,
    });
  }

  return suggestions.slice(0, 4);
}

function extractDomainTerms(excerpt: string): string[] {
  // Extract capitalized terms (likely domain-specific)
  const matches = excerpt.match(/\b[A-Z][a-z]+(?:\s[A-Z][a-z]+)*\b/g);
  return matches ? matches.slice(0, 2) : [];
}

// ═══════════════════════════════════════════════════════════════════════════
// NICHE COMPETITIVE RANKING  (Signal+)
// ═══════════════════════════════════════════════════════════════════════════

export async function runNicheRankingHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });
  const workspaceId = getWorkspaceId(req);

  const apiKey = getServerApiKey();
  if (!apiKey) return res.status(503).json({ error: 'AI service unavailable' });

  const { url, brand_name, niche, niche_keywords } = req.body as {
    url: string;
    brand_name?: string;
    niche?: string;
    niche_keywords?: string[];
  };

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'url is required' });
  }

  const targetUrl = normalizeUrl(url);
  if (!targetUrl) return res.status(400).json({ error: 'Invalid URL' });

  // Derive brand name from provided value or audit history
  let resolvedBrand = String(brand_name || '').trim();
  if (!resolvedBrand) {
    const identity = await resolveCitationIdentity(user.id, targetUrl, workspaceId).catch(() => null);
    resolvedBrand = identity?.business_name || extractDomainLabel(targetUrl);
  }

  const resolvedNiche = String(niche || '').trim() || 'SaaS tools and productivity software';
  const resolvedKeywords: string[] = Array.isArray(niche_keywords)
    ? niche_keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
    : [];

  const result = await runNicheRanking({
    targetUrl,
    brandName: resolvedBrand,
    niche: resolvedNiche,
    nicheKeywords: resolvedKeywords,
    apiKey,
    userId: user.id,
  });

  if (!result) {
    return res.status(503).json({ error: 'Niche ranking failed - all AI models unavailable' });
  }

  return res.json({ ranking: result });
}

export async function getNicheRankingHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const { id } = req.params as { id: string };
  const result = await getNicheRankingById(id, user.id).catch(() => null);
  if (!result) return res.status(404).json({ error: 'Ranking not found' });
  return res.json({ ranking: result });
}

export async function getLatestNicheRankingHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String(req.query.url || '');
  if (!rawUrl) return res.status(400).json({ error: 'url query param required' });

  const targetUrl = normalizeUrl(rawUrl);
  if (!targetUrl) return res.status(400).json({ error: 'Invalid URL' });

  const result = await getLatestNicheRanking(user.id, targetUrl).catch(() => null);
  return res.json({ ranking: result ?? null });
}

export async function listNicheRankingsHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const limit = Math.min(parseInt(String(req.query.limit ?? '20'), 10), 100);
  const results = await listNicheRankings(user.id, limit).catch(() => []);
  return res.json({ rankings: results });
}

// ═══════════════════════════════════════════════════════════════════════════
// CITATION SCHEDULED JOBS  (Signal+)
// ═══════════════════════════════════════════════════════════════════════════

export async function createScheduledJobHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const { url, niche, niche_keywords, interval_hours } = req.body as {
    url: string;
    niche?: string;
    niche_keywords?: string[];
    interval_hours?: number;
  };

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'url is required' });
  }

  const targetUrl = normalizeUrl(url);
  if (!targetUrl) return res.status(400).json({ error: 'Invalid URL' });

  const hours = typeof interval_hours === 'number' ? interval_hours : 24;
  if (hours < 1 || hours > 8760) {
    return res.status(400).json({ error: 'interval_hours must be between 1 and 8760' });
  }

  const keywords: string[] = Array.isArray(niche_keywords)
    ? niche_keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
    : [];

  const job = await createScheduledJob({
    userId: user.id,
    targetUrl,
    niche: typeof niche === 'string' ? niche.trim() : undefined,
    nicheKeywords: keywords,
    intervalHours: hours,
  }).catch((err: Error) => {
    console.error('[Citations] createScheduledJob failed:', err.message);
    return null;
  });

  if (!job) return res.status(500).json({ error: 'Failed to create scheduled job' });
  return res.status(201).json({ job });
}

export async function listScheduledJobsHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });
  const jobs = await listScheduledJobs(user.id).catch(() => []);
  return res.json({ jobs });
}

export async function getScheduledJobHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });
  const id = String(req.params.id || '');
  const job = await getScheduledJob(id, user.id).catch(() => null);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  return res.json({ job });
}

export async function toggleScheduledJobHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const id = String(req.params.id || '');
  const isActive = Boolean((req.body as any)?.is_active);
  const job = await toggleScheduledJob(id, user.id, isActive).catch(() => null);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  return res.json({ job });
}

export async function deleteScheduledJobHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });
  const id = String(req.params.id || '');
  const deleted = await deleteScheduledJob(id, user.id).catch(() => false);
  if (!deleted) return res.status(404).json({ error: 'Job not found' });
  return res.status(204).send();
}

export async function updateScheduledJobIntervalHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const id = String(req.params.id || '');
  const hours = Number((req.body as any)?.interval_hours);
  if (!Number.isFinite(hours) || hours < 1 || hours > 8760) {
    return res.status(400).json({ error: 'interval_hours must be between 1 and 8760' });
  }

  const job = await updateScheduledJobInterval(id, user.id, hours).catch(() => null);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  return res.json({ job });
}

// ─── Citation Intelligence Handlers ──────────────────────────────────────────

type CitationCoveragePoint = {
  date: string;
  cited: number;
  total: number;
  rate_pct: number;
};

type CompetitorSharePoint = {
  competitor: string;
  mentions: number;
  share_pct: number;
};

function safeNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, next) => sum + next, 0) / values.length;
}

function buildCausalInsights(input: {
  recentCitationRate: number;
  previousCitationRate: number;
  recentTrustScore: number | null;
  previousTrustScore: number | null;
  aiCrawlerHitsRecent: number | null;
  aiCrawlerHitsPrevious: number | null;
}): Array<{ hypothesis: string; evidence: string; confidence: 'low' | 'medium' | 'high' }> {
  const insights: Array<{ hypothesis: string; evidence: string; confidence: 'low' | 'medium' | 'high' }> = [];

  const citationDelta = input.recentCitationRate - input.previousCitationRate;
  const trustDelta = input.recentTrustScore !== null && input.previousTrustScore !== null
    ? input.recentTrustScore - input.previousTrustScore
    : null;

  if (citationDelta > 3) {
    insights.push({
      hypothesis: 'Citation coverage is improving in recent runs.',
      evidence: `Recent citation rate is ${input.recentCitationRate.toFixed(1)}% vs ${input.previousCitationRate.toFixed(1)}% previously.`,
      confidence: citationDelta > 10 ? 'high' : 'medium',
    });
  } else if (citationDelta < -3) {
    insights.push({
      hypothesis: 'Citation coverage has regressed and may need remediation.',
      evidence: `Recent citation rate is ${input.recentCitationRate.toFixed(1)}% vs ${input.previousCitationRate.toFixed(1)}% previously.`,
      confidence: citationDelta < -10 ? 'high' : 'medium',
    });
  }

  if (trustDelta !== null && Math.abs(trustDelta) >= 5) {
    const direction = trustDelta > 0 ? 'up' : 'down';
    insights.push({
      hypothesis: trustDelta > 0
        ? 'Infrastructure trust posture is likely supporting citation gains.'
        : 'Infrastructure trust posture decline may be reducing citation likelihood.',
      evidence: `Cloudflare-derived trust moved ${direction} by ${Math.abs(trustDelta).toFixed(1)} points.`,
      confidence: Math.abs(trustDelta) >= 12 ? 'high' : 'medium',
    });
  }

  if (
    input.aiCrawlerHitsRecent !== null
    && input.aiCrawlerHitsPrevious !== null
    && input.aiCrawlerHitsRecent > input.aiCrawlerHitsPrevious
    && citationDelta > 0
  ) {
    insights.push({
      hypothesis: 'Higher AI crawler activity is correlating with better citation inclusion.',
      evidence: `AI crawler hits increased from ${input.aiCrawlerHitsPrevious} to ${input.aiCrawlerHitsRecent} while citation rate improved by ${citationDelta.toFixed(1)} points.`,
      confidence: 'medium',
    });
  }

  if (insights.length === 0) {
    insights.push({
      hypothesis: 'Insufficient directional change for a strong cause-effect claim yet.',
      evidence: 'Collect additional runs across at least two windows to improve causal confidence.',
      confidence: 'low',
    });
  }

  return insights.slice(0, 4);
}

/**
 * GET /citations/intelligence/overview?url=...
 * Unified AI Citation Intelligence view:
 * tracker + cite-ledger time series + infra/entity alignment + causal insights.
 */
export async function getCitationIntelligenceOverviewHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });
  const workspaceId = getWorkspaceId(req);

  const rawUrl = String((req.query as any).url || '');
  if (!rawUrl) return res.status(400).json({ error: 'url query param required' });

  const windowDays = Math.min(Math.max(Number((req.query as any).window_days) || 30, 7), 180);
  const url = normalizeAuditTargetKey(rawUrl);
  const pool = getPool();

  try {
    const [coverageRows, competitorRows, trendRows] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total_responses,
           COALESCE(SUM(CASE WHEN cr.mentioned THEN 1 ELSE 0 END), 0)::int AS cited_responses,
           COUNT(DISTINCT cr.platform)::int AS engines_covered
         FROM citation_results cr
         JOIN citation_tests ct ON ct.id = cr.citation_test_id
         WHERE ct.user_id = $1
           AND ct.url = $2
           AND ct.workspace_id IS NOT DISTINCT FROM $4
           AND cr.created_at >= NOW() - INTERVAL '1 day' * $3`,
        [user.id, url, windowDays, workspaceId],
      ),
      pool.query(
        `SELECT
           LOWER(comp.competitor) AS competitor,
           COUNT(*)::int AS mentions
         FROM citation_results cr
         JOIN citation_tests ct ON ct.id = cr.citation_test_id
         CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(cr.competitors_mentioned, '[]'::jsonb)) AS comp(competitor)
         WHERE ct.user_id = $1
           AND ct.url = $2
           AND ct.workspace_id IS NOT DISTINCT FROM $4
           AND cr.created_at >= NOW() - INTERVAL '1 day' * $3
         GROUP BY LOWER(comp.competitor)
         ORDER BY mentions DESC
         LIMIT 5`,
        [user.id, url, windowDays, workspaceId],
      ),
      pool.query<CitationCoveragePoint>(
        `SELECT
           TO_CHAR(DATE_TRUNC('day', cr.created_at), 'YYYY-MM-DD') AS date,
           COALESCE(SUM(CASE WHEN cr.mentioned THEN 1 ELSE 0 END), 0)::int AS cited,
           COUNT(*)::int AS total,
           ROUND((COALESCE(SUM(CASE WHEN cr.mentioned THEN 1 ELSE 0 END), 0)::numeric / NULLIF(COUNT(*)::numeric, 0)) * 100, 1) AS rate_pct
         FROM citation_results cr
         JOIN citation_tests ct ON ct.id = cr.citation_test_id
         WHERE ct.user_id = $1
           AND ct.url = $2
           AND ct.workspace_id IS NOT DISTINCT FROM $4
           AND cr.created_at >= NOW() - INTERVAL '1 day' * $3
         GROUP BY DATE_TRUNC('day', cr.created_at)
         ORDER BY DATE_TRUNC('day', cr.created_at) ASC`,
        [user.id, url, windowDays, workspaceId],
      ),
    ]);

    const coverage = coverageRows.rows[0] || { total_responses: 0, cited_responses: 0, engines_covered: 0 };
    const totalResponses = safeNumber((coverage as any).total_responses);
    const citedResponses = safeNumber((coverage as any).cited_responses);
    const citationRatePct = totalResponses > 0 ? Number(((citedResponses / totalResponses) * 100).toFixed(1)) : 0;

    const competitorShare: CompetitorSharePoint[] = competitorRows.rows.map((row: any) => {
      const mentions = safeNumber(row.mentions);
      return {
        competitor: String(row.competitor || ''),
        mentions,
        share_pct: totalResponses > 0 ? Number(((mentions / totalResponses) * 100).toFixed(1)) : 0,
      };
    });

    const citationTrend: CitationCoveragePoint[] = trendRows.rows.map((row: any) => ({
      date: String(row.date),
      cited: safeNumber(row.cited),
      total: safeNumber(row.total),
      rate_pct: safeNumber(row.rate_pct),
    }));

    const ledgerSeries = await pool.query<{ date: string; ledger_entries: number; audits: number }>(
      `SELECT
         TO_CHAR(DATE_TRUNC('day', cl.created_at), 'YYYY-MM-DD') AS date,
         COUNT(*)::int AS ledger_entries,
         COUNT(DISTINCT cl.audit_run_id)::int AS audits
       FROM cite_ledger cl
       JOIN audits a ON a.id = cl.audit_run_id
       WHERE a.user_id = $1
         AND a.url = $2
         AND a.workspace_id IS NOT DISTINCT FROM $4
         AND cl.created_at >= NOW() - INTERVAL '1 day' * $3
       GROUP BY DATE_TRUNC('day', cl.created_at)
       ORDER BY DATE_TRUNC('day', cl.created_at) ASC`,
      [user.id, url, windowDays, workspaceId],
    ).catch(() => ({ rows: [] as Array<{ date: string; ledger_entries: number; audits: number }> }));

    const latestSignal = await getLatestCloudflareSignal(url).catch(() => null);
    const cloudflareTrust = latestSignal ? deriveAiTrustScore(latestSignal) : null;
    const cloudflareHistory = await listCloudflareSignalHistory(url, null, 6).catch(() => []);

    const normalizedUserTier = uiTierFromCanonical(String((user as any)?.tier || 'observer') as any);
    // DataForSEO backlinks are a paid API — gate to starter+ only
    const paidBacklinks = meetsMinimumTier(normalizedUserTier as CanonicalTier, 'starter');

    const geekflare = isGeekflareAvailable()
      ? await fetchGeekflareEnrichment(url, { paidBacklinks }).catch(() => ({}))
      : {};

    const identity = await resolveCitationIdentity(user.id, url, workspaceId);
    const userKgApiKey = await getUserKgApiKey(user.id).catch(() => null);
    const kgEntity = identity?.business_name
      ? await resolveEntityFromKG(identity.business_name, undefined, { apiKey: userKgApiKey }).catch(() => null)
      : null;

    const gscStatusRows = await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM gsc_connections WHERE user_id = $1 AND is_active = TRUE) AS active_connections,
         (SELECT MAX(gs.created_at)
            FROM gsc_snapshots gs
            JOIN gsc_properties gp ON gp.id = gs.property_id
           WHERE gp.user_id = $1) AS latest_snapshot_at`,
      [user.id],
    ).catch(() => ({ rows: [{ active_connections: 0, latest_snapshot_at: null }] }));

    const gscStatus = gscStatusRows.rows[0] || { active_connections: 0, latest_snapshot_at: null };

    const recentBucket = citationTrend.slice(Math.max(0, citationTrend.length - Math.ceil(citationTrend.length / 2)));
    const previousBucket = citationTrend.slice(0, Math.max(0, citationTrend.length - recentBucket.length));
    const recentCitationRate = average(recentBucket.map((p) => p.rate_pct));
    const previousCitationRate = average(previousBucket.map((p) => p.rate_pct));

    const cfRecent = cloudflareHistory[0];
    const cfPrevious = cloudflareHistory[cloudflareHistory.length - 1];
    const causalInsights = buildCausalInsights({
      recentCitationRate,
      previousCitationRate,
      recentTrustScore: cloudflareTrust?.score ?? null,
      previousTrustScore: null,
      aiCrawlerHitsRecent: cfRecent ? safeNumber((cfRecent as any).ai_crawler_hits) : null,
      aiCrawlerHitsPrevious: cfPrevious ? safeNumber((cfPrevious as any).ai_crawler_hits) : null,
    });

    const latestAudit = await findLatestAuditForTarget(user.id, url, workspaceId);
    const evolution = latestAudit?.result
      ? (() => {
        try {
          return runCitationEvolutionEngine(latestAudit.result as any, {
            scanId: String((latestAudit as any).scan_id || ''),
          });
        } catch {
          return null;
        }
      })()
      : null;

    return res.json({
      url,
      window_days: windowDays,
      tracker: {
        cited_responses: citedResponses,
        total_responses: totalResponses,
        citation_rate_pct: citationRatePct,
        engines_covered: safeNumber((coverage as any).engines_covered),
        competitor_share: competitorShare,
      },
      cite_ledger_time_series: ledgerSeries.rows,
      citation_coverage_time_series: citationTrend,
      signal_layer: {
        cloudflare: latestSignal
          ? {
            signal: latestSignal,
            trust: cloudflareTrust,
          }
          : null,
        geekflare,
      },
      entity_alignment: {
        identity,
        knowledge_graph: kgEntity,
        gsc: {
          active_connections: safeNumber((gscStatus as any).active_connections),
          latest_snapshot_at: (gscStatus as any).latest_snapshot_at || null,
        },
      },
      causal_insights: causalInsights,
      action_path: evolution
        ? {
          citations: evolution.citations,
          missing_citations: evolution.missing_citations,
          action_plan: evolution.action_plan,
          projected_score: evolution.projected_score,
          quick_win_score: evolution.quick_win_score,
        }
        : null,
    });
  } catch (err: any) {
    console.error('[Citations] intelligence overview failed:', err?.message || err);
    return res.status(500).json({ error: 'Failed to build citation intelligence overview' });
  }
}

/** GET /citations/trend?url= - mention-rate sparkline history (alignment+) */
export async function getMentionTrendHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String((req.query as any).url || '');
  if (!rawUrl) return res.status(400).json({ error: 'url query param required' });
  const url = normalizeAuditTargetKey(rawUrl);

  const limit = Math.min(Number((req.query as any).limit) || 30, 90);
  const trends: CitationMentionTrend[] = await getMentionTrendHistory(user.id, url, limit).catch(() => []);
  return res.json({ trends });
}

/** GET /citations/competitor-share?url= - competitor citation share table (alignment+) */
export async function getCompetitorShareHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String((req.query as any).url || '');
  if (!rawUrl) return res.status(400).json({ error: 'url query param required' });
  const url = normalizeAuditTargetKey(rawUrl);

  const windowDays = Math.min(Number((req.query as any).window_days) || 30, 90);
  const share: CitationCompetitorShareEntry[] = await aggregateCompetitorShare(user.id, url, windowDays).catch(() => []);
  return res.json({ share });
}

/** GET /citations/consistency-matrix?url= - per-platform × per-query matrix (alignment+) */
export async function getConsistencyMatrixHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String((req.query as any).url || '');
  if (!rawUrl) return res.status(400).json({ error: 'url query param required' });
  const url = normalizeAuditTargetKey(rawUrl);

  const matrix: ConsistencyMatrixCell[] = await buildConsistencyMatrix(user.id, url).catch(() => []);
  return res.json({ matrix });
}



/** GET /citations/consistency-matrix/export.csv?url= - export matrix rows as CSV (alignment+) */
export async function exportConsistencyMatrixCsvHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String((req.query as any).url || '');
  if (!rawUrl) return res.status(400).json({ error: 'url query param required' });
  const url = normalizeAuditTargetKey(rawUrl);

  const matrix: ConsistencyMatrixCell[] = await buildConsistencyMatrix(user.id, url).catch(() => []);
  const escapeCsv = (value: unknown) => {
    const s = String(value ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows = matrix.map((cell) => [
    escapeCsv(url),
    escapeCsv(cell.query),
    escapeCsv(cell.platform),
    escapeCsv(cell.mentioned),
    escapeCsv(cell.position),
    escapeCsv(cell.excerpt),
  ].join(','));

  const csv = [
    'url,query,platform,mentioned,position,excerpt',
    ...rows,
  ].join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="consistency-matrix-${new Date().getTime()}.csv"`);
  return res.status(200).send(csv);
}

/** GET /citations/drop-alerts?url= - citation drop alerts (signal) */
export async function getDropAlertsHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String((req.query as any).url || '');
  const pool = getPool();

  const query = rawUrl
    ? `SELECT * FROM citation_drop_alerts
       WHERE user_id = $1 AND url = $2
       ORDER BY dismissed ASC, created_at DESC LIMIT 50`
    : `SELECT * FROM citation_drop_alerts
       WHERE user_id = $1
       ORDER BY dismissed ASC, created_at DESC LIMIT 50`;

  const params = rawUrl ? [user.id, normalizeAuditTargetKey(rawUrl)] : [user.id];
  const { rows } = await pool.query<CitationDropAlert>(query, params).catch(() => ({ rows: [] as CitationDropAlert[] }));
  return res.json({ alerts: rows });
}

/** POST /citations/drop-alerts/:id/dismiss - dismiss an alert (signal) */
export async function dismissDropAlertHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const id = String(req.params.id || '');
  const pool = getPool();
  const { rowCount } = await pool.query(
    `UPDATE citation_drop_alerts
     SET dismissed = TRUE, dismissed_at = NOW()
     WHERE id = $1 AND user_id = $2`,
    [id, user.id]
  ).catch(() => ({ rowCount: 0 }));

  if (!rowCount) return res.status(404).json({ error: 'Alert not found' });
  return res.json({ ok: true });
}

/** GET /citations/co-occurrences?url= - stored unlinked brand mentions (signal) */
export async function getCoOccurrencesHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String((req.query as any).url || '');
  if (!rawUrl) return res.status(400).json({ error: 'url query param required' });
  const url = normalizeAuditTargetKey(rawUrl);

  const occurrences: CitationCoOccurrence[] = await getStoredCoOccurrences(user.id, url).catch(() => []);
  return res.json({ occurrences });
}

/** POST /citations/co-occurrences - run a fresh co-occurrence scan (signal) */
export async function runCoOccurrenceCheckHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const body = req.body as any;
  const rawUrl = String(body?.url || '');
  const brandName = String(body?.brand_name || '').trim();

  if (!rawUrl) return res.status(400).json({ error: 'url is required' });
  if (!brandName) return res.status(400).json({ error: 'brand_name is required' });

  const url = normalizeAuditTargetKey(rawUrl);

  try {
    const found: CitationCoOccurrence[] = await checkAndStoreCoOccurrences(user.id, url, brandName);
    return res.json({ found, count: found.length });
  } catch (err: any) {
    console.error('[CoOccurrence] Scan failed:', err.message);
    return res.status(500).json({ error: 'Co-occurrence scan failed' });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CitationRankScore, probabilistic AI model coverage scoring
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /api/citations/rank-score
 * Compute the probabilistic CitationRankScore for a brand across AI models.
 *
 * Body: {
 *   brand?: string,
 *   url: string,
 *   queries?: string[],          // optional; when omitted auto-generated top20 is used
 *   count?: number,              // optional generation count clamp: 5–20
 * }
 *
 * Tier: Alignment (1 model/query) or Signal (3 models/query).
 */
export async function runCitationRankScoreHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });
  const workspaceId = getWorkspaceId(req);

  const { brand, url: rawUrl, queries, count } = (req.body || {}) as any;

  if (!rawUrl || typeof rawUrl !== 'string') {
    return res.status(400).json({ error: 'url is required' });
  }
  if (Array.isArray(queries) && queries.length > 20) {
    return res.status(400).json({ error: 'Maximum 20 queries per request' });
  }

  const apiKey = getServerApiKey();
  if (!apiKey) {
    return res.status(503).json({ error: 'AI provider not configured' });
  }

  const normalizedTarget = normalizePublicHttpUrl(rawUrl);
  if (!normalizedTarget.ok) return res.status(400).json({ error: normalizedTarget.error ?? 'Invalid URL' });
  const url = normalizedTarget.url;

  const requestedCount = Math.min(Math.max(Number(count || 20) || 20, 5), 20);
  let cleanQueries = normalizeQueries(queries, 20).map((query) => query.slice(0, 200));
  let autoGeneratedQueries = false;
  let generatedQueryContext: CitationQueryBundle | null = null;

  if (cleanQueries.length === 0) {
    generatedQueryContext = await buildCitationQueryBundle({
      userId: user.id,
      workspaceId,
      rawUrl: url,
      count: requestedCount,
      apiKey,
    });
    if (!generatedQueryContext) {
      return res.status(400).json({ error: 'Unable to generate queries for this URL' });
    }
    cleanQueries = generatedQueryContext.top20Queries.slice(0, 20);
    autoGeneratedQueries = true;
  }

  if (cleanQueries.length === 0) {
    return res.status(400).json({ error: 'No valid queries available for rank scoring' });
  }

  const inferredBrand =
    (typeof brand === 'string' ? brand.trim() : '')
    || generatedQueryContext?.identity?.business_name
    || extractDomainLabel(url)
    || '';
  const cleanBrand = inferredBrand.trim().slice(0, 100);

  if (cleanBrand.length < 2) {
    return res.status(400).json({ error: 'brand is required or must be inferable from URL' });
  }

  const tier = (user.tier || 'observer') as string;
  const rankTier: 'alignment' | 'signal' =
    meetsMinimumTier(tier as CanonicalTier, 'signal') ? 'signal' : 'alignment';

  try {
    const result = await computeCitationRankScore(
      cleanBrand,
      url,
      cleanQueries,
      rankTier,
      apiKey,
    );

    // Persist (non-fatal)
    saveCitationRankSnapshot(user.id, result).catch((err: any) =>
      console.warn('[CitationRankScore] Snapshot save failed (non-fatal):', err?.message),
    );

    return res.json({
      success: true,
      ...result,
      query_source: autoGeneratedQueries ? 'system_generated' : 'user_authored',
      auto_generated_queries: autoGeneratedQueries,
      top20_queries: cleanQueries.slice(0, 20),
      query_suggestions: generatedQueryContext?.querySuggestions,
      query_generation: generatedQueryContext
        ? {
          identity: generatedQueryContext.identity,
          industry: generatedQueryContext.industry,
          topics: generatedQueryContext.topics,
          fallback: generatedQueryContext.fallback,
          provenance: queryGenerationProvenance(generatedQueryContext.fallback),
          worker_enrichment: generatedQueryContext.workerEnrichment,
          coverage_diagnostics: generatedQueryContext.coverageDiagnostics,
          prompt_mapping: generatedQueryContext.promptMapping,
          competitor_pages: generatedQueryContext.competitorPages,
          citation_patterns: generatedQueryContext.citationPatterns,
        }
        : undefined,
    });
  } catch (err: any) {
    console.error('[CitationRankScore] Error:', err?.message, '\n', err?.stack || err);
    return res.status(500).json({ error: 'Citation rank score computation failed' });
  }
}

/**
 * GET /api/citations/rank-score/snapshot?url=...
 * Return the latest persisted CitationRankScore snapshot for a URL.
 */
export async function getCitationRankSnapshotHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String(req.query.url || '').trim();
  if (!rawUrl) return res.status(400).json({ error: 'url query param is required' });

  const normalizedTarget = normalizePublicHttpUrl(rawUrl);
  if (!normalizedTarget.ok) return res.status(400).json({ error: normalizedTarget.error ?? 'Invalid URL' });
  const url = normalizedTarget.url;

  try {
    const snapshot = await getLatestCitationRankSnapshot(user.id, url);
    if (!snapshot) {
      return res.status(404).json({ error: 'No CitationRankScore snapshot found for this URL' });
    }
    return res.json({ success: true, ...snapshot });
  } catch (err: any) {
    console.error('[CitationRankSnapshot] Error:', err?.message);
    return res.status(500).json({ error: 'Failed to fetch CitationRankScore snapshot' });
  }
}

/**
 * GET /api/citations/rank-score/history?url=...&limit=20
 * Return historical CitationRankScore trend.
 */
export async function getCitationRankHistoryHandler(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const rawUrl = String(req.query.url || '').trim();
  if (!rawUrl) return res.status(400).json({ error: 'url query param is required' });

  const normalizedTarget = normalizePublicHttpUrl(rawUrl);
  if (!normalizedTarget.ok) return res.status(400).json({ error: normalizedTarget.error ?? 'Invalid URL' });
  const url = normalizedTarget.url;

  const limit = Math.min(Math.max(parseInt(String(req.query.limit || '20'), 10) || 20, 1), 60);

  try {
    const history = await getCitationRankHistory(user.id, url, limit);
    return res.json({ success: true, url, history });
  } catch (err: any) {
    console.error('[CitationRankHistory] Error:', err?.message);
    return res.status(500).json({ error: 'Failed to fetch CitationRankScore history' });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// EXISTENCE MAPPING, 8-step pipeline
// POST /api/citations/existence
// Tier: alignment+
// ─────────────────────────────────────────────────────────────────────────────
export async function runExistenceMap(req: Request, res: Response) {
  const user = (req as any).user;
  if (!user?.id) return res.status(401).json({ error: 'Unauthorized' });

  const { url, brandName, niche, queryCount, auditId } = req.body ?? {};

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'url is required', code: 'MISSING_URL' });
  }

  const normalized = normalizePublicHttpUrl(String(url));
  if (!normalized.ok) {
    return res.status(400).json({ error: normalized.error ?? 'Invalid URL', code: 'INVALID_URL' });
  }

  const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'AI provider not configured', code: 'NO_API_KEY' });
  }

  const cap = TIER_LIMITS[uiTierFromCanonical(user.tier as CanonicalTier)].maxCitationQueries ?? 15;
  const resolvedCount = Math.min(
    Math.max(parseInt(String(queryCount ?? cap), 10) || cap, 4),
    cap,
  );

  // Load the workspace's site_profile if a workspaceId was supplied.
  // This lets users pre-configure brand name, query families, and exclude terms
  // that override auto-detection inside the existence-mapping pipeline.
  const workspaceId = getWorkspaceId(req);
  let siteProfile: SiteProfile | null = null;
  if (workspaceId) {
    try {
      const pool = getPool();
      const { rows } = await pool.query<{ site_profile: SiteProfile | null }>(
        'SELECT site_profile FROM workspaces WHERE id = $1 LIMIT 1',
        [workspaceId],
      );
      siteProfile = rows[0]?.site_profile ?? null;
    } catch {
      /* non-fatal — proceed without profile */
    }
  }

  // The scan run is linked to this audit, and query insights are authorised
  // through that link, so only an audit the caller can access may be named.
  let linkedAuditId: string | undefined;
  if (typeof auditId === 'string' && auditId.trim()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auditId.trim());
    if (!isUuid || !(await userCanAccessAudit(auditId.trim(), String(user.id)))) {
      return res.status(404).json({ error: 'Audit not found', code: 'AUDIT_NOT_FOUND' });
    }
    linkedAuditId = auditId.trim();
  }

  try {
    const report = await mapExistence(normalized.url, apiKey, {
      brandName: typeof brandName === 'string' ? sanitizeHtmlServer(brandName.trim()).slice(0, 100) : undefined,
      niche: typeof niche === 'string' ? sanitizeHtmlServer(niche.trim()).slice(0, 80) : undefined,
      queryCount: resolvedCount,
      auditId: linkedAuditId,
      siteProfile,
    });
    return res.json({ success: true, report });
  } catch (err: any) {
    console.error('[ExistenceMap] Error:', err?.message);
    return res.status(500).json({ error: 'Existence mapping failed', detail: err?.message });
  }
}

