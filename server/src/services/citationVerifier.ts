/**
 * citationVerifier.ts
 *
 * End-to-end citation verification pipeline.
 *
 * Four verification levels (each builds on the previous):
 *
 *   Level 1 — Existence:   Does the cited URL return a 200 and contain real content?
 *   Level 2 — Relevance:   Is the source topically related to the claim?
 *                          (cosine similarity between claim embedding and page chunks)
 *   Level 3 — Support:     Does the source actually back the claim?
 *                          (LLM-as-judge with structured JSON output)
 *   Level 4 — Faithfulness: Does the AI's response accurately represent what the source says?
 *                          (LLM-as-judge comparing AI excerpt against source content)
 *
 * All results are stored in `citation_verification_results` for trend analysis.
 * Callers can request any subset of levels; each level is independently gated
 * so a Level 1 failure short-circuits cleanly without wasting embedding/LLM budget.
 *
 * Based on the AiVIS Citation Verification spec and Wikipedia "Signs of AI writing" (for
 * the six citation problem types: hallucinated, misattributed, out-of-context, stale,
 * overgeneralized, drifted).
 */

import { randomUUID } from 'crypto';
import { getPool } from './postgresql.js';
import { embedText } from './embeddingService.js';
import { callAIProvider, PROVIDERS } from './aiProviders.js';
import { scrapeWebsite } from './scraper.js';
import httpFetch from '../lib/httpClient.js';
import { normalizeAndResolvePublicHttpUrl } from '../lib/urlSafety.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export type SupportLevel = 'full' | 'partial' | 'none' | 'contradicts';

export type CitationProblemType =
  | 'hallucinated'       // Source does not exist
  | 'misattributed'      // Real source, wrong claim attributed
  | 'out_of_context'     // Source real but doesn't support statement
  | 'stale'              // Source exists but content has changed
  | 'overgeneralized'    // Source supports narrow point used broadly
  | 'drifted'            // Model changed meaning across conversation
  | 'unreachable'        // Source could not be observed (timeout, 403, 429, 5xx, blocked): NOT evidence it is fake
  | 'unsupported'        // Source real, judge found no support, relevance not measured (no real embedding)
  | 'none';              // No problem detected

export interface CitationVerificationInput {
  /** The specific claim the AI made. Must be a single assertable statement. */
  claim: string;
  /** The URL the AI cited as the source for that claim. */
  cited_url: string;
  /** The full AI response excerpt (for faithfulness check). Optional. */
  ai_excerpt?: string;
  /** Which verification levels to run. Defaults to all four. */
  levels?: Array<1 | 2 | 3 | 4>;
  /** Link to the citation ledger entry (for traceability). */
  ledger_id?: string;
  /** Link to the originating audit. */
  audit_id?: string;
  /** User ID for quota tracking. */
  user_id?: string;
  /** Trace ID for observability. */
  trace_id?: string;
}

export interface CitationVerificationResult {
  verification_id: string;
  claim: string;
  cited_url: string;

  // ── Level 1: Existence ──────────────────────────────────────────────────
  exists: boolean;
  http_status: number | null;
  page_content_length: number | null;

  // ── Level 2: Relevance ──────────────────────────────────────────────────
  relevance_score: number | null;      // 0.0–1.0; null if not run or page empty
  relevance_method: 'embedding' | 'fallback_hash' | null;
  best_matching_chunk: string | null;  // Top-scoring chunk for transparency

  // ── Level 3: Support (LLM-as-judge) ────────────────────────────────────
  support_level: SupportLevel | null;
  judge_explanation: string | null;
  key_evidence: string | null;         // Direct quote/summary from source
  support_confidence: number | null;   // 0.0–1.0 (model's self-reported confidence)

  // ── Level 4: Faithfulness (LLM-as-judge) ───────────────────────────────
  faithfulness_score: number | null;   // 0.0–1.0; null if ai_excerpt not provided
  faithfulness_issues: string[] | null;

  // ── Diagnosis ───────────────────────────────────────────────────────────
  problem_type: CitationProblemType;
  overall_verdict: 'verified' | 'partial' | 'unverified' | 'contradicted' | 'error';

  // ── Meta ────────────────────────────────────────────────────────────────
  model_used: string | null;
  provider_used: string | null;
  levels_run: number[];
  verified_at: string;
  error?: string;
  /**
   * Whether the evidence row reached citation_verification_results. Callers
   * must not mark anything as verified when this is false: there would be a
   * verdict with no stored proof behind it.
   */
  evidence_persisted?: boolean;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom < 1e-9 ? 0 : dot / denom;
}

/** Split page text into overlapping 400-token chunks (~1600 chars) for embedding. */
function chunkText(text: string, chunkSize = 1600, overlap = 200): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    chunks.push(text.slice(start, start + chunkSize));
    start += chunkSize - overlap;
    if (chunks.length > 40) break; // Safety cap: max 40 chunks per page
  }
  return chunks.filter(c => c.trim().length > 50);
}

const VERIFIER_UA = 'AiVIS-CitationVerifier/1.0 (+https://aivis.biz)';
const MAX_VERIFIER_REDIRECTS = 5;

/**
 * Fetch a cited URL without letting it reach private or internal hosts.
 * Cited URLs come from model output and web results, so they are untrusted:
 * every hop (including each redirect target) is DNS-resolved and rejected if
 * it points at a private, loopback or link-local address (SSRF guard).
 */
export async function fetchPublicUrl(
  url: string,
  opts: { method: 'HEAD' | 'GET'; timeoutMs: number },
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_VERIFIER_REDIRECTS; hop++) {
    const safety = await normalizeAndResolvePublicHttpUrl(current);
    if (!safety.ok) throw new BlockedUrlError(safety.error);
    const res = (await httpFetch(current, {
      method: opts.method,
      redirect: 'manual',
      headers: { 'User-Agent': VERIFIER_UA },
      timeoutMs: opts.timeoutMs,
      attempts: 2,
    } as any)) as unknown as Response;
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects');
}

export class BlockedUrlError extends Error {}

export type ExistenceOutcome =
  /** 2xx/3xx: the source exists. */
  | 'exists'
  /** 404/410: the source is gone or never existed. */
  | 'not_found'
  /** Timeout, network error, 401/403/429/5xx: we could not observe it. Not evidence of absence. */
  | 'unreachable'
  /** Private/internal target refused by the SSRF guard. */
  | 'blocked';

export function classifyExistence(status: number): ExistenceOutcome {
  if (status >= 200 && status < 400) return 'exists';
  if (status === 404 || status === 410) return 'not_found';
  return 'unreachable';
}

/** Lightweight bare HTTP existence check (avoids full Playwright budget). */
async function httpExistenceCheck(url: string): Promise<{ ok: boolean; status: number; outcome: ExistenceOutcome }> {
  let lastStatus = 0;
  for (const [method, timeoutMs] of [['HEAD', 8_000], ['GET', 10_000]] as const) {
    try {
      const res = await fetchPublicUrl(url, { method, timeoutMs });
      lastStatus = res.status;
      const outcome = classifyExistence(res.status);
      // HEAD is often refused (405/403); retry those with GET.
      if (method === 'HEAD' && outcome !== 'exists') continue;
      return { ok: outcome === 'exists', status: res.status, outcome };
    } catch (err) {
      if (err instanceof BlockedUrlError) return { ok: false, status: 0, outcome: 'blocked' };
      // network error / timeout: try GET, then report unreachable
    }
  }
  return { ok: false, status: lastStatus, outcome: lastStatus ? classifyExistence(lastStatus) : 'unreachable' };
}

// ─── LLM-as-Judge prompts ────────────────────────────────────────────────────

const SUPPORT_JUDGE_SCHEMA = `{
  "support_level": "full|partial|none|contradicts",
  "explanation": "Brief reasoning (2-3 sentences max)",
  "key_evidence": "Direct quote or close paraphrase from the source that most directly supports your judgment",
  "confidence": 0.0
}`;

function buildSupportPrompt(claim: string, sourceExcerpt: string): string {
  return `You are a strict citation auditor for a trustworthiness verification system. Your only job is to determine whether the cited source content actually supports the claim.

CLAIM:
${claim}

CITED SOURCE CONTENT:
${sourceExcerpt.slice(0, 6000)}

TASK:
Determine whether the cited source SUPPORTS, PARTIALLY SUPPORTS, CONTRADICTS, or is UNRELATED to the claim.

Definitions:
- "full": The source explicitly and directly supports the claim. A reader of the source would naturally draw the same conclusion.
- "partial": The source loosely relates to the claim but doesn't directly support the specific assertion made.
- "none": The source is topically unrelated or simply doesn't address the claim at all.
- "contradicts": The source explicitly states something that contradicts or disproves the claim.

CRITICAL RULES:
1. Judge only what is ACTUALLY in the provided source content. Do not use outside knowledge.
2. If the source might support the claim on a different page or section not shown here, mark as "partial" not "full".
3. Be skeptical. "Full" support requires the source to EXPLICITLY contain the claim's assertion.
4. A source that is generally relevant to the topic does NOT constitute support for a specific claim.

Respond ONLY with valid JSON matching this exact schema — no markdown, no preamble:
${SUPPORT_JUDGE_SCHEMA}`;
}

function buildFaithfulnessPrompt(aiExcerpt: string, sourceContent: string): string {
  return `You are a faithfulness auditor. Your job is to determine whether an AI's statement accurately represents what its cited source actually says.

AI STATEMENT:
${aiExcerpt.slice(0, 800)}

ACTUAL SOURCE CONTENT:
${sourceContent.slice(0, 5000)}

TASK:
Score how faithfully the AI statement represents the source. Identify any distortions, omissions, or overstatements.

Common faithfulness failures:
- Overgeneralization: Source supports a narrow point; AI applies it broadly
- Misquotation: AI paraphrases incorrectly, changing meaning
- Missing context: AI omits key qualifications or conditions the source includes
- Citation drift: AI claims the source says X; source actually says Y (related but different)
- Hallucinated specificity: AI adds precise numbers/dates not in the source

Respond ONLY with valid JSON:
{
  "faithfulness_score": 0.0,
  "issues": ["list of specific distortions found; empty array if none"]
}

Where faithfulness_score is:
- 1.0 = AI accurately represents the source
- 0.7–0.9 = Minor omissions or slight overstatement
- 0.4–0.6 = Significant distortions or overgeneralizations
- 0.0–0.3 = Major misrepresentation or the source says something different`;
}

// ─── Problem type diagnosis ───────────────────────────────────────────────────

export function diagnoseProblemType(
  exists: boolean,
  supportLevel: SupportLevel | null,
  relevanceScore: number | null,
  faithfulnessScore: number | null,
): CitationProblemType {
  if (!exists) return 'hallucinated';
  if (supportLevel === 'contradicts') return 'misattributed';
  // out_of_context vs overgeneralized is decided by measured relevance. With no
  // real embedding (hash fallback or embedding failure) relevance is unknown,
  // so the split would be invented: report plain 'unsupported' instead.
  if (supportLevel === 'none' && relevanceScore === null) return 'unsupported';
  if (supportLevel === 'none' && relevanceScore !== null && relevanceScore < 0.3) return 'out_of_context';
  if (supportLevel === 'none' && relevanceScore !== null && relevanceScore >= 0.3) return 'overgeneralized';
  if (faithfulnessScore !== null && faithfulnessScore < 0.4) return 'drifted';
  return 'none';
}

function computeVerdict(
  exists: boolean,
  supportLevel: SupportLevel | null,
  faithfulnessScore: number | null,
  levelsRun: number[],
): CitationVerificationResult['overall_verdict'] {
  if (!exists) return 'unverified';
  if (supportLevel === 'contradicts') return 'contradicted';
  if (!levelsRun.includes(3)) {
    // Only existence + relevance run
    return exists ? 'partial' : 'unverified';
  }
  if (supportLevel === null) return 'unverified';
  if (supportLevel === 'full' && (faithfulnessScore === null || faithfulnessScore >= 0.7)) return 'verified';
  if (supportLevel === 'partial') return 'partial';
  if (supportLevel === 'none') return 'unverified';
  return 'unverified';
}

// ─── Storage ─────────────────────────────────────────────────────────────────

async function persistResult(result: CitationVerificationResult, input: CitationVerificationInput): Promise<void> {
  result.evidence_persisted = false;
  try {
    await getPool().query(
      `INSERT INTO citation_verification_results (
        id, claim, cited_url, ledger_id, audit_id, user_id, trace_id,
        exists_ok, http_status, page_content_length,
        relevance_score, relevance_method, best_matching_chunk,
        support_level, judge_explanation, key_evidence, support_confidence,
        faithfulness_score, faithfulness_issues,
        problem_type, overall_verdict,
        model_used, provider_used, levels_run, error, verified_at
       ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26
       )
       ON CONFLICT (id) DO NOTHING`,
      [
        result.verification_id,
        result.claim.slice(0, 2000),
        result.cited_url.slice(0, 2000),
        input.ledger_id ?? null,
        input.audit_id ?? null,
        input.user_id ?? null,
        input.trace_id ?? null,
        result.exists,
        result.http_status,
        result.page_content_length,
        result.relevance_score,
        result.relevance_method,
        result.best_matching_chunk?.slice(0, 500) ?? null,
        result.support_level,
        result.judge_explanation?.slice(0, 1000) ?? null,
        result.key_evidence?.slice(0, 1000) ?? null,
        result.support_confidence,
        result.faithfulness_score,
        result.faithfulness_issues ? JSON.stringify(result.faithfulness_issues) : null,
        result.problem_type,
        result.overall_verdict,
        result.model_used,
        result.provider_used,
        JSON.stringify(result.levels_run),
        result.error ?? null,
        result.verified_at,
      ],
    );
    result.evidence_persisted = true;
  } catch (err) {
    // The verdict is still returned, but flagged so callers do not stamp
    // anything verified without a stored evidence row.
    console.warn('[CitationVerifier] Failed to persist result:', (err as Error)?.message);
  }
}

// ─── Main export ─────────────────────────────────────────────────────────────

export async function verifyCitation(input: CitationVerificationInput): Promise<CitationVerificationResult> {
  const verificationId = randomUUID();
  const levelsToRun = input.levels ?? [1, 2, 3, 4];
  const levelsRun: number[] = [];

  const base: CitationVerificationResult = {
    verification_id: verificationId,
    claim: input.claim,
    cited_url: input.cited_url,
    exists: false,
    http_status: null,
    page_content_length: null,
    relevance_score: null,
    relevance_method: null,
    best_matching_chunk: null,
    support_level: null,
    judge_explanation: null,
    key_evidence: null,
    support_confidence: null,
    faithfulness_score: null,
    faithfulness_issues: null,
    problem_type: 'hallucinated',
    overall_verdict: 'unverified',
    model_used: null,
    provider_used: null,
    levels_run: [],
    verified_at: new Date().toISOString(),
  };

  // ── Level 1: Existence ───────────────────────────────────────────────────
  if (!levelsToRun.includes(1)) {
    base.exists = true; // Caller opted out; assume exists
  } else {
    levelsRun.push(1);
    const { ok, status, outcome } = await httpExistenceCheck(input.cited_url);
    base.exists = ok;
    base.http_status = status;

    if (!ok) {
      // Only a definitive 404/410 is evidence the cited source does not exist.
      // A timeout, bot block, rate limit or server error is "not checked".
      if (outcome === 'not_found') {
        base.problem_type = 'hallucinated';
        base.overall_verdict = 'unverified';
      } else {
        base.problem_type = 'unreachable';
        base.overall_verdict = 'error';
        base.error = outcome === 'blocked'
          ? 'Cited URL targets a private or internal host; not fetched'
          : `Cited URL could not be observed (HTTP ${status || 'no response'})`;
      }
      base.levels_run = levelsRun;
      await persistResult(base, input);
      return base;
    }
  }

  // ── Fetch page content (needed for levels 2, 3, 4) ──────────────────────
  let pageText = '';
  if (levelsToRun.some(l => l >= 2)) {
    try {
      const scraped = await scrapeWebsite(input.cited_url, { tier: 'observer' });
      pageText = (scraped?.data?.body ?? scraped?.data?.html ?? '').slice(0, 40_000);
      base.page_content_length = pageText.length;
    } catch (err) {
      console.warn('[CitationVerifier] Scrape failed, attempting bare HTTP fallback:', (err as Error)?.message);
      // Bare HTTP fallback — good enough for text-heavy pages
      try {
        const res = await fetchPublicUrl(input.cited_url, { method: 'GET', timeoutMs: 12_000 });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        // Strip tags for a rough text extraction
        pageText = html.replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s{2,}/g, ' ')
          .slice(0, 40_000);
        base.page_content_length = pageText.length;
      } catch {
        // The page answered the existence check but its content could not be
        // fetched: we cannot judge support. That is "not checked", not a
        // hallucination, so do not mark the source as non-existent.
        base.problem_type = 'unreachable';
        base.overall_verdict = 'error';
        base.error = 'Page exists (HTTP 2xx) but content could not be fetched for verification';
        base.levels_run = levelsRun;
        await persistResult(base, input);
        return base;
      }
    }

    if (pageText.trim().length < 100) {
      base.error = 'Page returned insufficient content for verification';
      base.levels_run = levelsRun;
      await persistResult(base, input);
      return base;
    }
  }

  // ── Level 2: Relevance (embedding cosine similarity) ────────────────────
  if (levelsToRun.includes(2)) {
    levelsRun.push(2);
    try {
      const [claimEmbed, ...chunkEmbeds] = await Promise.all([
        embedText(input.claim),
        ...chunkText(pageText).map(chunk => embedText(chunk)),
      ]);

      let bestScore = 0;
      let bestChunk = '';
      const chunks = chunkText(pageText);
      chunkEmbeds.forEach((chunkEmbed, i) => {
        const score = cosine(claimEmbed.embedding, chunkEmbed.embedding);
        if (score > bestScore) {
          bestScore = score;
          bestChunk = chunks[i] ?? '';
        }
      });

      base.relevance_score = Math.round(bestScore * 1000) / 1000;
      // Cosine is only meaningful when every vector is a real embedding from
      // the same model. A hash vector, or a claim and chunks embedded by
      // different models, gives a number that is not relevance.
      const realSameModel =
        claimEmbed.provider !== 'local-fallback' &&
        chunkEmbeds.every((c) => c.provider !== 'local-fallback' && c.model === claimEmbed.model);
      base.relevance_method = realSameModel ? 'embedding' : 'fallback_hash';
      base.best_matching_chunk = bestChunk.slice(0, 400);
    } catch (err) {
      console.warn('[CitationVerifier] Embedding failed:', (err as Error)?.message);
      base.relevance_score = null;
      base.relevance_method = null;
    }
  }

  // ── Level 3: Support (LLM-as-judge) ─────────────────────────────────────
  if (levelsToRun.includes(3)) {
    levelsRun.push(3);

    // Use the best matching chunk (most relevant section) + surrounding context for the judge
    const judgeContext = base.best_matching_chunk
      ? `${base.best_matching_chunk}\n\n[Additional context from same page]\n${pageText.slice(0, 3000)}`
      : pageText.slice(0, 6000);

    const supportPrompt = buildSupportPrompt(input.claim, judgeContext);

    for (const provider of PROVIDERS.slice(0, 3)) {
      try {
        const raw = await callAIProvider({
          provider: provider.provider,
          model: provider.model,
          prompt: supportPrompt,
          apiKey: process.env.OPENROUTER_API_KEY || '',
          opts: {
            temperature: 0.1,  // Near-deterministic for a judgment task
            max_tokens: 400,
          },
        });

        if (!raw) continue;

        let parsed: any;
        try {
          const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/\s*```$/i, '');
          parsed = JSON.parse(cleaned);
        } catch {
          // Try extracting JSON from within the response
          const jsonMatch = raw.match(/\{[\s\S]*\}/);
          if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
          else continue;
        }

        const supportLevel = ['full', 'partial', 'none', 'contradicts'].includes(parsed?.support_level)
          ? parsed.support_level as SupportLevel
          : null;

        if (!supportLevel) continue;

        base.support_level = supportLevel;
        base.judge_explanation = typeof parsed.explanation === 'string' ? parsed.explanation : null;
        base.key_evidence = typeof parsed.key_evidence === 'string' ? parsed.key_evidence : null;
        base.support_confidence = typeof parsed.confidence === 'number'
          ? Math.min(1, Math.max(0, parsed.confidence))
          : null;
        base.model_used = provider.model;
        base.provider_used = provider.provider;
        break;
      } catch (err) {
        console.warn(`[CitationVerifier] Support judge failed on ${provider.model}:`, (err as Error)?.message);
      }
    }

    if (!base.support_level) {
      base.error = (base.error ? base.error + '; ' : '') + 'LLM support judge failed (all providers exhausted)';
    }
  }

  // ── Level 4: Faithfulness (LLM-as-judge) ────────────────────────────────
  if (levelsToRun.includes(4) && input.ai_excerpt) {
    levelsRun.push(4);

    const faithfulnessPrompt = buildFaithfulnessPrompt(input.ai_excerpt, pageText.slice(0, 5000));

    for (const provider of PROVIDERS.slice(0, 3)) {
      try {
        const raw = await callAIProvider({
          provider: provider.provider,
          model: provider.model,
          prompt: faithfulnessPrompt,
          apiKey: process.env.OPENROUTER_API_KEY || '',
          opts: { temperature: 0.1, max_tokens: 300 },
        });

        if (!raw) continue;

        let parsed: any;
        try {
          const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/\s*```$/i, '');
          parsed = JSON.parse(cleaned);
        } catch {
          const jsonMatch = raw.match(/\{[\s\S]*\}/);
          if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
          else continue;
        }

        if (typeof parsed?.faithfulness_score === 'number') {
          base.faithfulness_score = Math.min(1, Math.max(0, parsed.faithfulness_score));
          base.faithfulness_issues = Array.isArray(parsed.issues)
            ? parsed.issues.filter((i: unknown) => typeof i === 'string').slice(0, 10)
            : [];
          if (!base.model_used) {
            base.model_used = provider.model;
            base.provider_used = provider.provider;
          }
          break;
        }
      } catch (err) {
        console.warn(`[CitationVerifier] Faithfulness judge failed on ${provider.model}:`, (err as Error)?.message);
      }
    }
  }

  // ── Final diagnosis ──────────────────────────────────────────────────────
  base.problem_type = diagnoseProblemType(
    base.exists,
    base.support_level,
    // Hash-fallback similarity is not semantic relevance; never diagnose from it.
    base.relevance_method === 'embedding' ? base.relevance_score : null,
    base.faithfulness_score,
  );
  base.overall_verdict = computeVerdict(
    base.exists,
    base.support_level,
    base.faithfulness_score,
    levelsRun,
  );
  base.levels_run = levelsRun;

  await persistResult(base, input);
  return base;
}

// ─── Batch verifier ──────────────────────────────────────────────────────────

export interface BatchVerificationSummary {
  total: number;
  verified: number;
  partial: number;
  unverified: number;
  contradicted: number;
  error: number;
  verified_pct: number;
  problem_breakdown: Partial<Record<CitationProblemType, number>>;
  results: CitationVerificationResult[];
}

/**
 * Verify multiple citations concurrently (capped at 3 parallel to respect provider limits).
 * Used by the post-citation-test verification pass.
 */
export async function verifyCitationBatch(
  inputs: CitationVerificationInput[],
  concurrency = 3,
): Promise<BatchVerificationSummary> {
  const results: CitationVerificationResult[] = [];

  // Process in batches of `concurrency`
  for (let i = 0; i < inputs.length; i += concurrency) {
    const batch = inputs.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(inp => verifyCitation(inp)));
    results.push(...batchResults);
  }

  const summary: BatchVerificationSummary = {
    total: results.length,
    verified: 0,
    partial: 0,
    unverified: 0,
    contradicted: 0,
    error: 0,
    verified_pct: 0,
    problem_breakdown: {},
    results,
  };

  for (const r of results) {
    if (r.error) {
      summary.error++;
    } else {
      summary[r.overall_verdict] = (summary[r.overall_verdict] as number) + 1;
    }
    summary.problem_breakdown[r.problem_type] = (summary.problem_breakdown[r.problem_type] ?? 0) + 1;
  }

  summary.verified_pct = summary.total > 0
    ? Math.round((summary.verified / summary.total) * 100)
    : 0;

  return summary;
}
