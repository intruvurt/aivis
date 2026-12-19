import { createHash } from 'crypto';
import { scrapeWebsite } from './scraper.js';

export type ChangeSnapshot = {
  pageTitle: string;
  metaDescription: string;
  h1Count: number;
  wordCount: number;
  headingCount: number;
  internalLinks: number;
  externalLinks: number;
  scriptCount: number;
  schemaCount: number;
  canonical: string;
  textDigest: string;
};

// ─── Render mode detection ────────────────────────────────────────────────────
// Distinguishes JS-heavy SPAs from server-rendered/pre-rendered HTML pages.
// SPA indicator: high script density relative to visible content.
export type RenderMode = 'html_first' | 'js_spa' | 'hybrid' | 'unknown';

export type RenderModeSignal = {
  mode: RenderMode;
  script_count: number;
  word_count: number;
  script_to_word_ratio: number;
  raw_html_word_count: number;
  render_gap: number;           // rendered words minus raw HTML words; large positive = SPA
  is_cloaking_suspect: boolean; // title or canonical in raw HTML differs from rendered output
  cloaking_signals: string[];
};

// ─── Content uniqueness / thin content detection ──────────────────────────────
export type ContentUniquenessSignal = {
  is_thin: boolean;             // < 300 words
  is_sparse: boolean;           // 300–599 words
  word_count: number;
  duplicate_block_ratio: number; // fraction of content that is repeated template text
  unique_content_ratio: number;  // 1 - duplicate_block_ratio
  thin_reason: string | null;
};

// ─── Claims drift detection ───────────────────────────────────────────────────
// Detects changes to pricing, tier, and feature claims across rescans.
export type ClaimsDriftSignal = {
  detected: boolean;
  drift_types: string[];        // 'pricing_changed' | 'tier_names_changed' | 'feature_claims_changed' | 'cta_changed'
  pricing_terms_found: string[];
  tier_names_found: string[];
  pricing_digest: string;       // hash of all pricing/claims terms for comparison
};

// ─── Pipeline / worker uncloaking ─────────────────────────────────────────────
export type PipelineUncloak = {
  worker_scripts_detected: boolean;  // service worker / web worker script tags
  cdn_pipeline_detected: boolean;    // CDN edge headers or transform hints in content
  server_render_hint: boolean;       // __NEXT_DATA__, __NUXT__, Astro SSR markers
  pre_render_hint: boolean;          // pre-render meta tags, static HTML markers
  framework_hints: string[];         // detected frameworks from script src / meta
};

export type ChangeDetectionResult = {
  shouldAnalyze: boolean;
  fingerprint: string | null;
  snapshot: ChangeSnapshot | null;
  evidence: {
    substantial_change: boolean;
    reason: string;
    changed_signals: string[];
    checked_at: string;
  };
  // Extended drift intelligence (always present; null if scrape unavailable)
  drift: {
    render_mode: RenderModeSignal | null;
    content_uniqueness: ContentUniquenessSignal | null;
    claims: ClaimsDriftSignal | null;
    pipeline_uncloak: PipelineUncloak | null;
    previous_claims_digest: string | null;
    claims_drifted: boolean;
  };
};

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const objectValue = value as Record<string, unknown>;
  const keys = Object.keys(objectValue).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(objectValue[key])}`).join(',')}}`;
}

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toArrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function normalizeText(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

// ─── Render mode analyzer ─────────────────────────────────────────────────────
// Compares script density to content density to classify render strategy.
// SPA threshold: script_count >= 4 AND ratio >= 0.015 scripts/word OR render_gap > 200 words.
function detectRenderMode(scraped: any): RenderModeSignal {
  const scriptCount = toNumber(scraped?.technical_signals?.script_count);
  const wordCount = toNumber(scraped?.content_analysis?.word_count);
  const rawHtmlText = normalizeText(scraped?.raw_html_text || scraped?.raw_text || '');
  const rawHtmlWordCount = rawHtmlText ? rawHtmlText.split(/\s+/).filter(Boolean).length : wordCount;
  const renderGap = Math.max(0, wordCount - rawHtmlWordCount);
  const ratio = wordCount > 0 ? scriptCount / wordCount : 0;

  // Cloaking signals: rendered title vs raw HTML title mismatch
  const renderedTitle = normalizeText(scraped?.domain_intelligence?.page_title || scraped?.page_title || '');
  const rawTitle = normalizeText(scraped?.raw_title || scraped?.raw_html_title || renderedTitle);
  const renderedCanonical = normalizeText(scraped?.technical_signals?.canonical_url || '');
  const rawCanonical = normalizeText(scraped?.raw_canonical || renderedCanonical);

  const cloakingSignals: string[] = [];
  if (renderedTitle && rawTitle && renderedTitle !== rawTitle) cloakingSignals.push('title_mismatch');
  if (renderedCanonical && rawCanonical && renderedCanonical !== rawCanonical) cloakingSignals.push('canonical_mismatch');
  if (renderGap > 300) cloakingSignals.push('large_render_gap');

  let mode: RenderMode;
  if (scriptCount >= 4 && (ratio >= 0.015 || renderGap > 200)) {
    mode = 'js_spa';
  } else if (renderGap > 100 || scriptCount >= 2) {
    mode = 'hybrid';
  } else if (scriptCount <= 1) {
    mode = 'html_first';
  } else {
    mode = 'unknown';
  }

  return {
    mode,
    script_count: scriptCount,
    word_count: wordCount,
    script_to_word_ratio: Math.round(ratio * 10000) / 10000,
    raw_html_word_count: rawHtmlWordCount,
    render_gap: renderGap,
    is_cloaking_suspect: cloakingSignals.length > 0,
    cloaking_signals: cloakingSignals,
  };
}

// ─── Content uniqueness / thin content analyzer ───────────────────────────────
// Detects thin and duplicate/template-heavy content from scraped body text.
function detectContentUniqueness(scraped: any): ContentUniquenessSignal {
  const bodyText = String(scraped?.content_analysis?.main_content || scraped?.content || scraped?.text || '');
  const wordCount = toNumber(scraped?.content_analysis?.word_count) || bodyText.split(/\s+/).filter(Boolean).length;

  // Duplicate block detection: split into 40-word chunks, count repeated chunks.
  const words = bodyText.split(/\s+/).filter(Boolean);
  const chunkSize = 40;
  const chunks: string[] = [];
  for (let i = 0; i + chunkSize <= words.length; i += chunkSize) {
    chunks.push(words.slice(i, i + chunkSize).join(' ').toLowerCase());
  }
  const seen = new Set<string>();
  let duplicateChunks = 0;
  for (const chunk of chunks) {
    if (seen.has(chunk)) {
      duplicateChunks++;
    } else {
      seen.add(chunk);
    }
  }
  const duplicateBlockRatio = chunks.length > 0 ? Math.round((duplicateChunks / chunks.length) * 100) / 100 : 0;

  const isThin = wordCount < 300;
  const isSparse = !isThin && wordCount < 600;

  let thinReason: string | null = null;
  if (isThin) thinReason = `word_count_${wordCount}_below_300_threshold`;
  else if (isSparse) thinReason = `word_count_${wordCount}_below_600_sparse_threshold`;
  else if (duplicateBlockRatio > 0.3) thinReason = `high_template_repetition_ratio_${duplicateBlockRatio}`;

  return {
    is_thin: isThin,
    is_sparse: isSparse,
    word_count: wordCount,
    duplicate_block_ratio: duplicateBlockRatio,
    unique_content_ratio: Math.round((1 - duplicateBlockRatio) * 100) / 100,
    thin_reason: thinReason,
  };
}

// ─── Claims drift detector ────────────────────────────────────────────────────
// Extracts pricing, tier, and feature claim terms and hashes them for comparison.
const PRICING_PATTERNS = [
  /\$\d+[\d.,]*/g,                          // dollar amounts
  /\d+\s*\/\s*(mo|month|yr|year)/gi,        // per-month / per-year
  /free\s+tier|free\s+plan|free\s+forever/gi,
  /\bpro\b|\bpremium\b|\benterprise\b|\bstarter\b|\bbasic\b|\bbusiness\b/gi,
];
const TIER_NAMES = ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'];
const FEATURE_PATTERNS = [
  /unlimited\s+\w+/gi,
  /\d+\s+scans?\s+(per\s+)?(month|mo)/gi,
  /api\s+access/gi,
  /priority\s+support/gi,
];

function detectClaimsDrift(scraped: any, previousDigest: string | null): ClaimsDriftSignal {
  const bodyText = String(
    scraped?.content_analysis?.main_content || scraped?.content || scraped?.text || ''
  ).toLowerCase();

  const pricingTerms: string[] = [];
  const tierNamesFound: string[] = [];
  const driftTypes: string[] = [];

  for (const pattern of PRICING_PATTERNS) {
    const matches = bodyText.match(pattern) ?? [];
    pricingTerms.push(...matches.map((m) => m.trim()));
  }

  for (const tier of TIER_NAMES) {
    if (bodyText.includes(tier)) tierNamesFound.push(tier);
  }

  const featureTerms: string[] = [];
  for (const pattern of FEATURE_PATTERNS) {
    const matches = bodyText.match(pattern) ?? [];
    featureTerms.push(...matches.map((m) => m.trim()));
  }

  const claimsInput = [
    ...new Set([...pricingTerms, ...tierNamesFound, ...featureTerms]),
  ].sort().join('|');
  const pricingDigest = createHash('sha256').update(claimsInput).digest('hex');

  if (previousDigest && previousDigest !== pricingDigest) {
    // Determine what type of claim drifted
    const prevPricingSnapshot = previousDigest; // opaque, just flag that something changed
    void prevPricingSnapshot;
    driftTypes.push('claims_content_changed');
    if (pricingTerms.length > 0) driftTypes.push('pricing_terms_present');
    if (tierNamesFound.length > 0) driftTypes.push('tier_names_changed');
  }

  return {
    detected: driftTypes.length > 0,
    drift_types: driftTypes,
    pricing_terms_found: [...new Set(pricingTerms)].slice(0, 20),
    tier_names_found: tierNamesFound,
    pricing_digest: pricingDigest,
  };
}

// ─── Pipeline / worker uncloaking ─────────────────────────────────────────────
// Detects SSR/pre-render/worker/CDN fingerprints from scraped HTML signals.
const SSR_MARKERS = ['__next_data__', '__nuxt__', 'window.__astro__', 'x-astro-ssr', '__sveltekit_data'];
const PRERENDER_MARKERS = ['x-prerender', 'x-cache: hit', '__prerender', 'data-prerender'];
const WORKER_SCRIPT_PATTERNS = [/service[\s-]?worker/i, /web[\s-]?worker/i, /\.worker\.js/i, /sw\.js/i];
const FRAMEWORK_HINTS: Array<[RegExp, string]> = [
  [/__next_data__/i, 'Next.js'],
  [/__nuxt__/i, 'Nuxt.js'],
  [/window\.__astro__/i, 'Astro'],
  [/__sveltekit/i, 'SvelteKit'],
  [/data-reactroot/i, 'React SSR'],
  [/ng-version/i, 'Angular'],
  [/data-server-rendered/i, 'Vue SSR'],
  [/gatsby-/i, 'Gatsby'],
  [/remix-/i, 'Remix'],
];

function detectPipelineUncloak(scraped: any): PipelineUncloak {
  const rawHtml = String(scraped?.raw_html || scraped?.raw_markup || '').toLowerCase();
  const scriptSrcs = Array.isArray(scraped?.technical_signals?.scripts)
    ? (scraped.technical_signals.scripts as string[]).join(' ').toLowerCase()
    : '';
  const combined = rawHtml + ' ' + scriptSrcs;

  const workerScriptsDetected = WORKER_SCRIPT_PATTERNS.some((p) => p.test(combined));
  const serverRenderHint = SSR_MARKERS.some((m) => combined.includes(m));
  const preRenderHint = PRERENDER_MARKERS.some((m) => combined.includes(m));
  const cdnPipelineDetected = combined.includes('x-cache') || combined.includes('cf-cache') || combined.includes('cdn-cache');

  const frameworkHints: string[] = [];
  for (const [pattern, name] of FRAMEWORK_HINTS) {
    if (pattern.test(combined)) frameworkHints.push(name);
  }

  return {
    worker_scripts_detected: workerScriptsDetected,
    cdn_pipeline_detected: cdnPipelineDetected,
    server_render_hint: serverRenderHint,
    pre_render_hint: preRenderHint,
    framework_hints: frameworkHints,
  };
}

function buildSnapshot(scraped: any): ChangeSnapshot {
  const title = normalizeText(scraped?.domain_intelligence?.page_title || scraped?.page_title || scraped?.title);
  const description = normalizeText(scraped?.domain_intelligence?.page_description || scraped?.meta_description);
  const headings = Array.isArray(scraped?.content_analysis?.headings) ? scraped.content_analysis.headings : [];
  const headingText = headings
    .slice(0, 20)
    .map((item: any) => normalizeText(item?.text || item))
    .filter(Boolean)
    .join(' | ');

  const bodyText = normalizeText(scraped?.content_analysis?.main_content || scraped?.content || scraped?.text || '');
  const digest = createHash('sha256').update(bodyText.slice(0, 12000)).digest('hex');

  return {
    pageTitle: title,
    metaDescription: description,
    h1Count: toNumber(scraped?.technical_signals?.h1_count),
    wordCount: toNumber(scraped?.content_analysis?.word_count),
    headingCount: headings.length,
    internalLinks: toNumber(scraped?.technical_signals?.internal_links),
    externalLinks: toNumber(scraped?.technical_signals?.external_links),
    scriptCount: toNumber(scraped?.technical_signals?.script_count),
    schemaCount: toNumber(scraped?.schema_markup?.json_ld_count) || toArrayLength(scraped?.schema_markup?.types),
    canonical: normalizeText(scraped?.technical_signals?.canonical_url),
    textDigest: createHash('sha256').update(`${digest}|${headingText}`).digest('hex'),
  };
}

function compareSnapshots(previous: ChangeSnapshot | null, next: ChangeSnapshot): string[] {
  if (!previous) {
    return ['initial_baseline'];
  }

  const changes: string[] = [];

  if (previous.pageTitle !== next.pageTitle) changes.push('title_changed');
  if (previous.metaDescription !== next.metaDescription) changes.push('meta_description_changed');
  if (previous.canonical !== next.canonical) changes.push('canonical_changed');
  if (previous.textDigest !== next.textDigest) changes.push('content_changed');
  if (Math.abs(previous.wordCount - next.wordCount) >= 120) changes.push('word_count_shift');
  if (Math.abs(previous.h1Count - next.h1Count) >= 1) changes.push('heading_structure_changed');
  if (Math.abs(previous.schemaCount - next.schemaCount) >= 1) changes.push('schema_changed');
  if (Math.abs(previous.scriptCount - next.scriptCount) >= 2) changes.push('script_bundle_changed');
  if (Math.abs(previous.internalLinks - next.internalLinks) >= 5 || Math.abs(previous.externalLinks - next.externalLinks) >= 3) {
    changes.push('link_graph_changed');
  }

  return changes;
}

export function buildScoreChangeReason(
  previousScore: number | null,
  nextScore: number | null,
  changedSignals: string[],
  source: 'scheduled_rescan' | 'competitor_autopilot'
) {
  if (previousScore === null || nextScore === null) return null;

  const delta = nextScore - previousScore;
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const reasonBits = changedSignals.length ? changedSignals : ['no_material_change_detected'];

  return {
    source,
    previous_score: previousScore,
    new_score: nextScore,
    delta,
    direction,
    changed_signals: reasonBits,
    explanation:
      direction === 'flat'
        ? 'Score remained stable; no substantial content/structure shift detected.'
        : `Score moved ${direction} by ${Math.abs(delta)} point(s), likely influenced by: ${reasonBits.join(', ')}.`,
    prevention_guidance:
      direction === 'down'
        ? 'Lock critical templates (title/meta/schema/internal linking) and validate changes in staging before deploy.'
        : 'Maintain current structure and monitor future template/content edits for regressions.',
    generated_at: new Date().toISOString(),
  };
}

export async function detectSubstantialChange(
  url: string,
  previousFingerprint: string | null,
  previousSnapshot: ChangeSnapshot | null,
  previousClaimsDigest: string | null = null,
): Promise<ChangeDetectionResult> {
  const checkedAt = new Date().toISOString();
  const nullDrift: ChangeDetectionResult['drift'] = {
    render_mode: null,
    content_uniqueness: null,
    claims: null,
    pipeline_uncloak: null,
    previous_claims_digest: previousClaimsDigest,
    claims_drifted: false,
  };

  try {
    const scraped = await scrapeWebsite(url);
    if (!scraped) {
      return {
        shouldAnalyze: false,
        fingerprint: previousFingerprint,
        snapshot: previousSnapshot,
        evidence: {
          substantial_change: false,
          reason: 'scrape_unavailable',
          changed_signals: [],
          checked_at: checkedAt,
        },
        drift: nullDrift,
      };
    }

    const snapshot = buildSnapshot(scraped);
    const fingerprint = createHash('sha256').update(stableStringify(snapshot)).digest('hex');

    const changedSignals = compareSnapshots(previousSnapshot, snapshot);
    const hasFingerprintChanged = !previousFingerprint || previousFingerprint !== fingerprint;
    const substantialChange = hasFingerprintChanged && changedSignals.length > 0;

    // ── Drift intelligence ──────────────────────────────────────────────────
    const renderMode = detectRenderMode(scraped);
    const contentUniqueness = detectContentUniqueness(scraped);
    const claims = detectClaimsDrift(scraped, previousClaimsDigest);
    const pipelineUncloak = detectPipelineUncloak(scraped);

    // Thin content or SPA with no render gap forces re-analysis (could be stale cache hit)
    const forceReason =
      contentUniqueness.is_thin ? 'thin_content_detected' :
      (renderMode.mode === 'js_spa' && renderMode.render_gap === 0) ? 'spa_no_render_gap_suspect' :
      null;

    // Surface render-mode and claims signals as additional changed_signals
    const augmentedSignals = [...changedSignals];
    if (renderMode.is_cloaking_suspect) augmentedSignals.push('cloaking_suspect');
    if (claims.detected) augmentedSignals.push('claims_drifted');
    if (contentUniqueness.is_thin) augmentedSignals.push('thin_content');
    if (contentUniqueness.duplicate_block_ratio > 0.3) augmentedSignals.push('high_template_duplication');

    const finalShouldAnalyze = (hasFingerprintChanged && augmentedSignals.length > 0) || forceReason !== null;
    const finalReason = forceReason
      ?? (finalShouldAnalyze ? 'material_content_or_structure_change' : 'no_material_change');

    return {
      shouldAnalyze: finalShouldAnalyze,
      fingerprint,
      snapshot,
      evidence: {
        substantial_change: finalShouldAnalyze,
        reason: finalReason,
        changed_signals: augmentedSignals,
        checked_at: checkedAt,
      },
      drift: {
        render_mode: renderMode,
        content_uniqueness: contentUniqueness,
        claims,
        pipeline_uncloak: pipelineUncloak,
        previous_claims_digest: previousClaimsDigest,
        claims_drifted: claims.detected,
      },
    };
  } catch {
    return {
      shouldAnalyze: true,
      fingerprint: previousFingerprint,
      snapshot: previousSnapshot,
      evidence: {
        substantial_change: true,
        reason: 'change_check_failed_fallback_to_analysis',
        changed_signals: ['change_detector_fallback'],
        checked_at: checkedAt,
      },
      drift: nullDrift,
    };
  }
}
