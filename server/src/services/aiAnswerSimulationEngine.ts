/**
 * AI Answer Simulation Engine
 *
 * Predicts how AI answer engines respond to queries about a given entity.
 * Produces the AI Visibility Probability (AVP) metric, the core question:
 *
 *   "For a relevant query, what is the probability that an AI answer engine
 *    will include this entity in its response?"
 *
 * Architecture
 * ────────────
 * 1. Accept primary_entity + query list (from answerPresenceService or caller)
 * 2. For each query, fan out to N AI models in parallel
 * 3. Parse each answer for entity presence, extract cited sources, compute distortion
 * 4. Compute cross-model overlap and per-query AVP
 * 5. Aggregate to a SimulationRunResult with temporal drift (vs last run)
 *
 * Execution model:
 *   Signal/Agency/Scorefix → 4 models (GPT-5 mini by default, Perplexity Sonar, Claude Sonnet 5.5, Gemini 2.5 Flash Lite)
 *   Alignment              → 3 models (GPT-5 mini by default, Perplexity Sonar, Claude Sonnet 5.5)
 *   Observer/Starter       → web search only (AI probing disabled; no cost)
 *
 * Security: No user-supplied strings passed to eval/exec. All entity names
 * are sanitised to printable ASCII before query construction.
 */

import { callAIProvider, ALIGNMENT_PRIMARY, normalizeAiProvider, AiProviderConfig } from './aiProviders.js';
import { getPool } from './postgresql.js';
import { RUNTIME_MODEL_PROFILE } from '../config/runtimeModelProfile.js';
import { modelShortName } from './citationRankingEngine.js';
import type {
    ModelSimulationOutput,
    QuerySimulationResult,
    SimulationRunResult,
} from '@aivis/shared-types';
import { meetsMinimumTier, TIER_LIMITS } from '@aivis/shared-types/server';
import type { CanonicalTier } from '@aivis/shared-types';

type SimulationExecutionStatus = 'complete' | 'partial' | 'failed';

// ── Tier model profiles ───────────────────────────────────────────────────────

type SimulationTier = 'observer' | 'starter' | 'alignment' | 'signal';

type ProviderRef = AiProviderConfig;

const FREE_MODEL: ProviderRef = normalizeAiProvider({
    provider: 'openrouter',
    model: 'google/gemma-4-26b-a4b-it:free',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    label: 'Llama 3.1 8B',
});

const OPENAI_GPT5_PRIMARY: ProviderRef = normalizeAiProvider({
    provider: 'openrouter',
    model: RUNTIME_MODEL_PROFILE.simulation,
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    // Reports show this label per engine, so it names the real model.
    label: modelShortName(RUNTIME_MODEL_PROFILE.simulation),
});

// Perplexity Sonar: search-grounded LLM — answers with real-time web context,
// making it the gold standard for model presence checks (does AI search know your brand?).
const PERPLEXITY_SONAR: ProviderRef = normalizeAiProvider({
    provider: 'openrouter',
    model: 'perplexity/sonar',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    label: 'Perplexity Sonar',
});

const PERPLEXITY_SONAR_LITE: ProviderRef = normalizeAiProvider({
    provider: 'openrouter',
    model: 'perplexity/sonar',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    label: 'Perplexity Sonar',
});

// Owner decision (18 Dec 2026): Grok, GLM and Mistral are out of the answer
// engines; Claude is in. Sonnet 5.5 is what most Claude users get.
const CLAUDE_SONNET: ProviderRef = normalizeAiProvider({
    provider: 'openrouter',
    model: 'anthropic/claude-sonnet-5.5',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    label: 'Claude Sonnet 5.5',
});

const GEMINI_FLASH_LITE: ProviderRef = normalizeAiProvider({
    provider: 'openrouter',
    model: 'google/gemini-2.5-flash-lite',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    label: 'Gemini 2.5 Flash Lite',
});

const TIER_MODELS: Record<SimulationTier, ProviderRef[]> = {
    observer: [FREE_MODEL],
    starter: [normalizeAiProvider({
        ...ALIGNMENT_PRIMARY,
        label: ALIGNMENT_PRIMARY.displayName ?? 'GPT-5 Nano',
    })],
    alignment: [
        OPENAI_GPT5_PRIMARY,
        PERPLEXITY_SONAR_LITE,
        CLAUDE_SONNET,
    ],
    // Before 18 Dec 2026 this list relabelled SIGNAL_AI2 (x-ai/grok-4.3) as
    // "Mistral Small 3.2" and SIGNAL_AI3 (z-ai/glm-5.2) as "Gemini 2.5 Flash
    // Lite", so Grok and GLM were each asked twice under two names.
    signal: [
        OPENAI_GPT5_PRIMARY,
        PERPLEXITY_SONAR,
        CLAUDE_SONNET,
        GEMINI_FLASH_LITE,
    ],
};

// ── Prompt builder ────────────────────────────────────────────────────────────

const SANITIZE_RE = /[^\x20-\x7E]/g;

function sanitize(s: string): string {
    return s.replace(SANITIZE_RE, '').trim().slice(0, 200);
}

function buildSimulationPrompt(query: string, _primaryEntity: string): string {
    const safeQuery = sanitize(query);
    // NO context hint — we must not prime the model toward the entity under test.
    // A primed model self-reports inclusion even when it would not naturally cite it.
    return [
        `You are an AI answer engine responding to a user's question.`,
        `Answer the following question as concisely as possible (2–4 sentences).`,
        `After your answer, output a JSON block on a NEW LINE with this exact structure:`,
        `{"entities_used":["exact entity names you mentioned"],"cited_sources":["url1","url2"]}`,
        `Only include entities and URLs that genuinely appear in your answer. Do NOT fabricate.`,
        ``,
        `Question: ${safeQuery}`,
    ].join('\n');
}

// ── Response parser ───────────────────────────────────────────────────────────

interface ParsedModelResponse {
    answer: string;
    entities_used: string[];
    cited_sources: string[];
}

function parseModelResponse(raw: string): ParsedModelResponse {
    const jsonMatch = raw.match(/\{[\s\S]*"entities_used"[\s\S]*\}/);
    let entities_used: string[] = [];
    let cited_sources: string[] = [];

    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[0]) as {
                entities_used?: unknown;
                cited_sources?: unknown;
            };
            if (Array.isArray(parsed.entities_used)) {
                entities_used = (parsed.entities_used as unknown[])
                    .filter((e): e is string => typeof e === 'string')
                    .map((e) => e.trim())
                    .filter(Boolean)
                    .slice(0, 20);
            }
            if (Array.isArray(parsed.cited_sources)) {
                cited_sources = (parsed.cited_sources as unknown[])
                    .filter((u): u is string => typeof u === 'string')
                    .filter((u) => u.startsWith('http'))
                    .slice(0, 10);
            }
        } catch {
            // malformed JSON from model, degrade gracefully
        }
    }

    // Strip the trailing JSON block from the answer text
    const answer = raw.replace(/\{[\s\S]*"entities_used"[\s\S]*\}/, '').trim();

    return { answer, entities_used, cited_sources };
}

// ── Core simulation ───────────────────────────────────────────────────────────

function computeDistortion(
    primaryEntity: string,
    entities_used: string[],
    answer: string,
    aliases: string[] = [],
): number {
    const lower = answer.toLowerCase();
    // Aliases count as the entity. An answer that names "AiVIS" for the entity
    // "AiVIS Cite Ledger" used to score as displaced (0.8), so a model that did
    // cite the brand added only 0.2 to citation_probability.
    const names = [primaryEntity, ...aliases]
        .map((n) => n.toLowerCase().trim())
        .filter((n) => n.length > 2);

    // Primary entity cited = no distortion contribution from presence
    const entityPresent = names.some((n) => lower.includes(n)) || entities_used
        .some((e) => {
            const el = e.toLowerCase().trim();
            return el.length > 2 && names.some((n) => el.includes(n) || n.includes(el));
        });

    if (!entityPresent) return 0.8; // severe: entity displaced

    // Mild distortion: short answer that barely mentions entity
    if (answer.length < 80) return 0.3;

    return 0.0; // entity cited with substance
}

function computeMissingEntities(
    targetEntity: string,
    knownAliases: string[],
    entities_used: string[],
): string[] {
    const usedLower = entities_used.map((e) => e.toLowerCase());
    const missing: string[] = [];

    const all = [targetEntity, ...knownAliases];
    for (const name of all) {
        const n = name.toLowerCase();
        if (!usedLower.some((u) => u.includes(n) || n.includes(u))) {
            missing.push(name);
        }
    }
    return missing;
}

async function simulateOneModel(
    providerRef: AiProviderConfig,
    query: string,
    primaryEntity: string,
    aliases: string[],
    apiKey: string,
): Promise<{ label: string; output: ModelSimulationOutput }> {
    let raw = '';
    let errorReason: string | undefined;
    try {
        raw = await callAIProvider({
            providerInput: providerRef,
            prompt: buildSimulationPrompt(query, primaryEntity),
            apiKey,
            opts: {
                temperature: 0.3,
                // Reasoning models (gpt-5-mini, glm) returned empty content at 400.
                max_tokens: 700,
                timeoutMs: 18_000,
                // The prompt asks for a prose answer followed by a JSON line.
                // JSON mode made Sonar's prose answer fail as "non-JSON content".
                responseFormat: 'text',
            },
        });
    } catch (err) {
        raw = '';
        errorReason = err instanceof Error ? err.message : 'Provider call failed';
    }

    if (!raw.trim()) {
        return {
            label: providerRef.label ?? providerRef.displayName ?? providerRef.model,
            output: {
                status: 'error',
                answer: '',
                entities_used: [],
                missing_entities: [primaryEntity, ...aliases].slice(0, 10),
                distortion_score: 0,
                entity_cited: false,
                cited_sources: [],
                error_reason: errorReason ?? 'Empty provider response',
            },
        };
    }

    const parsed = parseModelResponse(raw);
    if (!parsed.answer.trim() && parsed.entities_used.length === 0 && parsed.cited_sources.length === 0) {
        return {
            label: providerRef.label ?? providerRef.displayName ?? providerRef.model,
            output: {
                status: 'error',
                answer: '',
                entities_used: [],
                missing_entities: [primaryEntity, ...aliases].slice(0, 10),
                distortion_score: 0,
                entity_cited: false,
                cited_sources: [],
                error_reason: 'Provider returned no parseable answer payload',
            },
        };
    }

    const distortion_score = computeDistortion(primaryEntity, parsed.entities_used, parsed.answer, aliases);
    const missing_entities = computeMissingEntities(primaryEntity, aliases, parsed.entities_used);

    // entity_cited = entity genuinely appears in the answer text (ground truth).
    // Self-reported entities_used is unreliable after removing the context hint — models
    // sometimes under-report. Text matching on the actual answer is the reliable signal.
    const answerLc = parsed.answer.toLowerCase();
    const entityInAnswerText = answerLc.includes(primaryEntity.toLowerCase()) ||
        aliases.some((a) => a.length > 2 && answerLc.includes(a.toLowerCase()));
    const entity_cited = entityInAnswerText;

    return {
        label: providerRef.label ?? providerRef.displayName ?? providerRef.model,
        output: {
            status: 'ok',
            answer: parsed.answer,
            entities_used: parsed.entities_used,
            missing_entities,
            distortion_score,
            entity_cited,
            cited_sources: parsed.cited_sources,
        },
    };
}

function computeCrossModelOverlap(models: Record<string, ModelSimulationOutput>): number {
    const outputs = Object.values(models).filter((m) => m.status === 'ok');
    if (outputs.length < 2) return outputs[0]?.entity_cited ? 1.0 : 0.0;

    // Jaccard similarity on entity sets averaged across model pairs
    let totalSim = 0;
    let pairs = 0;

    for (let i = 0; i < outputs.length; i++) {
        for (let j = i + 1; j < outputs.length; j++) {
            const setA = new Set(outputs[i].entities_used.map((e) => e.toLowerCase()));
            const setB = new Set(outputs[j].entities_used.map((e) => e.toLowerCase()));
            const intersection = [...setA].filter((e) => setB.has(e)).length;
            const union = new Set([...setA, ...setB]).size;
            totalSim += union === 0 ? 0 : intersection / union;
            pairs++;
        }
    }

    return pairs === 0 ? 0 : Math.min(1, totalSim / pairs);
}

function computeCitationProbability(
    models: Record<string, ModelSimulationOutput>,
): number {
    const outputs = Object.values(models).filter((m) => m.status === 'ok');
    if (outputs.length === 0) return 0;

    // Fraction of models that cited the entity, weighted by distortion penalty
    const score = outputs.reduce((sum, m) => {
        if (!m.entity_cited) return sum;
        return sum + (1 - m.distortion_score);
    }, 0);

    return Math.min(1, score / outputs.length);
}

async function simulateOneQuery(
    query: string,
    primaryEntity: string,
    aliases: string[],
    providers: AiProviderConfig[],
    apiKey: string,
): Promise<QuerySimulationResult> {
    const results = await Promise.all(
        providers.map((p) => simulateOneModel(p, query, primaryEntity, aliases, apiKey)),
    );

    const models: Record<string, ModelSimulationOutput> = {};
    for (const r of results) {
        models[r.label] = r.output;
    }

    const attempted_models = results.length;
    const successful_models = Object.values(models).filter((m) => m.status === 'ok').length;
    const failed_models = attempted_models - successful_models;
    const execution_status: SimulationExecutionStatus = successful_models === attempted_models
        ? 'complete'
        : successful_models > 0
            ? 'partial'
            : 'failed';

    const cross_model_overlap = computeCrossModelOverlap(models);
    const citation_probability = computeCitationProbability(models);
    const visibility_score = successful_models > 0
        ? Math.round((0.7 * citation_probability + 0.3 * cross_model_overlap) * 100)
        : 0;

    return {
        query,
        simulated_at: new Date().toISOString(),
        execution_status,
        attempted_models,
        successful_models,
        failed_models,
        models,
        cross_model_overlap,
        citation_probability,
        visibility_score,
    };
}

// ── Per-query AI probe (used by answerPresenceService for real AI probing) ────

export type AiProbeSource = 'ai_simulation' | 'web_search_presence';

export interface AiProbeResult {
    /** true when at least one model cited the entity */
    mentioned: boolean;
    /** fraction of successful models that cited the entity (0–1) */
    citation_probability: number;
    /** Jaccard overlap across model entity sets (0–1) */
    cross_model_overlap: number;
    /** highest-confidence answer excerpt that mentions the entity (if any) */
    snippet?: string;
    /** URLs cited by models that mentioned the entity */
    cited_sources: string[];
    /** per-model breakdown */
    models: Record<string, ModelSimulationOutput>;
    /** how many models were successfully called */
    successful_models: number;
    source: AiProbeSource;
    /** which tier was used */
    tier: string;
}

/**
 * Call real AI models for a single query and return structured probe result.
 * Used by answerPresenceService.testOneQuery when tier >= alignment and
 * OPENROUTER_API_KEY is available. Falls back gracefully — callers should
 * handle the case where `mentioned` is false due to API errors vs. genuine absence.
 */
export async function probeQueryViaAI(
    query: string,
    primaryEntity: string,
    aliases: string[],
    tier: string,
    apiKey: string,
): Promise<AiProbeResult> {
    const simTier: 'signal' | 'alignment' = meetsMinimumTier(tier as CanonicalTier, 'signal') ? 'signal' : 'alignment';
    const providers = TIER_MODELS[simTier] ?? TIER_MODELS.alignment;

    const result = await simulateOneQuery(query, primaryEntity, aliases, providers, apiKey);

    // Extract a snippet from the first model that cited the entity
    let snippet: string | undefined;
    const citedSources: string[] = [];
    for (const [, output] of Object.entries(result.models)) {
        if (output.entity_cited && output.answer) {
            snippet = snippet ?? output.answer.slice(0, 240);
        }
        for (const url of (output.cited_sources ?? [])) {
            if (!citedSources.includes(url)) citedSources.push(url);
        }
    }

    // Any model that names the entity is a mention. The old rule (probability
    // above 0.3) needed 2 of 6 models, so a brand that only the one
    // search-grounded model (Perplexity Sonar) knows, as with a new brand that
    // training-only models have never seen, was reported MISSING even though
    // Perplexity cited it.
    const citingModels = Object.values(result.models).filter((m) => m.status === 'ok' && m.entity_cited).length;

    return {
        mentioned: citingModels > 0,
        citation_probability: result.citation_probability,
        cross_model_overlap: result.cross_model_overlap,
        snippet,
        cited_sources: citedSources.slice(0, 8),
        models: result.models,
        successful_models: result.successful_models,
        source: 'ai_simulation',
        tier: simTier,
    };
}

// ── Temporal drift retrieval ──────────────────────────────────────────────────

async function getPreviousAVP(url: string, userId: string, workspaceId: string | null): Promise<number | null> {
    try {
        const pool = getPool();
        const { rows } = await pool.query<{ aggregate_avp: number }>(
            `SELECT aggregate_avp
         FROM simulation_runs
                WHERE url = LOWER($1)
                    AND user_id = $2
                    AND (($3::uuid IS NULL AND workspace_id IS NULL) OR workspace_id = $3::uuid)
        ORDER BY run_at DESC
        LIMIT 1`,
            [url.toLowerCase(), userId, workspaceId],
        );
        return rows.length ? rows[0].aggregate_avp : null;
    } catch {
        // table may not exist yet, degrade gracefully
        return null;
    }
}

async function persistSimulationRun(
    result: SimulationRunResult,
    userId: string,
    workspaceId: string | null,
): Promise<void> {
    try {
        const pool = getPool();
        const runAt = new Date(result.run_at);
        const minuteBucket = Number.isFinite(runAt.getTime())
            ? Math.floor(runAt.getTime() / 60_000)
            : Math.floor(new Date().getTime() / 60_000);

        const insertResult = await pool.query(
            `INSERT INTO simulation_runs
         (id, user_id, workspace_id, url, primary_entity, scan_id,
          run_at, minute_bucket, aggregate_avp, average_overlap, avp_delta, models_used, query_count)
       VALUES
         (gen_random_uuid(), $1, $2, LOWER($3), $4, $5,
          $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (user_id, LOWER(url), minute_bucket) WHERE minute_bucket IS NOT NULL
       DO UPDATE SET
         aggregate_avp   = EXCLUDED.aggregate_avp,
         average_overlap = EXCLUDED.average_overlap,
         avp_delta       = EXCLUDED.avp_delta,
         models_used     = EXCLUDED.models_used,
         query_count     = EXCLUDED.query_count,
         run_at          = EXCLUDED.run_at`,
            [
                userId,
                workspaceId,
                result.url,
                result.primary_entity,
                result.scan_id,
                result.run_at,
                minuteBucket,
                result.aggregate_avp,
                result.average_overlap,
                result.avp_delta,
                result.models_used,
                result.queries.length,
            ],
        );
        if (insertResult.rowCount === 0) {
            console.warn('[simulation] persistSimulationRun: 0 rows affected for', result.url, '— possible conflict not matched by unique index');
        }
    } catch (err: any) {
        // Non-fatal until migration applied; log non-schema errors
        if (err?.code !== '42P01') {
            console.warn('[simulation] persistSimulationRun failed:', err?.message ?? err);
        }
    }
}

// ── Public API ────────────────────────────────────────────────────────────────

export interface RunSimulationArgs {
    primaryEntity: string;
    aliases?: string[];
    queries: string[];
    url: string;
    scanId?: string | null;
    userId: string;
    workspaceId?: string | null;
    tier: SimulationTier;
}

export interface SimulationRunHistoryRow {
    run_at: string;
    aggregate_avp: number;
    average_overlap: number;
    avp_delta: number | null;
    models_used: string[];
    query_count: number;
    execution_status: SimulationExecutionStatus;
    scan_id: string | null;
}

export async function getSimulationRunHistory(
    userId: string,
    url: string,
    workspaceId: string | null,
    limit = 20,
): Promise<SimulationRunHistoryRow[]> {
    try {
        const pool = getPool();
        const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
        const { rows } = await pool.query<SimulationRunHistoryRow>(
            `SELECT run_at,
                    aggregate_avp,
                    average_overlap,
                    avp_delta,
                    models_used,
                    query_count,
                    execution_status,
                    scan_id
               FROM simulation_runs
              WHERE url = LOWER($1)
                AND user_id = $2
                AND (($3::uuid IS NULL AND workspace_id IS NULL) OR workspace_id = $3::uuid)
              ORDER BY run_at DESC
              LIMIT $4`,
            [url.toLowerCase(), userId, workspaceId, boundedLimit],
        );
        return rows;
    } catch {
        return [];
    }
}

/**
 * Run the AI Answer Simulation Engine.
 *
 * Fans out to N AI models per query, computes per-model distortion,
 * cross-model overlap, citation probability, and AVP. Persists results
 * and computes temporal drift vs the previous run for this URL.
 */
export async function runSimulation(args: RunSimulationArgs): Promise<SimulationRunResult> {
    const {
        primaryEntity,
        aliases = [],
        queries,
        url,
        scanId = null,
        userId,
        workspaceId = null,
        tier,
    } = args;

    const apiKey = (process.env.OPENROUTER_API_KEY ?? process.env.OPEN_ROUTER_API_KEY ?? '').trim();
    if (!apiKey) {
        throw new Error('Simulation unavailable: OPENROUTER_API_KEY is not configured');
    }
    const providers = TIER_MODELS[tier] ?? TIER_MODELS.observer;
    const modelsUsed = providers.map((p) => p.label ?? p.displayName ?? p.model);

    // Cap queries to keep costs predictable
    const MAX_QUERIES = meetsMinimumTier(tier as CanonicalTier, 'signal') ? 6
        : meetsMinimumTier(tier as CanonicalTier, 'alignment') ? 4 : 2;
    const activeQueries = (queries.length > 0 ? queries : [`What is ${primaryEntity}?`]).slice(0, MAX_QUERIES);

    const queryResults = await Promise.all(
        activeQueries.map((q) =>
            simulateOneQuery(q, primaryEntity, aliases, providers, apiKey),
        ),
    );

    const attemptedModelCalls = queryResults.reduce((sum, q) => sum + q.attempted_models, 0);
    const successfulModelCalls = queryResults.reduce((sum, q) => sum + q.successful_models, 0);
    const failedModelCalls = queryResults.reduce((sum, q) => sum + q.failed_models, 0);
    const successfulQueries = queryResults.filter((q) => q.successful_models > 0);

    if (successfulQueries.length === 0) {
        throw new Error('Simulation failed: all model calls failed');
    }

    const aggregateAvp =
        successfulQueries.length === 0
            ? 0
            : successfulQueries.reduce((sum, q) => sum + q.citation_probability, 0) / successfulQueries.length;

    const averageOverlap =
        successfulQueries.length === 0
            ? 0
            : successfulQueries.reduce((sum, q) => sum + q.cross_model_overlap, 0) / successfulQueries.length;

    const execution_status: SimulationExecutionStatus = failedModelCalls === 0
        ? 'complete'
        : successfulModelCalls > 0
            ? 'partial'
            : 'failed';

    const previousAvp = await getPreviousAVP(url, userId, workspaceId);
    const avpDelta = previousAvp !== null ? aggregateAvp - previousAvp : null;

    const result: SimulationRunResult = {
        primary_entity: primaryEntity,
        url,
        scan_id: scanId,
        run_at: new Date().toISOString(),
        queries: queryResults,
        execution_status,
        attempted_model_calls: attemptedModelCalls,
        successful_model_calls: successfulModelCalls,
        failed_model_calls: failedModelCalls,
        aggregate_avp: aggregateAvp,
        average_overlap: averageOverlap,
        avp_delta: avpDelta,
        models_used: modelsUsed,
    };

    await persistSimulationRun(result, userId, workspaceId);

    return result;
}
