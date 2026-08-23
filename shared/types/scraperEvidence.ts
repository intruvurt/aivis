/**
 * Scraper Evidence Types — Evidence Pipeline Contract
 *
 * These types define the evidence pipeline architecture for AiVIS scraping.
 * Each scraped signal is wrapped in an Evidence<T> object that preserves
 * raw values, normalized values, provenance, and confidence.
 *
 * Architecture:
 *   Fetch → Preserve raw evidence → Extract → Normalize → Validate
 *   → Resolve conflicts → Classify → Score confidence → Store → Display
 *
 * Key principle: Never let an LLM or heuristic overwrite raw scraped facts.
 * Store raw values, normalized values, confidence, extraction method, and
 * source location separately.
 */

// ---------------------------------------------------------------------------
// Evidence status — distinct from "missing" when fetch/render failed
// ---------------------------------------------------------------------------

export type EvidenceStatus =
    | "present"           // Evidence successfully extracted
    | "absent_confirmed"  // Confirmed absence (e.g., no JSON-LD found)
    | "unavailable"       // Fetch failed, timeout, or render incomplete
    | "blocked"           // Blocked by robots, CAPTCHA, or access control
    | "invalid"           // Extracted but malformed or unusable
    | "conflicting";      // Multiple conflicting values detected

// ---------------------------------------------------------------------------
// Evidence wrapper — preserves raw + normalized + provenance
// ---------------------------------------------------------------------------

/**
 * Generic evidence wrapper for scraper pipeline.
 * Each signal extraction produces an Evidence<T> that preserves:
 * - Raw value (before normalization)
 * - Normalized value (after normalization)
 * - Source URL and type
 * - Locator (CSS selector, JSON-LD index, XPath)
 * - Confidence score (0..1)
 * - Warnings and content hash
 */
export interface Evidence<T> {
    status: EvidenceStatus;
    value?: T;           // Normalized value (after processing)
    rawValue?: string;   // Raw value (before normalization)
    sourceUrl: string;
    sourceType: "html" | "rendered_dom" | "http_header" | "meta" | "json_ld" | "sitemap";
    locator?: string;    // CSS selector, JSON-LD script index, XPath
    capturedAt: string;  // ISO 8601 timestamp
    extractorVersion: string;
    confidence: number;  // 0..1
    warnings: string[];
    contentHash?: string; // SHA-256 of raw content
}

// ---------------------------------------------------------------------------
// Signal types — each signal is extracted independently
// ---------------------------------------------------------------------------

export type SignalType =
    | "html_title"
    | "h1"
    | "h2"
    | "h3"
    | "meta_description"
    | "canonical"
    | "robots_directives"
    | "og_title"
    | "og_description"
    | "og_image"
    | "og_url"
    | "og_type"
    | "twitter_card"
    | "twitter_title"
    | "twitter_description"
    | "json_ld"
    | "sitemap"
    | "http_headers"
    | "llms_txt"
    | "ai_txt"
    | "content_signals"
    | "cf_markdown_agents"
    | "word_count"
    | "language"
    | "hreflang"
    | "internal_links"
    | "external_links"
    | "images"
    | "images_with_alt"
    | "structured_data"
    | "microdata"
    | "rdfa"
    | "question_h2s"
    | "tldr"
    | "lcp_ms"
    | "page_load_ms"
    | "javascript_detection"
    | "ocr_data";

// ---------------------------------------------------------------------------
// Conflict resolution — explicit conflict matrix
// ---------------------------------------------------------------------------

export interface FieldResolution {
    field: string;
    candidates: Evidence<string>[];
    selected?: Evidence<string>;
    status: "consistent" | "conflicting" | "missing" | "unverified";
    rationale: string;
}

// ---------------------------------------------------------------------------
// JSON-LD safety — parse as collection of nodes
// ---------------------------------------------------------------------------

export interface JsonLdNode {
    scriptIndex: number;
    graphIndex?: number;
    type: string[];
    id?: string;
    properties: Record<string, unknown>;
    parseStatus: "valid" | "invalid_json" | "invalid_shape";
    rawText: string;
}

// ---------------------------------------------------------------------------
// Semantic extraction — requires supporting evidence
// ---------------------------------------------------------------------------

export interface SemanticExtraction {
    primaryTopic: string;
    pagePurpose: "product" | "article" | "documentation" | "category" | "tool" | "other";
    primaryEntity?: string;
    audience?: string;
    claims: Array<{
        claim: string;
        supportingText: string;
        sectionHeading?: string;
        confidence: number;
    }>;
    confidence: number;
    abstainReason?: string;
}

// ---------------------------------------------------------------------------
// Sitemap URL — validated sitemap entry
// ---------------------------------------------------------------------------

export interface SitemapUrl {
    loc: string;
    lastmod?: string;
    sourceSitemap: string;
    discoveredAt: string;
    status: "eligible" | "redirect" | "noindex" | "blocked" | "error" | "noncanonical";
    checks: {
        httpStatus?: number;
        indexable?: boolean;
        canonicalMatches?: boolean;
        robotsAllowed?: boolean;
    };
}

// ---------------------------------------------------------------------------
// Page identity — normalized page metadata
// ---------------------------------------------------------------------------

export interface PageIdentity {
    fetchedUrl: string;
    canonicalUrl?: string;
    title?: string;
    h1?: string;
    metaDescription?: string;
    ogTitle?: string;
    primaryEntity?: string;
    primaryTopic?: string;
    language?: string;
}

// ---------------------------------------------------------------------------
// Accuracy gates — all must pass before scoring
// ---------------------------------------------------------------------------

export interface AccuracyGates {
    fetchConfidence: number;       // Was correct page fetched + rendered?
    extractionConfidence: number;  // Did parser locate non-boilerplate content?
    consistencyConfidence: number; // Do HTML, HTTP, JSON-LD, OG, canonical, sitemap agree?
    entityConfidence: number;      // Is there one canonical org/product identity?
    freshnessConfidence: number;   // Is page content clearly dated?
    provenanceCompleteness: number; // Does every claim point to stored evidence?
}

// ---------------------------------------------------------------------------
// Diagnostic stage tracking — structured failure diagnostics
// ---------------------------------------------------------------------------

export type ScrapeStage =
    | "url_validation"
    | "cache_lookup"
    | "robots_pre_fetch"
    | "crawl_delay"
    | "fetch"
    | "redirect_validation"
    | "response_validation"
    | "html_parse"
    | "metadata_extract"
    | "content_extract"
    | "json_ld_extract"
    | "entity_resolution"
    | "tier_signal_derive"
    | "enrichment"
    | "candidate_selection"
    | "thin_http_fallback";

export type StageResult =
    | { status: "passed"; stage: ScrapeStage; elapsedMs: number; details?: Record<string, unknown> }
    | { status: "failed"; stage: ScrapeStage; elapsedMs: number; code: string; message: string; details?: Record<string, unknown> }
    | { status: "skipped"; stage: ScrapeStage; reason: string };

export interface TierSignalScrapeResult {
    outcome: "complete" | "partial" | "inconclusive" | "failed";
    signal: unknown | null;
    stages: StageResult[];
    correlationId: string;
    tier: string;
    attemptedMethods: string[];
    candidateCount: number;
    thinHttpAvailable: boolean;
    totalElapsedMs: number;
}

// ---------------------------------------------------------------------------
// Evidence pipeline result — wraps all signals for a single URL
// ---------------------------------------------------------------------------

export interface EvidencePipelineResult {
    url: string;
    fetchedAt: string;
    finalUrl: string;
    httpStatus: number;
    contentType: string;
    redirectChain: string[];
    signals: Record<SignalType, Evidence<unknown>>;
    conflicts: FieldResolution[];
    semantic: SemanticExtraction;
    accuracyGates: AccuracyGates;
    diagnostics: TierSignalScrapeResult;
    contentHash: string;
    extractorVersion: string;
}