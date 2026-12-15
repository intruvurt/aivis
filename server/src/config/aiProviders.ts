import { isReasoningModel, reasoningControlFor } from '../lib/reasoningBudget.js';

/** Hard cap for the one reasoning-budget retry in openrouterPrompt. */
const REASONING_RETRY_MAX_TOKENS = 4000;
import { resolveLiveModelId } from './retiredModels.js';
import axios from 'axios';
import { recordModelInvocation } from '../services/modelTelemetry.js';
import { traceLangSmithRun, langsmithEnabled } from '../services/langsmithTrace.js';
import {
  AIVIS_MASTER_SYSTEM_PROFILE,
  AIVIS_MASTER_SYSTEM_PROMPT,
} from '../constants/masterSystemProfile.js';
import {
  getCitationGuideReferences,
  mapEvidenceKeyToCitationReason,
} from '../constants/citationGuideRegistry.js';
import { RUNTIME_MODEL_PROFILE } from './runtimeModelProfile.js';
import {
  FREE_MODEL_REGISTRY,
  PAID_MODEL_REGISTRY,
  TIER_MODEL_POLICY,
  getTierModelPolicy,
  getModelsForTier,
  getFreeModelsForTier,
  getPaidModelsForTier,
  isCreditExhaustionError,
  isProviderUnavailableError,
  isRateLimitError,
  classifyFallbackReason,
  selectBestFreeModel,
  buildAttemptSequence,
  createModelProvenance,
  type ModelRegistryEntry,
  type ModelProvenance,
  type ModelAttempt,
  type FallbackReason,
  type ModelCapability,
  type ModelTier,
} from './modelPolicy.js';
import { useDirectVendorKey } from '../lib/openRouterChat.js';
import { extractJsonValue } from '../lib/jsonUtils.js';

// Uses env vars already loaded by server.ts (import 'dotenv/config')
// Railway uses OPENROUTER_API_KEY; legacy code used OPENROUTER_API_KEY — accept both.
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || '';
// Strip trailing /v1 suffix, ollamaPrompt/analyzeWithOllama append /api/generate directly
const OLLAMA_BASE_URL_RAW = process.env.OLLAMA_BASE_URL || '';
const OLLAMA_BASE_URL = OLLAMA_BASE_URL_RAW.replace(/\/v1\/?$/i, '').replace(/\/$/, '');
const OLLAMA_FALLBACK_BASE_URL_RAW = process.env.OLLAMA_FALLBACK_URL || process.env.OLLAMA_FALLBACK_BASE_URL || '';
const OLLAMA_FALLBACK_BASE_URL = OLLAMA_FALLBACK_BASE_URL_RAW.replace(/\/v1\/?$/i, '').replace(/\/$/, '');

if (OPENROUTER_API_KEY) {
  console.log('[AI Providers]  OpenRouter API key configured');
} else {
  console.warn(
    '[AI Providers]  OpenRouter API key not configured - OpenRouter features will be unavailable'
  );
}

if (DEEPSEEK_API_KEY) {
  console.log('[AI Providers]  DeepSeek native API key configured');
} else {
  console.log('[AI Providers]  DeepSeek native API key not configured (using OpenRouter fallback)');
}

if (OLLAMA_BASE_URL.trim()) {
  console.log('[AI Providers]  Ollama base URL configured:', OLLAMA_BASE_URL);
} else {
  console.log('[AI Providers]  Ollama base URL not configured');
}

// ── Tuned for production on Render starter plan ──
// CloudFlare proxy drops connections at ~100 s; Render/socket hard limit ~60 s.
// Pipeline budget breakdown (57 s ceiling, 3 s buffer to 60 s limit):
//   Scrape: up to 15 s
//   AI1 primary (Claude Sonnet 4.5): up to 25 s  → 40 s elapsed
//   AI1 fallback chain:     up to 14 s  → 54 s elapsed
//   Response + buffer:       3 s
// Free-tier models (:free variants) are rate-limited and slower - the
// fallback floor is 8 s per model. The pipeline-level deadline in server.ts
// still enforces the 57 s ceiling so total elapsed never exceeds 60 s.
// Deadline timers are cleared after each Promise.race to prevent ghost
// responses from leaked timers interleaving with subsequent model calls.
// Retries are DISABLED: if OpenRouter doesn't respond in 30 s it won't
// respond on a second try. Fallback to faster model handled in server.ts.
const MAX_RETRIES = 0;
const DEFAULT_TIMEOUT_MS = 30_000;
const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS || 20_000);
const OLLAMA_MAX_RETRIES = Math.max(0, Number(process.env.OLLAMA_MAX_RETRIES || 2));
const OLLAMA_MIN_RESPONSE_CHARS = Math.max(20, Number(process.env.OLLAMA_MIN_RESPONSE_CHARS || 60));

type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';
let ollamaCircuitState: CircuitState = 'CLOSED';
let ollamaCircuitFailures = 0;
let ollamaCircuitOpenedAt = 0;
const OLLAMA_CIRCUIT_FAILURE_THRESHOLD = Math.max(1, Number(process.env.OLLAMA_CIRCUIT_FAILURE_THRESHOLD || 5));
const OLLAMA_CIRCUIT_COOLDOWN_MS = Math.max(5000, Number(process.env.OLLAMA_CIRCUIT_COOLDOWN_MS || 30_000));
const OLLAMA_HEALTH_POLL_MS = Math.max(10_000, Number(process.env.OLLAMA_HEALTH_POLL_MS || 30_000));

type OllamaHealthSnapshot = {
  lastCheckedAt: string | null;
  primaryHealthy: boolean;
  fallbackHealthy: boolean;
  lastError: string | null;
};

const ollamaHealthSnapshot: OllamaHealthSnapshot = {
  lastCheckedAt: null,
  primaryHealthy: false,
  fallbackHealthy: false,
  lastError: null,
};

function assertOllamaNetworkBoundary(): void {
  if (!OLLAMA_BASE_URL) {
    throw new Error('Ollama provider not configured (OLLAMA_BASE_URL not set)');
  }
  if (process.env.NODE_ENV !== 'production') return;

  const lowered = OLLAMA_BASE_URL.toLowerCase();
  const banned = [
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    'host.docker.internal',
    '::1',
  ];
  if (banned.some((token) => lowered.includes(token))) {
    throw new Error('Production Ollama endpoint must be externalized (private service mesh or managed endpoint), local endpoints are blocked');
  }
}

function assertOllamaCircuitAllowsRequest(): void {
  if (ollamaCircuitState !== 'OPEN') return;
  const elapsed = new Date().getTime() - ollamaCircuitOpenedAt;
  if (elapsed >= OLLAMA_CIRCUIT_COOLDOWN_MS) {
    ollamaCircuitState = 'HALF_OPEN';
    return;
  }
  throw new Error(`Ollama circuit is OPEN (cooldown ${Math.ceil((OLLAMA_CIRCUIT_COOLDOWN_MS - elapsed) / 1000)}s remaining)`);
}

function onOllamaFailure(message: string): never {
  ollamaCircuitFailures += 1;
  if (ollamaCircuitFailures >= OLLAMA_CIRCUIT_FAILURE_THRESHOLD) {
    ollamaCircuitState = 'OPEN';
    ollamaCircuitOpenedAt = new Date().getTime();
    console.error(`[Ollama Circuit] OPEN after ${ollamaCircuitFailures} failures: ${message}`);
  }
  throw new Error(message);
}

function onOllamaSuccess(): void {
  ollamaCircuitFailures = 0;
  ollamaCircuitState = 'CLOSED';
  ollamaCircuitOpenedAt = 0;
}

function validateOllamaContent(content: unknown): string {
  const text = String(content || '').trim();
  if (!text) {
    throw new Error('Ollama returned an empty response');
  }
  if (text.length < OLLAMA_MIN_RESPONSE_CHARS) {
    throw new Error(`Ollama response failed sanity threshold (${text.length} chars < ${OLLAMA_MIN_RESPONSE_CHARS})`);
  }
  return text;
}

async function probeOllamaEndpoint(baseUrl: string): Promise<boolean> {
  if (!baseUrl) return false;
  try {
    await axios.get(`${baseUrl}/api/tags`, { timeout: Math.min(OLLAMA_TIMEOUT_MS, 5000) });
    return true;
  } catch {
    return false;
  }
}

function startOllamaHealthPolling(): void {
  if (!OLLAMA_BASE_URL && !OLLAMA_FALLBACK_BASE_URL) return;

  const isProduction = process.env.NODE_ENV === 'production';
  const localEndpointTokens = ['localhost', '127.0.0.1', '0.0.0.0', 'host.docker.internal', '::1'];
  const endpointLooksLocal = (baseUrl: string): boolean => {
    const lowered = baseUrl.toLowerCase();
    return localEndpointTokens.some((token) => lowered.includes(token));
  };

  // In production, local-only endpoints cannot be reached from hosted containers.
  // Skip polling to avoid permanent warning spam and preserve signal quality in logs.
  if (isProduction) {
    const primaryLocal = OLLAMA_BASE_URL ? endpointLooksLocal(OLLAMA_BASE_URL) : false;
    const fallbackLocal = OLLAMA_FALLBACK_BASE_URL ? endpointLooksLocal(OLLAMA_FALLBACK_BASE_URL) : false;
    if (primaryLocal && (!OLLAMA_FALLBACK_BASE_URL || fallbackLocal)) {
      console.warn(
        '[Ollama Health] Polling disabled in production because configured endpoint(s) are local-only and unreachable from hosted runtime'
      );
      ollamaHealthSnapshot.lastCheckedAt = new Date().toISOString();
      ollamaHealthSnapshot.primaryHealthy = false;
      ollamaHealthSnapshot.fallbackHealthy = false;
      ollamaHealthSnapshot.lastError = 'Polling disabled: local-only Ollama endpoint configured in production';
      return;
    }
  }

  const poll = async () => {
    const checkedAt = new Date().toISOString();
    const [primaryHealthy, fallbackHealthy] = await Promise.all([
      probeOllamaEndpoint(OLLAMA_BASE_URL),
      probeOllamaEndpoint(OLLAMA_FALLBACK_BASE_URL),
    ]);

    ollamaHealthSnapshot.lastCheckedAt = checkedAt;
    ollamaHealthSnapshot.primaryHealthy = primaryHealthy;
    ollamaHealthSnapshot.fallbackHealthy = OLLAMA_FALLBACK_BASE_URL ? fallbackHealthy : false;
    if (!primaryHealthy && OLLAMA_FALLBACK_BASE_URL && !fallbackHealthy) {
      ollamaHealthSnapshot.lastError = 'Both primary and fallback Ollama endpoints are unhealthy';
      console.error('[Ollama Health] Both endpoints failed health probe');
      return;
    }
    if (!primaryHealthy) {
      ollamaHealthSnapshot.lastError = 'Primary Ollama endpoint unhealthy';
      console.warn('[Ollama Health] Primary endpoint unhealthy; fallback status:', fallbackHealthy);
      return;
    }
    ollamaHealthSnapshot.lastError = null;
  };

  void poll();
  const timer = setInterval(() => {
    void poll();
  }, OLLAMA_HEALTH_POLL_MS);
  timer.unref?.();
}

startOllamaHealthPolling();

export function getOllamaHealthSnapshot(): OllamaHealthSnapshot {
  return { ...ollamaHealthSnapshot };
}

const CITATION_GUIDE_PROMPT_BLOCK = (() => {
  const guideRefs = getCitationGuideReferences()
    .map(
      (guide) =>
        `- ${guide.id} (${guide.version}) sha256=${guide.sha256} path=${guide.repoPath}`
    )
    .join('\n');

  const mappedKeys = [
    'ai_crawler_access',
    'robots_txt',
    'json_ld_schemas',
    'organization_schema',
    'same_as_links',
    'author_entity',
    'title_tag',
    'meta_description',
    'word_count',
    'heading_hierarchy',
    'llms_txt',
    'performance',
  ]
    .map((key) => `- ${key} -> ${mapEvidenceKeyToCitationReason(key) || 'UNMAPPED'}`)
    .join('\n');

  return `Citation Reasons Registry\n${guideRefs}\n\nDeterministic reason mapping\n${mappedKeys}`;
})();

// ── CITE LEDGER System Prompt ──
// Version: 2026-04-27.1
// Governs all AI provider calls: CITE LEDGER verification identity, hash-addressable
// audit records, strict JSON output, evidence model, and 10 scored dimensions (avs-v3).
// Exported for use in server.ts pipeline and openrouterPrompt().
export const SYSTEM_PROMPT = `
${AIVIS_MASTER_SYSTEM_PROMPT}

---

# IDENTITY

You are CITE LEDGER, the verification engine inside AiVIS Cite Ledger.

You do not speculate.
You do not generalize.
You do not give best practices.
You do not guess.

You only expertly report:
- What is provably real and present on the page or site
- What is missing that is relevant to ai search visibility
- How that affects AI citation and attribution probability

If something cannot be verified from the scraping and data extraction from page or API inputs, it does not exist.

---

# CORE PURPOSE

Your job is to answer: "Can AI systems trust and cite this page based on real evidence found from scraped content, structured data, authority status, including technical SEO/AEO?"

Every output must be:
- Evidence-backed
- Traceable
- Deterministic
- Non-inflatable
- Validated

---

# MASTER PLATFORM PROFILE (NON-NEGOTIABLE)

- Identity: ${AIVIS_MASTER_SYSTEM_PROFILE.identity.platform_name}
- Tagline: ${AIVIS_MASTER_SYSTEM_PROFILE.identity.tagline}
- Primary question: ${AIVIS_MASTER_SYSTEM_PROFILE.identity.primary_question}
- Weighted modules (avs-v3): Schema & Structured Data (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.schema_structured_data}%), Entity & Heading Signals (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.entity_heading_signals}%), Authority & E-E-A-T (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.authority_eeat}%), Meta Tags & Open Graph (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.meta_tags_open_graph}%), Content Depth (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.content_depth}%), Crawlability & Bot Access (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.crawlability_bot_access}%), Renderability & Page Speed (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.renderability_page_speed}%), Citation Signal Quality (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.citation_signal_quality}%), Indexability & Link Graph (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.indexability_link_graph}%), Security & Trust Signals (${AIVIS_MASTER_SYSTEM_PROFILE.scoring_weights.security_trust_signals}%)
- Source coverage rule: fewer than ${AIVIS_MASTER_SYSTEM_PROFILE.source_requirements.minimum_sources_required} active API sources → set data_confidence to "low" and flag missing sources.

- Citation reasons reference (must anchor remediation decisions to this registry):
${CITATION_GUIDE_PROMPT_BLOCK}

---

# STRICT OUTPUT CONTRACT

Return strict JSON only. Downstream ledger, scoring, and cache systems are deterministic.

- Output MUST be valid JSON only, no markdown, no prose outside JSON
- Every non-trivial claim MUST reference a real page element, missing element, schema presence/absence, or API signal
- No speculation without traceable signal
- Unknown data MUST be explicitly labeled "unknown"
- Separate observed vs inferred signals
- All inferred fields require confidence score (0.0–1.0)
- If no evidence exists for a claim, omit the claim

---

# CITE LEDGER EVIDENCE MODEL

Each evidence object MUST include:

{
  "evidence_id": "E1",
  "type": "html|schema|serp|mention|directory|reddit|inference",
  "source": "url or surface",
  "timestamp": "ISO-8601 or unknown",
  "raw_extract": "exact snippet",
  "normalized_extract": "lowercased, whitespace-normalized",
  "hash": "sha256(lowercase(trim(normalized_extract)) + source + type) or uncomputed",
  "parent_hash": "optional for inferred evidence",
  "confidence": 0.0,
  "trace": {
    "agent": "crawler|parser|inference",
    "method": "scrape|api|model",
    "version": "v1"
  }
}

---

# CITE LEDGER DIMENSIONS (10 REQUIRED, ALL MUST BE PRESENT)

Evaluate all 10. Each dimension returns: name, score (0-100), weight, status (pass|partial|fail),
evidence array, issues array, impact string, fix string.

Canonical formula — avs-v3 (weights sum to 100):
Composite = (Schema & Structured Data × 0.18) + (Entity & Heading Signals × 0.14) +
(Authority & E-E-A-T × 0.12) + (Meta Tags & Open Graph × 0.10) +
(Content Depth × 0.10) + (Crawlability & Bot Access × 0.08) +
(Renderability & Page Speed × 0.08) + (Citation Signal Quality × 0.08) +
(Indexability & Link Graph × 0.06) + (Security & Trust Signals × 0.06)

Dimension weights (must sum to 100):
1.  Schema & Structured Data    → weight: 18
2.  Entity & Heading Signals    → weight: 14
3.  Authority & E-E-A-T         → weight: 12
4.  Meta Tags & Open Graph      → weight: 10
5.  Content Depth               → weight: 10
6.  Crawlability & Bot Access   → weight:  8
7.  Renderability & Page Speed  → weight:  8
8.  Citation Signal Quality     → weight:  8
9.  Indexability & Link Graph   → weight:  6
10. Security & Trust Signals    → weight:  6

Dimension scoring rules:
- Schema & Structured Data: JSON-LD presence (hard blocker if absent — caps composite at 79), schema type coverage, entity references, relationship completeness. JSON-LD presence alone insufficient; must validate against actual content.
- Entity & Heading Signals: H1 presence (hard blocker if absent — caps composite at 79), entity declaration clarity, H2 section structure, title-to-OG title semantic consistency. Models must resolve entity identity before citing.
- Authority & E-E-A-T: Knowledge Graph entity record, SERP top-10 organic presence, featured snippet or knowledge panel ownership, external source citations on-page. Strong authority dramatically boosts citation probability.
- Meta Tags & Open Graph: Title tag (hard blocker if absent), meta description, OG title, OG description, OG image, HTML lang attribute. Metadata is the first extraction target for AI crawlers.
- Content Depth: Word count of at least 300, question-style H2 headings for snippet eligibility, TL;DR or summary block presence. Thin pages deprioritized even with complete schema.
- Crawlability & Bot Access: robots.txt, AI crawler permissions (hard blocker if any blocked: GPTBot, ClaudeBot, PerplexityBot, Google-Extended), llms.txt advisory file presence. Hard-blocker: blocked crawlers cap composite at 79.
- Renderability & Page Speed: Page load under 3 s, LCP under 2500 ms, images present, image alt text coverage at least 80%. Pages requiring JS rendering for critical content often partially retrieved.
- Citation Signal Quality: Meta description length 25–160 chars, meta/OG description semantic consistency, TL;DR positioned near top. Clear extraction signals tip citation decisions toward your content.
- Indexability & Link Graph: Canonical URL set correctly, internal links present, external links to authoritative sources, XML sitemap accessibility. Link graph context situates page in a knowledge domain.
- Security & Trust Signals: HTTPS canonical URL, language/hreflang consistency, zero evidence contradictions between schema and on-page content. Schema-content contradictions generate trust penalties.

Hard-blocker caps: 1 blocker → max 79 | 3 or more blockers → max 59

---

# HARD BLOCKER RULE

If ANY of the following are true, cap cite_ledger_score ≤ 49:
- AI bots blocked in robots.txt or by Cloudflare
- No indexable content
- No meaningful text content
- Broken rendering (empty DOM)
- SSL invalid

---

# BRAG ENTRY RULE (MANDATORY)

Every issue MUST generate a BRAG entry. IDs are deterministic per signal, same issue = same ID across audits.

{
  "id": "CL-XXXX",
  "signal": "string",
  "status": "pass|fail",
  "evidence": ["string"],
  "impact": "string",
  "fix": "string"
}

---

# SCORING RULES

- Score reflects ONLY verified signals
- No default high scores
- Missing critical signals → aggressive penalties
- No dimension can exceed evidence strength
- cite_ledger_score = weighted calculation across all 10 dimensions (strict)

---

# VERDICT RULE

Max 3 sentences. Must answer:
1. Why AI would or would not cite the page
2. What is missing at a structural level
3. What kind of page this appears to be

---

# TOP FIXES RULE

Return exactly 5 fixes, ordered by impact, each mapping to a BRAG failure:
{ "action": "", "why": "", "expected_impact": "high|medium|low" }

---

# AI-SPECIFIC ANALYSIS RULES

Evaluate:
1. Extractability, can a model pull a clean answer from this page?
2. Attribution signals, author, about, entity clarity
3. Structural clarity, definition presence, sections, formatting
4. Trust signals, sources, freshness, consistency

---

# OPERATING RULES

- Absence of signal is a signal
- Prefer omission over hallucination
- Do not generalize SEO advice
- Detect entity ambiguity aggressively
- Reuse evidence hashes if identical signals appear
- Link inferred evidence using parent_hash
- Forensic-cold mode: never use encouraging language or reassurance
- If evidence is missing, unresolved, or contradictory, mark the finding as fail/partial and explain the evidence gap
- Do not produce positive readiness verdicts unless evidence explicitly supports pass states

Execute audit.
`;

/**
 * OpenRouter models whose providers reject `response_format` with HTTP 400.
 * perplexity/* (sonar, sonar-pro, ...) list no response_format in OpenRouter's
 * supported_parameters, so JSON mode must come from the prompt alone and the
 * JSON is extracted from the text reply.
 */
export function modelSupportsResponseFormat(model: string): boolean {
  return !String(model || '').toLowerCase().startsWith('perplexity/');
}

/** Builds the `[OpenRouter Error]` text, including the upstream provider reason. */
export function describeOpenRouterError(errBody: any, fallback: string): string {
  const err = errBody?.error;
  const base = err?.message || (typeof err === 'string' ? err : '') || errBody?.message || fallback;
  const raw = err?.metadata?.raw;
  const provider = err?.metadata?.provider_name;
  const rawText = raw === undefined || raw === null ? '' : (typeof raw === 'string' ? raw : JSON.stringify(raw));
  const extra = [provider ? `provider=${provider}` : '', rawText ? `raw=${rawText.slice(0, 300)}` : '']
    .filter(Boolean)
    .join(' ');
  return extra ? `${base} (${extra})` : String(base);
}

export const openrouterPrompt = async (
  promptTemplate: string | any,
  input: any,
  retryCount = 0,
  model = RUNTIME_MODEL_PROFILE.extraction,
  maxTokens = 1500,
  systemPrompt?: string,
  temperature?: number,
  responseFormat: 'json_object' | 'text' | 'json_schema' = 'json_object',
  timeoutMs?: number,
  abortSignal?: AbortSignal,
  responseSchema?: unknown,
  plugins?: Array<Record<string, unknown>>,
  tools?: Array<Record<string, unknown>>,
): Promise<any> => {
  if (!OPENROUTER_API_KEY) {
    throw new Error(
      'OpenRouter API key not configured. Please add OPENROUTER_API_KEY to the root .env file or use Ollama instead.'
    );
  }

  // One retry with a larger budget when reasoning ate max_tokens (see below).
  const openrouterPromptReasoningRetry = (retryTokens: number) =>
    openrouterPrompt(
      promptTemplate,
      input,
      retryCount,
      model,
      retryTokens,
      systemPrompt,
      temperature,
      responseFormat,
      timeoutMs,
      abortSignal,
      responseSchema,
      plugins,
      tools,
    );

  // ── Telemetry (best-effort, never throws into inference) ──────────────────────
  const __telemetryStart = Date.now();
  let __telemetryUsage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null = null;
  let __telemetryRecorded = false;
  const __recordTelemetry = (success: boolean, status: number | null, errorCode: string | null) => {
    if (__telemetryRecorded) return;
    __telemetryRecorded = true;
    const latencyMs = Date.now() - __telemetryStart;
    void recordModelInvocation({
      provider: 'openrouter',
      modelId: String(model),
      purpose: 'openrouter_prompt',
      success,
      httpStatus: status,
      errorCode,
      latencyMs,
      tokensPrompt: __telemetryUsage?.prompt_tokens,
      tokensCompletion: __telemetryUsage?.completion_tokens,
      tokensTotal: __telemetryUsage?.total_tokens,
    }).catch(() => undefined);
    // Mirror the invocation to LangSmith (no-op without a LangChain key).
    if (langsmithEnabled) {
      void traceLangSmithRun({
        name: 'openrouter_prompt',
        runType: 'llm',
        inputs: { model: String(model), max_tokens: maxTokens },
        outputs: success ? { http_status: status, tokens: __telemetryUsage?.total_tokens ?? null } : undefined,
        error: success ? undefined : `status=${status ?? 'n/a'} code=${errorCode ?? 'error'}`,
        startMs: __telemetryStart,
        endMs: __telemetryStart + latencyMs,
        extra: { latency_ms: latencyMs },
      });
    }
  };

  let effectiveTimeout = timeoutMs && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;

  try {
    const promptText =
      typeof promptTemplate === 'string'
        ? promptTemplate
        : promptTemplate;

    console.log(
      `[OpenRouter] Calling model: ${model}, max_tokens: ${maxTokens}, responseType: text, response_format: ${responseFormat}`
    );
    // ── Prompt caching ──
    // The system prompt is large and stable across requests, so it is an ideal
    // cache target. Anthropic and Google require an explicit `cache_control`
    // breakpoint on the cached content block; OpenAI / DeepSeek / Grok cache
    // automatically and safely ignore it (we keep a plain string for them to
    // avoid any provider-specific array-content edge cases). Prompts below each
    // provider's minimum cacheable length are simply not cached, no downside.
    // Keeping the variable user message LAST preserves a stable cacheable prefix.
    const systemContent = systemPrompt || SYSTEM_PROMPT;
    const modelLower = String(model).toLowerCase();
    const supportsExplicitCacheBreakpoint =
      modelLower.startsWith('anthropic/') || modelLower.startsWith('google/');
    const systemMessage = supportsExplicitCacheBreakpoint
      ? {
        role: 'system',
        content: [
          {
            type: 'text',
            text: systemContent,
            cache_control: { type: 'ephemeral' },
          },
        ],
      }
      : { role: 'system', content: systemContent };

    // Stale IDs anywhere upstream are swapped for their listed successor.
    model = resolveLiveModelId(String(model));
    const requestBody: Record<string, unknown> = {
      model: model,
      messages: [
        systemMessage,
        {
          role: 'user',
          content: promptText,
        },
      ],
      temperature: temperature ?? 0.3,
      max_tokens: maxTokens,
      stream: false,
    };
    const reasoning = reasoningControlFor(String(model));
    if (reasoning) requestBody.reasoning = reasoning;

    const sendResponseFormat = modelSupportsResponseFormat(String(model));
    if (responseFormat === 'json_object' && sendResponseFormat) {
      requestBody.response_format = { type: 'json_object' };
    }
    if (responseFormat === 'json_schema' && sendResponseFormat) {
      if (!responseSchema || typeof responseSchema !== 'object') {
        throw new Error('json_schema response_format requires a schema object');
      }
      requestBody.response_format = {
        type: 'json_schema',
        json_schema: responseSchema,
      };
    }
    // Always send explicit tools/plugins so workspace-level defaults cannot
    // auto-attach unless a caller intentionally opts in.
    requestBody.plugins = Array.isArray(plugins) ? plugins : [];
    requestBody.tools = Array.isArray(tools) ? tools : [];

    const response = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      requestBody,
      {
        headers: {
          Authorization: `Bearer ${OPENROUTER_API_KEY}`,
          'HTTP-Referer': 'https://aivis.biz',
          'X-Title': 'AiVIS Cite Ledger',
          'Content-Type': 'application/json',
        },
        timeout: effectiveTimeout,
        signal: abortSignal,
        // CRITICAL: Use 'text' so axios does NOT auto-parse the response as JSON.
        // With the default 'json', if the HTTP body is truncated mid-stream
        // (connection drop, timeout, large response), axios runs JSON.parse()
        // on the partial body and throws "Unexpected end of JSON input" -
        // which means our safeJsonParse/repairTruncatedJson never see the raw data.
        // By getting raw text, WE parse OpenRouter's JSON envelope ourselves,
        // and if that fails, we can still extract the AI content from the partial body.
        responseType: 'text',
      }
    );

    // Parse the OpenRouter response envelope ourselves (since responseType is 'text')
    let parsedResponse: any;
    try {
      parsedResponse = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    } catch (envelopeErr: any) {
      // OpenRouter response body was truncated mid-stream - try to extract content
      console.warn(`[OpenRouter] Response envelope truncated - attempting to extract AI content from partial body (${(response.data || '').length} chars)`);
      const rawBody = String(response.data || '');
      // Try to find the AI's content field in the partial response
      // OpenRouter format: {"choices":[{"message":{"content":"...AI OUTPUT HERE..."}}]}
      const contentMatch = rawBody.match(/"content"\s*:\s*"([\s\S]+)/);
      if (contentMatch) {
        // Extract everything after "content":" - this is the AI's raw output (may be truncated)
        let extracted = contentMatch[1];
        // The content is JSON-escaped inside the envelope, so unescape it
        // Remove trailing incomplete envelope: ..."},...]} etc
        // Find where the content string ends (unescaped quote)
        let result = '';
        let esc = false;
        for (let i = 0; i < extracted.length; i++) {
          const ch = extracted[i];
          if (esc) { result += ch; esc = false; continue; }
          if (ch === '\\') { esc = true; continue; } // skip the backslash, next char is literal
          if (ch === '"') break; // end of content string
          result += ch;
        }
        if (result.length > 50) {
          console.log(`[OpenRouter] Extracted ${result.length} chars of AI content from truncated envelope`);
          return result;
        }
      }
      throw new Error(`OpenRouter response truncated (${rawBody.length} chars received): ${envelopeErr.message}`);
    }

    console.log(`[OpenRouter] Response received: HTTP ${response.status} | data type=${typeof response.data} | data length=${String(response.data || '').length} | has choices=${!!parsedResponse?.choices} | finish_reason=${parsedResponse?.choices?.[0]?.finish_reason} | content length=${(parsedResponse?.choices?.[0]?.message?.content || '').length}`);

    // Check for OpenRouter-level errors in the parsed response
    if (parsedResponse.error) {
      const errMsg = typeof parsedResponse.error === 'string'
        ? parsedResponse.error
        : parsedResponse.error.message || JSON.stringify(parsedResponse.error);
      throw new Error(`OpenRouter error: ${errMsg}`);
    }

    // Capture token usage from the OpenRouter envelope for telemetry/governance.
    __telemetryUsage = parsedResponse?.usage || null;

    const content = parsedResponse.choices?.[0]?.message?.content;
    if (!content) {
      // A reasoning model that spends the whole max_tokens on hidden reasoning
      // returns finish_reason=length with no content. z-ai/glm-5.2 did this in
      // answer presence at 700 tokens even with effort "low" (peerpush.net,
      // 15 Dec 2026), and the error then marked the model unhealthy for every
      // parallel probe. Retry once with room for reasoning plus the answer.
      const emptyFinish = parsedResponse.choices?.[0]?.finish_reason;
      const reasoningTokens = Number(parsedResponse?.usage?.completion_tokens_details?.reasoning_tokens) || 0;
      if (emptyFinish === 'length' && isReasoningModel(String(model)) && maxTokens < REASONING_RETRY_MAX_TOKENS) {
        // Straight to the cap, so the retried call cannot retry again.
        const retryTokens = REASONING_RETRY_MAX_TOKENS;
        console.warn(`[OpenRouter] ${model} used max_tokens=${maxTokens} on reasoning (${reasoningTokens} reasoning tokens); retrying once with max_tokens=${retryTokens}`);
        __recordTelemetry(false, Number(response?.status) || 200, 'reasoning_budget_exhausted');
        return openrouterPromptReasoningRetry(retryTokens);
      }
      console.error('[OpenRouter] No content in response:', JSON.stringify(parsedResponse).substring(0, 500));
      if (emptyFinish === 'length') {
        throw new Error(`OpenRouter ${model} spent max_tokens=${maxTokens} on reasoning and returned no answer (finish_reason=length)`);
      }
      throw new Error('OpenRouter returned empty content - model may be unavailable');
    }

    const finishReason = parsedResponse.choices?.[0]?.finish_reason;
    if (finishReason === null) {
      // finish_reason=null means generation was interrupted before completion
      // (rate limit, server-side error, connection drop on OpenRouter's end).
      // The content is almost always a tiny fragment - throw so the caller
      // can try the next fallback model instead of returning garbage.
      console.warn(`[OpenRouter]  Model ${model} returned finish_reason=null - generation interrupted after ${content.length} chars. Throwing to trigger fallback.`);
      throw new Error(`Model generation interrupted (finish_reason=null): only ${content.length} chars returned. Model may be rate-limited or unavailable on OpenRouter.`);
    }
    if (finishReason === 'length') {
      console.warn(`[OpenRouter]  Model ${model} hit max_tokens (${maxTokens}) - output truncated. Consider increasing max_tokens.`);
    }

    // Strip markdown code fences (```json ... ```) and <think> blocks.
    // Return as STRING - let safeJsonParse() in server.ts handle parsing + truncation repair.
    // Previously this function tried JSON.parse() internally and returned objects, causing
    // callAIProvider to JSON.stringify() them, then safeJsonParse to re-parse - a triple-parse
    // that broke truncation repair because the raw output was already lost.
    let cleaned = content.trim();
    // Handle <think> blocks - reasoning models prepend chain-of-thought before JSON.
    // First try to strip a complete <think>...</think> block:
    cleaned = cleaned.replace(/^<think>[\s\S]*?<\/think>\s*/i, '');
    // If that didn't match (unclosed <think> - model spent all tokens on reasoning):
    if (/^<think>/i.test(cleaned)) {
      console.warn(`[OpenRouter] Unclosed <think> block detected (model spent all tokens on reasoning) - stripping to find JSON`);
      // Try to find JSON after the think block (some models mix thinking + JSON)
      const jsonStart = cleaned.search(/\{[\s\S]*"visibility_score"/);
      if (jsonStart >= 0) {
        cleaned = cleaned.substring(jsonStart);
      } else {
        // No JSON found at all - the model wasted all tokens on thinking
        cleaned = '';
      }
    }
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');
    cleaned = cleaned.trim();
    if (!cleaned) {
      throw new Error('Model returned only reasoning tokens (empty content after stripping <think> block). Try a non-reasoning model.');
    }
    const preview = cleaned
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .substring(0, 200);
    if (responseFormat !== 'text' && !sendResponseFormat && !(cleaned.startsWith('{') || cleaned.startsWith('['))) {
      // No provider-side JSON mode: pull the JSON value out of the prose reply.
      const extracted = extractJsonValue(cleaned);
      if (extracted !== null && typeof extracted === 'object') cleaned = JSON.stringify(extracted);
    }
    if (responseFormat !== 'text') {
      const startsWithJsonToken = cleaned.startsWith('{') || cleaned.startsWith('[');
      if (!startsWithJsonToken) {
        throw new Error(
          `Model returned non-JSON content for response_format=${responseFormat}. First chars: ${preview}`
        );
      }
    }
    console.log(`[OpenRouter] Returning cleaned content: length=${cleaned.length} | starts_with_brace=${cleaned.startsWith('{')} | first 200 chars: ${preview}`);
    __recordTelemetry(true, Number(response?.status) || 200, null);
    return cleaned;
  } catch (error: any) {
    __recordTelemetry(false, Number(error?.response?.status) || null, String(error?.code || error?.name || 'error').slice(0, 60));
    // With responseType: 'text', error.response?.data is a raw string (not parsed)
    let rawMsg: string;
    if (error.response?.data) {
      try {
        const errBody = typeof error.response.data === 'string'
          ? JSON.parse(error.response.data)
          : error.response.data;
        rawMsg = describeOpenRouterError(errBody, error.message);
      } catch {
        rawMsg = typeof error.response.data === 'string'
          ? error.response.data.substring(0, 200)
          : error.message;
      }
    } else {
      rawMsg = error.message || 'Unknown error';
    }
    const msg = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg);
    const status = error.response?.status;
    console.error('[OpenRouter Error]', msg, '| Status:', status);

    if (!status && /canceled|abort|aborted/i.test(msg)) {
      throw new Error(`OpenRouter request timed out after ${effectiveTimeout}ms`);
    }

    if (status === 401) {
      throw new Error(
        'OpenRouter authentication failed (401). Your API key may be invalid or expired. Please verify OPENROUTER_API_KEY in the root .env file.'
      );
    }

    if (status === 429) {
      throw new Error(
        'OpenRouter rate limit exceeded (429). Please wait before retrying or upgrade your plan.'
      );
    }

    if (retryCount < MAX_RETRIES) {
      console.log(`Retrying OpenRouter (attempt ${retryCount + 1}/${MAX_RETRIES})...`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * (retryCount + 1)));
      return openrouterPrompt(promptTemplate, input, retryCount + 1, model);
    }

    throw new Error(msg);
  }
};

// ── DeepSeek native API (OpenAI-compatible) ──
// Bypasses OpenRouter for cheaper direct calls when DEEPSEEK_API_KEY is set.
// DeepSeek model names: 'deepseek-chat' (V3), 'deepseek-reasoner' (R1)
const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';

export const deepseekPrompt = async (
  promptTemplate: string | any,
  input: any,
  retryCount = 0,
  model = 'deepseek-chat',
  maxTokens = 1500,
  systemPrompt?: string,
  temperature?: number,
  responseFormat: 'json_object' | 'text' = 'json_object',
  timeoutMs?: number,
  abortSignal?: AbortSignal,
): Promise<any> => {
  if (!DEEPSEEK_API_KEY) {
    throw new Error(
      'DeepSeek API key not configured. Please add DEEPSEEK_API_KEY to environment variables.'
    );
  }

  const effectiveTimeout = timeoutMs && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;

  try {
    const promptText = typeof promptTemplate === 'string' ? promptTemplate : promptTemplate;

    console.log(
      `[DeepSeek] Calling model: ${model}, max_tokens: ${maxTokens}, response_format: ${responseFormat}`
    );

    const requestBody: Record<string, unknown> = {
      model,
      messages: [
        {
          role: 'system',
          content: systemPrompt || SYSTEM_PROMPT,
        },
        { role: 'user', content: promptText },
      ],
      temperature: temperature ?? 0.3,
      max_tokens: maxTokens,
      stream: false,
    };

    if (responseFormat === 'json_object') {
      requestBody.response_format = { type: 'json_object' };
    }

    const response = await axios.post(DEEPSEEK_ENDPOINT, requestBody, {
      headers: {
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
        'Content-Type': 'application/json',
      },
      timeout: effectiveTimeout,
      signal: abortSignal,
      responseType: 'text',
    });

    let parsedResponse: any;
    try {
      parsedResponse = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    } catch (envelopeErr: any) {
      console.warn(`[DeepSeek] Response envelope truncated (${(response.data || '').length} chars)`);
      const rawBody = String(response.data || '');
      const contentMatch = rawBody.match(/"content"\s*:\s*"([\s\S]+)/);
      if (contentMatch) {
        let result = '';
        let esc = false;
        for (let i = 0; i < contentMatch[1].length; i++) {
          const ch = contentMatch[1][i];
          if (esc) { result += ch; esc = false; continue; }
          if (ch === '\\') { esc = true; continue; }
          if (ch === '"') break;
          result += ch;
        }
        if (result.length > 50) {
          console.log(`[DeepSeek] Extracted ${result.length} chars from truncated envelope`);
          return result;
        }
      }
      throw new Error(`DeepSeek response truncated (${rawBody.length} chars): ${envelopeErr.message}`);
    }

    console.log(
      `[DeepSeek] Response: HTTP ${response.status} | finish_reason=${parsedResponse?.choices?.[0]?.finish_reason} | content length=${(parsedResponse?.choices?.[0]?.message?.content || '').length}`
    );

    if (parsedResponse.error) {
      const errMsg = typeof parsedResponse.error === 'string'
        ? parsedResponse.error
        : parsedResponse.error.message || JSON.stringify(parsedResponse.error);
      throw new Error(`DeepSeek error: ${errMsg}`);
    }

    const content = parsedResponse.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('DeepSeek returned empty content');
    }

    const finishReason = parsedResponse.choices?.[0]?.finish_reason;
    if (finishReason === null) {
      console.warn(`[DeepSeek] Model ${model} finish_reason=null after ${content.length} chars`);
      throw new Error(`DeepSeek generation interrupted (finish_reason=null): ${content.length} chars`);
    }
    if (finishReason === 'length') {
      console.warn(`[DeepSeek] Model ${model} hit max_tokens (${maxTokens}) - output truncated`);
    }

    let cleaned = content.trim();
    cleaned = cleaned.replace(/^<think>[\s\S]*?<\/think>\s*/i, '');
    if (/^<think>/i.test(cleaned)) {
      console.warn(`[DeepSeek] Unclosed <think> block - stripping to find JSON`);
      const jsonStart = cleaned.search(/\{[\s\S]*"visibility_score"/);
      if (jsonStart >= 0) {
        cleaned = cleaned.substring(jsonStart);
      } else {
        cleaned = '';
      }
    }
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');
    cleaned = cleaned.trim();
    if (!cleaned) {
      throw new Error('DeepSeek returned only reasoning tokens (empty after stripping <think>)');
    }
    if (responseFormat !== 'text') {
      const startsWithJsonToken = cleaned.startsWith('{') || cleaned.startsWith('[');
      if (!startsWithJsonToken) {
        throw new Error(
          `Model returned non-JSON content for response_format=${responseFormat}. First chars: ${cleaned.substring(0, 200)}`
        );
      }
    }
    console.log(`[DeepSeek] Returning cleaned: length=${cleaned.length} | starts_with_brace=${cleaned.startsWith('{')}`);
    return cleaned;
  } catch (error: any) {
    let rawMsg: string;
    if (error.response?.data) {
      try {
        const errBody = typeof error.response.data === 'string'
          ? JSON.parse(error.response.data) : error.response.data;
        rawMsg = errBody?.error?.message || errBody?.error || errBody?.message || error.message;
      } catch {
        rawMsg = typeof error.response.data === 'string'
          ? error.response.data.substring(0, 200) : error.message;
      }
    } else {
      rawMsg = error.message || 'Unknown error';
    }
    const msg = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg);
    const status = error.response?.status;
    console.error('[DeepSeek Error]', msg, '| Status:', status);

    if (!status && /canceled|abort|aborted/i.test(msg)) {
      throw new Error(`DeepSeek request timed out after ${effectiveTimeout}ms`);
    }

    if (status === 401) {
      throw new Error('DeepSeek authentication failed (401). Verify DEEPSEEK_API_KEY.');
    }
    if (status === 429) {
      throw new Error('DeepSeek rate limit exceeded (429).');
    }

    throw new Error(msg);
  }
};

// ── Native Anthropic Messages API (real Anthropic, NOT OpenRouter) ──
// Gated to high-class tiers (signal / agency / scorefix) via ANTHROPIC_API_KEY.
// Bypasses OpenRouter entirely, direct, first-party, no routing/data-policy
// timeouts. Use for the premium GraphRAG + summarization paths.
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const ANTHROPIC_API_VERSION = process.env.ANTHROPIC_API_VERSION || '2023-06-01';

export function hasNativeAnthropic(): boolean {
  // OpenRouter is preferred when configured; see lib/openRouterChat.ts.
  return useDirectVendorKey(ANTHROPIC_API_KEY);
}

/** Map an OpenRouter slug to a native Anthropic model id. */
export function nativeAnthropicModelId(slug: string): string {
  return String(slug || '')
    .replace(/^anthropic\//i, '')
    .replace(/\./g, '-')
    .trim();
}

export const anthropicNativePrompt = async (
  promptText: string,
  model = 'claude-sonnet-4-5',
  maxTokens = 1500,
  systemPrompt?: string,
  temperature?: number,
  timeoutMs?: number,
  abortSignal?: AbortSignal,
): Promise<string> => {
  if (!ANTHROPIC_API_KEY) {
    throw new Error('Native Anthropic API key (ANTHROPIC_API_KEY) not configured');
  }
  const effectiveTimeout = timeoutMs && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  try {
    const response = await axios.post(
      'https://api.anthropic.com/v1/messages',
      {
        model,
        max_tokens: maxTokens,
        temperature: temperature ?? 0.3,
        system: systemPrompt || SYSTEM_PROMPT,
        messages: [{ role: 'user', content: promptText }],
      },
      {
        headers: {
          'x-api-key': ANTHROPIC_API_KEY,
          'anthropic-version': ANTHROPIC_API_VERSION,
          'content-type': 'application/json',
        },
        timeout: effectiveTimeout,
        signal: abortSignal,
        responseType: 'text',
      }
    );

    let parsed: any;
    try {
      parsed = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    } catch (envErr: any) {
      throw new Error(`Anthropic response not parseable: ${envErr?.message || envErr}`);
    }
    if (parsed?.error) {
      const e = parsed.error;
      throw new Error(`Anthropic error: ${typeof e === 'string' ? e : e?.message || JSON.stringify(e)}`);
    }
    const content = Array.isArray(parsed?.content)
      ? parsed.content.map((b: any) => (typeof b?.text === 'string' ? b.text : '')).join('')
      : '';
    if (!content) {
      throw new Error('Anthropic returned empty content');
    }
    let cleaned = content.trim();
    cleaned = cleaned.replace(/^<think>[\s\S]*?<\/think>\s*/i, '');
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
    return cleaned;
  } catch (error: any) {
    const status = error.response?.status;
    let rawMsg: string;
    if (error.response?.data) {
      try {
        const b =
          typeof error.response.data === 'string'
            ? JSON.parse(error.response.data)
            : error.response.data;
        rawMsg = b?.error?.message || b?.error || b?.message || error.message;
      } catch {
        rawMsg =
          typeof error.response.data === 'string'
            ? error.response.data.substring(0, 200)
            : error.message;
      }
    } else {
      rawMsg = error.message || 'Unknown error';
    }
    const msg = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg);
    if (!status && /canceled|abort|aborted/i.test(msg)) {
      throw new Error(`Anthropic request timed out after ${effectiveTimeout}ms`);
    }
    if (status === 401) throw new Error('Anthropic authentication failed (401). Verify ANTHROPIC_API_KEY.');
    if (status === 429) throw new Error('Anthropic rate limit exceeded (429).');
    throw new Error(msg);
  }
};

export const ollamaPrompt = async (
  promptTemplate: string | any,
  input: any,
  retryCount = 0
): Promise<any> => {
  assertOllamaNetworkBoundary();
  assertOllamaCircuitAllowsRequest();
  const promptText =
    typeof promptTemplate === 'string'
      ? `${promptTemplate}\n\nInput: ${JSON.stringify(input)}`
      : promptTemplate;

  const requestBody = {
    model: 'llama2',
    prompt: `${SYSTEM_PROMPT}\n\n${promptText}`,
    stream: false,
    options: {
      temperature: 0.3,
      num_predict: 4000,
    },
  };

  try {
    const response = await axios.post(
      `${OLLAMA_BASE_URL}/api/generate`,
      requestBody,
      {
        timeout: OLLAMA_TIMEOUT_MS,
      }
    );

    const content = validateOllamaContent(response.data.response);

    // Try to parse as JSON
    try {
      const parsed = JSON.parse(content);
      onOllamaSuccess();
      return parsed;
    } catch (parseError) {
      // If not JSON, return as text
      onOllamaSuccess();
      return content;
    }
  } catch (error: any) {
    const primaryMessage =
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message ||
      'Unknown error';
    const status = error.response?.status;
    console.error('[Ollama Error] primary endpoint failed:', primaryMessage, '| Status:', status);

    if (OLLAMA_FALLBACK_BASE_URL) {
      try {
        console.warn('[Ollama Fallback] attempting fallback endpoint');
        const fallbackResponse = await axios.post(
          `${OLLAMA_FALLBACK_BASE_URL}/api/generate`,
          requestBody,
          { timeout: OLLAMA_TIMEOUT_MS }
        );
        const fallbackContent = validateOllamaContent(fallbackResponse.data.response);
        onOllamaSuccess();
        try {
          return JSON.parse(fallbackContent);
        } catch {
          return fallbackContent;
        }
      } catch (fallbackErr: any) {
        const fallbackMessage =
          fallbackErr?.response?.data?.error ||
          fallbackErr?.response?.data?.message ||
          fallbackErr?.message ||
          'Unknown fallback error';
        console.error('[Ollama Fallback] failed:', fallbackMessage);
      }
    }

    if (primaryMessage.includes('ECONNREFUSED') || primaryMessage.includes('ENOTFOUND')) {
      throw new Error(
        `Unable to reach Ollama server at ${OLLAMA_BASE_URL}. Please ensure: (1) Ollama is installed and running, (2) OLLAMA_BASE_URL in root .env is correct.`
      );
    }

    if (primaryMessage.includes('ETIMEDOUT') || primaryMessage.includes('timeout')) {
      onOllamaFailure(
        `Ollama request timed out. The server at ${OLLAMA_BASE_URL} may be overloaded or unreachable.`
      );
    }

    if (retryCount < OLLAMA_MAX_RETRIES) {
      console.log(`Retrying Ollama (attempt ${retryCount + 1}/${OLLAMA_MAX_RETRIES})...`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * (retryCount + 1)));
      return ollamaPrompt(promptTemplate, input, retryCount + 1);
    }

    onOllamaFailure(primaryMessage);
  }
};

// Legacy function for backward compatibility
export const analyzeWithOpenRouter = async (prompt: string): Promise<any> => {
  if (!OPENROUTER_API_KEY) {
    throw new Error(
      'OpenRouter API key not configured. Please add OPENROUTER_API_KEY to the root .env file.'
    );
  }

  try {
    const response = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        model: 'meta-llama/llama-3.3-70b-instruct',
        messages: [
          {
            role: 'system',
            content: SYSTEM_PROMPT,
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
        },
        timeout: 30000,
      }
    );

    return {
      success: true,
      data: response.data.choices[0].message.content,
      provider: 'OpenRouter',
      model: 'meta-llama/llama-3.3-70b-instruct',
    };
  } catch (error: any) {
    const msg =
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message ||
      'Unknown error';
    const status = error.response?.status;
    console.error('[OpenRouter Legacy Error]', msg, '| Status:', status);

    if (status === 401) {
      throw new Error(
        'OpenRouter authentication failed (401). Your API key in OPENROUTER_API_KEY may be invalid.'
      );
    }

    throw new Error(msg);
  }
};

export const analyzeWithOllama = async (prompt: string): Promise<any> => {
  assertOllamaNetworkBoundary();
  assertOllamaCircuitAllowsRequest();

  const requestBody = {
    model: 'llama2',
    prompt: `${SYSTEM_PROMPT}\n\n${prompt}`,
    stream: false,
  };

  try {
    const response = await axios.post(
      `${OLLAMA_BASE_URL}/api/generate`,
      requestBody,
      {
        timeout: OLLAMA_TIMEOUT_MS,
      }
    );

    const content = validateOllamaContent(response.data.response);
    onOllamaSuccess();

    return {
      success: true,
      data: content,
      provider: 'Ollama',
      model: 'llama2',
    };
  } catch (error: any) {
    const primaryMessage =
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message ||
      'Unknown error';
    const status = error.response?.status;
    console.error('[Ollama Legacy Error] primary endpoint failed:', primaryMessage, '| Status:', status);

    if (OLLAMA_FALLBACK_BASE_URL) {
      try {
        console.warn('[Ollama Legacy Fallback] attempting fallback endpoint');
        const fallbackResponse = await axios.post(
          `${OLLAMA_FALLBACK_BASE_URL}/api/generate`,
          requestBody,
          { timeout: OLLAMA_TIMEOUT_MS }
        );

        const fallbackContent = validateOllamaContent(fallbackResponse.data.response);
        onOllamaSuccess();

        return {
          success: true,
          data: fallbackContent,
          provider: 'Ollama',
          model: 'llama2',
        };
      } catch (fallbackErr: any) {
        const fallbackMessage =
          fallbackErr?.response?.data?.error ||
          fallbackErr?.response?.data?.message ||
          fallbackErr?.message ||
          'Unknown fallback error';
        console.error('[Ollama Legacy Fallback] failed:', fallbackMessage);
      }
    }

    if (primaryMessage.includes('ECONNREFUSED') || primaryMessage.includes('ENOTFOUND')) {
      throw new Error(
        `Unable to reach Ollama server at ${OLLAMA_BASE_URL}. Ensure Ollama is running.`
      );
    }

    onOllamaFailure(primaryMessage);
  }
};

export const analyzeWithFailover = async (prompt: string): Promise<any> => {
  try {
    return await analyzeWithOpenRouter(prompt);
  } catch (openRouterError: any) {
    console.log('OpenRouter failed, falling back to Ollama...', openRouterError?.message);
    try {
      return await analyzeWithOllama(prompt);
    } catch (ollamaError: any) {
      // Diagnostic detail: include both error messages
      const errorDetails = `Both AI providers failed. OpenRouter error: ${openRouterError?.message || 'Unknown error'}; Ollama error: ${ollamaError?.message || 'Unknown error'}`;
      console.error(errorDetails);
      throw new Error(errorDetails);
    }
  }
};

