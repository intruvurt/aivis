/**
 * Dataset Pipeline Service, Audit-Verified High-Integrity Data
 *
 * Four-stage pipeline:
 *   1. Ingestion , extract from primary sources via scraper
 *   2. Annotation, ML label application (Contextual Integrity)
 *   3. Synthesis , generate edge-case synthetic entries
 *   4. Audit     , attach verification hash + JSON-LD provenance
 */

import crypto from 'node:crypto';
import { pool } from './postgresql.js';
import { callAIProvider } from './aiProviders.js';
import { extractJsonArray, extractJsonValue } from '../lib/jsonUtils.js';
import { PROVIDERS, FREE_PROVIDERS } from './aiProviders.js';
import type {
    DatasetVertical,
    DatasetEntryStage,
    DatasetEntryOrigin,
    DatasetEntry,
    DatasetVerticalSummary,
    DatasetAuditProof,
    DatasetVisibility,
    DatasetCitation,
    DatasetVisibilityHeatEvent,
    VisibilitySimulationResult,
} from '@aivis/shared-types';
import { DATASET_VERTICALS } from '@aivis/shared-types/server';

/* ── Helpers ──────────────────────────────────────────────── */

/**
 * JSON with object keys sorted at every depth, so the same content and labels
 * always hash the same. The old version passed a key whitelist as the
 * JSON.stringify replacer, which also applied inside `labels` and dropped
 * every label key, so the hash covered the content only.
 */
function canonicalJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    if (value && typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        return `{${Object.keys(obj).sort()
            .filter((k) => obj[k] !== undefined)
            .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
            .join(',')}}`;
    }
    return JSON.stringify(value ?? null);
}

export function computeAuditHash(content: string, labels: Record<string, unknown>): string {
    const payload = canonicalJson({ content, labels });
    return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Try the paid audit chain in order (then the free models) until one answers.
 * Returns null when every model fails, so callers can report the failure
 * instead of storing empty or invented output.
 */
async function callDatasetModel(
    prompt: string,
    opts: { max_tokens: number; timeoutMs: number; responseFormat: 'json_object' | 'text' },
    accept: (raw: string) => boolean,
): Promise<string | null> {
    const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
    if (!apiKey) return null;
    const chain = [...PROVIDERS.slice(0, 3), ...FREE_PROVIDERS.slice(0, 1)];
    for (const p of chain) {
        try {
            const raw = await callAIProvider({
                provider: p.provider,
                model: p.model,
                prompt,
                apiKey,
                opts: { ...opts, retryOnTimeout: false },
            });
            if (raw && accept(raw)) return raw;
        } catch (err) {
            console.warn(`[DatasetPipeline] ${p.model} failed:`, (err as Error).message);
        }
    }
    return null;
}

export class DatasetModelUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DatasetModelUnavailableError';
    }
}

export class DatasetInputError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DatasetInputError';
    }
}

function normalizeText(input: unknown): string {
    return String(input || '').trim().replace(/\s+/g, ' ').slice(0, 5000);
}

function buildProvenanceJsonLd(
    entry: { id: string; source_url: string; title: string; vertical: DatasetVertical; origin?: string },
    auditHash: string,
): Record<string, unknown> {
    const verticalMeta = DATASET_VERTICALS[entry.vertical];
    return {
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        name: entry.title || `${verticalMeta.name} entry`,
        // The "audit" step hashes content + labels; it does not check facts.
        description: `${entry.origin === 'synthetic' ? 'Synthetic (AI-generated)' : 'Source'} ${verticalMeta.name} dataset entry, sealed with a SHA-256 content hash`,
        identifier: entry.id,
        url: entry.source_url || undefined,
        distribution: {
            '@type': 'DataDownload',
            contentUrl: `urn:aivis:dataset:${entry.id}`,
            encodingFormat: 'application/json',
        },
        additionalProperty: [
            { '@type': 'PropertyValue', name: 'auditHash', value: auditHash },
            { '@type': 'PropertyValue', name: 'hashAlgorithm', value: 'sha256' },
            { '@type': 'PropertyValue', name: 'vertical', value: entry.vertical },
            { '@type': 'PropertyValue', name: 'origin', value: entry.origin || 'real' },
            { '@type': 'PropertyValue', name: 'schemaType', value: verticalMeta.schemaType },
        ],
        dateCreated: new Date().toISOString(),
    };
}

import parseJSON from '../ingestion/parsers/jsonParser.js';

function safeParseJson(raw: string): Record<string, unknown> | null {
    try {
        const parsed = parseJSON(raw, { maxSize: 256 * 1024, maxDepth: 1000 });
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
        return null;
    } catch {
        return null;
    }
}

/* ── Visibility helpers ───────────────────────────────────── */


type AnswerCompressionSnapshot = {
    semantic_fidelity: number;
    claim_survival_rate: number;
    entity_preservation_rate: number;
    specificity_survival_rate: number;
    citation_inclusion_lag: number;
    extraction_yield_score: number;
};

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

function computeAnswerCompressionSnapshot(args: {
    visibilityScore: number;
    citationProbability: number;
    driftIndex: number;
    semanticDriftIndex: number;
    adwinMean: number;
}): AnswerCompressionSnapshot {
    const visibility = clamp01(args.visibilityScore / 100);
    const citationProb = clamp01(args.citationProbability / 100);
    const driftPenalty = clamp01(args.driftIndex);
    const semanticDriftPenalty = clamp01(args.semanticDriftIndex);
    const adwinPenalty = clamp01(args.adwinMean);

    const semantic_fidelity = clamp01(visibility * (1 - semanticDriftPenalty * 0.6));
    const claim_survival_rate = clamp01(visibility * (1 - driftPenalty * 0.5));
    const entity_preservation_rate = clamp01((visibility * 0.6) + (citationProb * 0.4));
    const specificity_survival_rate = clamp01((visibility * 0.5) + ((1 - adwinPenalty) * 0.5));
    const citation_inclusion_lag = clamp01((1 - citationProb) * semantic_fidelity);

    const extraction_yield_score = clamp01(
        semantic_fidelity * 0.30
        + claim_survival_rate * 0.25
        + entity_preservation_rate * 0.20
        + specificity_survival_rate * 0.15
        + (1 - citation_inclusion_lag) * 0.10,
    );

    return {
        semantic_fidelity: Number(semantic_fidelity.toFixed(4)),
        claim_survival_rate: Number(claim_survival_rate.toFixed(4)),
        entity_preservation_rate: Number(entity_preservation_rate.toFixed(4)),
        specificity_survival_rate: Number(specificity_survival_rate.toFixed(4)),
        citation_inclusion_lag: Number(citation_inclusion_lag.toFixed(4)),
        extraction_yield_score: Number((extraction_yield_score * 100).toFixed(2)),
    };
}

function computeCitationHash(entryId: string, url: string, query: string): string {
    return crypto
        .createHash('sha256')
        .update(`${entryId}|${url}|${query}`, 'utf8')
        .digest('hex');
}

function deriveVisibilityStatus(score: number, driftIndex: number): 'alive' | 'dead' | 'drifting' {
    if (score < 10) return 'dead';
    if (driftIndex > 0.4) return 'drifting';
    return 'alive';
}

export async function recordVisibilityObservation(
    entryId: string,
    userId: string,
    opts: {
        visibilityScore: number;
        driftIndex: number;
        adwinWindowSize?: number;
        adwinMean?: number;
        lastAdwinDriftAt?: string;
        driftType?: 'none' | 'abrupt' | 'gradual';
        semanticDriftIndex?: number;
        bragConfidence: number;
        querySource: string;
        url: string;
        modelId?: string;
        supervisorRunId?: string;
    },
): Promise<DatasetVisibility> {
    const ownership = await pool.query(
        `SELECT id
         FROM dataset_entries
         WHERE id = $1 AND user_id = $2
         LIMIT 1`,
        [entryId, userId],
    );
    if (!ownership.rows[0]) {
        throw new Error('dataset entry ownership mismatch');
    }

    const { rows } = await pool.query(
        `INSERT INTO dataset_visibility
           (dataset_entry_id, user_id, visibility_score, drift_index, brag_confidence,
                query_source, url, exposure_count, model_id, supervisor_run_id, last_seen,
                adwin_window_size, adwin_mean, last_adwin_drift_at, drift_type, semantic_drift_index)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, NOW(), $10, $11, $12, $13, $14)
         ON CONFLICT DO NOTHING
         RETURNING *`,
        [
            entryId,
            userId,
            opts.visibilityScore,
            opts.driftIndex,
            opts.bragConfidence,
            opts.querySource,
            opts.url,
            opts.modelId || null,
            opts.supervisorRunId || null,
            opts.adwinWindowSize ?? null,
            opts.adwinMean ?? null,
            opts.lastAdwinDriftAt ?? null,
            opts.driftType ?? null,
            opts.semanticDriftIndex ?? null,
        ],
    );
    if (!rows[0]) {
        // Already exists, increment exposure_count and update scores
        const updated = await pool.query(
            `UPDATE dataset_visibility
             SET exposure_count = exposure_count + 1,
                 visibility_score = $3,
                 drift_index = $4,
                 brag_confidence = $5,
                 adwin_window_size = COALESCE($6, adwin_window_size),
                 adwin_mean = COALESCE($7, adwin_mean),
                 last_adwin_drift_at = COALESCE($8, last_adwin_drift_at),
                 drift_type = COALESCE($9, drift_type),
                 semantic_drift_index = COALESCE($10, semantic_drift_index),
                 last_seen = NOW()
                         WHERE id = (
                             SELECT id
                             FROM dataset_visibility
                             WHERE dataset_entry_id = $1 AND user_id = $2
                             ORDER BY created_at DESC
                             LIMIT 1
                         )
             RETURNING *`,
            [
                entryId,
                userId,
                opts.visibilityScore,
                opts.driftIndex,
                opts.bragConfidence,
                opts.adwinWindowSize ?? null,
                opts.adwinMean ?? null,
                opts.lastAdwinDriftAt ?? null,
                opts.driftType ?? null,
                opts.semanticDriftIndex ?? null,
            ],
        );
        return updated.rows[0] as DatasetVisibility;
    }
    // Backfill parent entry with latest signals
    await pool.query(
        `UPDATE dataset_entries
         SET visibility_score = $3, drift_index = $4, citation_probability = $5,
             last_adwin_drift_at = COALESCE($6, last_adwin_drift_at),
             semantic_drift_index = COALESCE($7, semantic_drift_index),
             last_visibility_update = NOW(),
             retrieval_context = $8
         WHERE id = $1 AND user_id = $2`,
        [
            entryId,
            userId,
            opts.visibilityScore,
            opts.driftIndex,
            Math.round(opts.bragConfidence * 100) / 100,
            opts.lastAdwinDriftAt ?? null,
            opts.semanticDriftIndex ?? null,
            JSON.stringify({
                query: opts.querySource,
                url: opts.url,
                visibility_score: opts.visibilityScore,
                brag_confidence: opts.bragConfidence,
                model_id: opts.modelId,
            }),
        ],
    );
    return rows[0] as DatasetVisibility;
}

export async function recordCitation(
    entryId: string,
    userId: string,
    opts: {
        retrievalEventId: string;
        sourceUrl: string;
        query: string;
        authorityWeight: number;
        modelId?: string;
        vertical?: DatasetVertical;
    },
): Promise<DatasetCitation | null> {
    const ownership = await pool.query(
        `SELECT id
         FROM dataset_entries
         WHERE id = $1 AND user_id = $2
         LIMIT 1`,
        [entryId, userId],
    );
    if (!ownership.rows[0]) {
        throw new Error('dataset entry ownership mismatch');
    }

    const hash = computeCitationHash(entryId, opts.sourceUrl, opts.query);
    try {
        const { rows } = await pool.query(
            `INSERT INTO dataset_citations
               (dataset_entry_id, user_id, retrieval_event_id, citation_hash,
                authority_weight, source_url, model_id, vertical)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (citation_hash) DO NOTHING
             RETURNING *`,
            [
                entryId,
                userId,
                opts.retrievalEventId,
                hash,
                opts.authorityWeight,
                opts.sourceUrl,
                opts.modelId || null,
                opts.vertical || null,
            ],
        );
        return (rows[0] as DatasetCitation) || null;
    } catch {
        return null;
    }
}

export async function getVisibilityHeatIndex(
    userId: string,
    vertical?: DatasetVertical,
): Promise<DatasetVisibilityHeatEvent[]> {
    const params: unknown[] = [userId];
    const verticalClause = vertical ? `AND de.vertical = $2` : '';
    if (vertical) params.push(vertical);

    const { rows } = await pool.query(
        `SELECT
           de.id AS entry_id,
           de.title,
           de.vertical,
           COALESCE(de.visibility_score, 0)    AS visibility_score,
           COALESCE(de.prepub_visibility_score, 0) AS prepub_visibility_score,
           COALESCE(de.drift_index, 0)         AS drift_index,
                     COALESCE(de.semantic_drift_index, 0) AS semantic_drift_index,
                     COALESCE(dv.adwin_window_size, 0)   AS adwin_window_size,
                     COALESCE(dv.adwin_mean, 0)          AS adwin_mean,
                     COALESCE(dv.drift_type, 'none')     AS drift_type,
           COALESCE(de.citation_probability, 0) AS citation_probability,
           de.last_visibility_update           AS last_seen
         FROM dataset_entries de
                 LEFT JOIN LATERAL (
                     SELECT adwin_window_size, adwin_mean, drift_type
                     FROM dataset_visibility dv
                     WHERE dv.dataset_entry_id = de.id AND dv.user_id = de.user_id
                     ORDER BY dv.last_seen DESC
                     LIMIT 1
                 ) dv ON TRUE
         WHERE de.user_id = $1 ${verticalClause}
           AND de.visibility_score IS NOT NULL
         ORDER BY de.visibility_score DESC
         LIMIT 200`,
        params,
    );

    return rows.map((r: Record<string, unknown>) => {
        const visibilityScore = Number(r.visibility_score) || 0;
        const citationProbability = Number(r.citation_probability) || 0;
        const driftIndex = Number(r.drift_index) || 0;
        const semanticDriftIndex = Number(r.semantic_drift_index) || 0;
        const adwinMean = Number(r.adwin_mean) || 0;
        const answerCompression = computeAnswerCompressionSnapshot({
            visibilityScore,
            citationProbability,
            driftIndex,
            semanticDriftIndex,
            adwinMean,
        });

        return {
            entry_id: String(r.entry_id),
            title: String(r.title || ''),
            vertical: r.vertical as DatasetVertical,
            visibility_score: visibilityScore,
            prepub_visibility_score: Number(r.prepub_visibility_score) || 0,
            drift_index: driftIndex,
            semantic_drift_index: semanticDriftIndex,
            adwin_window_size: Number(r.adwin_window_size) || 0,
            adwin_mean: adwinMean,
            drift_type: (r.drift_type as 'none' | 'abrupt' | 'gradual' | undefined) || 'none',
            citation_probability: citationProbability,
            answer_compression: answerCompression,
            status: deriveVisibilityStatus(visibilityScore, driftIndex),
            last_seen: r.last_seen ? String(r.last_seen) : new Date().toISOString(),
        };
    });
}

export async function recordPrePublicationSimulation(
    entryId: string,
    userId: string,
    simulation: VisibilitySimulationResult,
): Promise<void> {
    const insertedSimulation = await pool.query(
        `INSERT INTO visibility_simulations
           (dataset_entry_id, user_id, simulation_timestamp, overall_score, citation_probability,
            semantic_uniqueness, entity_authority, cross_page_coherence, structured_readiness,
            query_count, top_gaps, recommendations, raw_simulation_data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id`,
        [
            entryId,
            userId,
            simulation.simulatedAt,
            simulation.overallScore,
            simulation.subScores.citationProbability,
            simulation.subScores.semanticUniqueness,
            simulation.subScores.entityAuthority,
            simulation.subScores.crossPageCoherence,
            simulation.subScores.structuredReadiness,
            simulation.queryCount,
            JSON.stringify(simulation.topGaps),
            JSON.stringify(simulation.recommendations),
            simulation.rawTrace ? JSON.stringify(simulation.rawTrace) : null,
        ],
    );

    const simulationId = String(insertedSimulation.rows[0]?.id || simulation.simulationId);

    await pool.query(
        `INSERT INTO dataset_visibility_links
           (dataset_entry_id, simulation_id, user_id, link_type)
         VALUES ($1, $2, $3, 'prepub_forecast')
         ON CONFLICT (dataset_entry_id, simulation_id) DO NOTHING`,
        [entryId, simulationId, userId],
    );

    await pool.query(
        `UPDATE dataset_entries
         SET prepub_visibility_score = $3,
             prepub_simulation_id = $4,
             prepub_estimated_lift = $5,
             prepub_recommendations = $6,
             last_simulation_at = $7,
             last_visibility_update = NOW(),
             updated_at = NOW()
         WHERE id = $1 AND user_id = $2`,
        [
            entryId,
            userId,
            simulation.overallScore,
            simulationId,
            simulation.estimatedLift,
            JSON.stringify(simulation.recommendations),
            simulation.simulatedAt,
        ],
    );
}

/* ── STAGE 1: Ingestion ──────────────────────────────────── */

export async function ingestEntry(
    userId: string,
    vertical: DatasetVertical,
    sourceUrl: string,
    title: string,
    content?: string,
    retrievalContext?: {
        query: string;
        url: string;
        visibility_score: number;
        brag_confidence: number;
        model_id?: string;
    },
): Promise<DatasetEntry> {
    const result = await pool.query(
        `INSERT INTO dataset_entries
           (user_id, vertical, stage, origin, source_url, title, content,
            visibility_score, citation_probability, last_visibility_update, retrieval_context)
         VALUES ($1, $2, 'ingested', 'real', $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
            userId,
            vertical,
            sourceUrl,
            title,
            content || '',
            retrievalContext?.visibility_score ?? null,
            retrievalContext ? Math.round(retrievalContext.brag_confidence * 100) / 100 : null,
            retrievalContext ? new Date().toISOString() : null,
            retrievalContext ? JSON.stringify(retrievalContext) : null,
        ],
    );
    const entry = rowToEntry(result.rows[0]);
    // If retrieval context provided, persist a visibility observation
    if (retrievalContext) {
        await recordVisibilityObservation(entry.id, userId, {
            visibilityScore: retrievalContext.visibility_score,
            driftIndex: 0,
            bragConfidence: retrievalContext.brag_confidence,
            querySource: retrievalContext.query,
            url: retrievalContext.url,
            modelId: retrievalContext.model_id,
        }).catch(() => undefined);
    }
    return entry;
}

export async function generateDatasetEntriesFromAudit(args: {
    userId: string;
    auditId: string;
    url: string;
    result: Record<string, unknown>;
}): Promise<number> {
    const titleBase = normalizeText(args.url) || 'Audit-derived dataset entry';
    const recommendations = Array.isArray(args.result.recommendations) ? args.result.recommendations : [];
    const visibilityScore = typeof args.result.visibility_score === 'number' ? args.result.visibility_score : 0;

    const candidateRows = recommendations.slice(0, 12).map((rec, idx) => {
        const recText = typeof rec === 'string'
            ? rec
            : normalizeText((rec as Record<string, unknown>)?.title || (rec as Record<string, unknown>)?.description || JSON.stringify(rec));
        const content = normalizeText(recText);
        if (!content) return null;

        const labels: Record<string, unknown> = {
            category: 'audit_recommendation',
            source: 'audit_pipeline',
            recommendation_index: idx,
            visibility_score: visibilityScore,
        };
        const dedupeKey = crypto
            .createHash('sha256')
            .update(`${args.auditId}|${idx}|${content}`, 'utf8')
            .digest('hex')
            .slice(0, 64);

        return {
            // Audit recommendations are citation fixes, not AI-governance legal
            // material. They used to land in ai_governance for every user.
            vertical: 'citation_remediation' as DatasetVertical,
            title: `${titleBase} · Recommendation ${idx + 1}`,
            content,
            labels,
            dedupeKey,
        };
    }).filter((v): v is NonNullable<typeof v> => Boolean(v));

    if (candidateRows.length === 0) return 0;

    const inserted = await Promise.all(candidateRows.map(async (row) => {
        const res = await pool.query(
            `INSERT INTO dataset_entries
       (user_id, vertical, stage, origin, source_url, title, content, labels, confidence, source_audit_id, source_dedupe_key)
       VALUES ($1, $2, 'annotated', 'real', $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id, source_audit_id, source_dedupe_key)
       WHERE source_audit_id IS NOT NULL AND source_dedupe_key IS NOT NULL
       DO NOTHING
       RETURNING id`,
            [args.userId, row.vertical, args.url, row.title, row.content, JSON.stringify(row.labels), 0.85, args.auditId, row.dedupeKey],
        );
        return res.rowCount ?? 0;
    }));

    return inserted.reduce((sum, count) => sum + count, 0);
}

/* ── STAGE 2: Annotation (ML labelling) ─────────────────── */

export async function annotateEntry(entryId: string, userId: string): Promise<DatasetEntry> {
    const { rows } = await pool.query(
        `SELECT * FROM dataset_entries WHERE id = $1 AND user_id = $2`,
        [entryId, userId],
    );
    if (!rows[0]) throw new Error('Entry not found');

    const entry = rows[0];
    const verticalMeta = DATASET_VERTICALS[entry.vertical as DatasetVertical];

    // Dataset Studio does not fetch URLs. Labelling a bare URL makes the model
    // guess at content it never saw, so refuse instead of inventing labels.
    if (String(entry.content || '').trim().length < 40) {
        throw new DatasetInputError(
            'This entry has no text to annotate. Paste the source text when ingesting; Dataset Studio does not fetch URLs.',
        );
    }

    const prompt = `You are a data annotation specialist for the "${verticalMeta.name}" vertical.
Analyze this content and produce structured labels according to Contextual Integrity standards.

Title: ${entry.title}
Source: ${entry.source_url}
Content (first 2000 chars): ${String(entry.content).slice(0, 2000)}

Return ONLY a JSON object with these keys:
- category (string): primary category within ${verticalMeta.name}
- subcategory (string): specific subcategory
- relevance_score (number 0-1): how relevant to the vertical
- jurisdiction (string): applicable jurisdiction if legal, "global" otherwise
- severity (string): "low" | "medium" | "high" | "critical"
- key_entities (string): comma-separated key entities mentioned
- temporal_relevance (string): "historical" | "current" | "emerging"
- confidence (number 0-1): your confidence in these labels

Use only what the content states. If a field cannot be determined from the content, use "unknown".`;

    const parseLabels = (raw: string): Record<string, unknown> | null => {
        const v = extractJsonValue<unknown>(raw) ?? safeParseJson(raw);
        return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0
            ? v as Record<string, unknown>
            : null;
    };
    const labelText = await callDatasetModel(
        prompt,
        { max_tokens: 800, timeoutMs: 20_000, responseFormat: 'json_object' },
        (raw) => parseLabels(raw) !== null,
    );
    // Previously a failed call stored {} labels with confidence 0.5 and
    // promoted the entry to "annotated" anyway. Fail loudly instead.
    const labels = labelText ? parseLabels(labelText) : null;
    if (!labels) {
        throw new DatasetModelUnavailableError('Annotation model unavailable. Nothing was changed; try again shortly.');
    }
    const rawConfidence = Number(labels.confidence);
    const confidence = Number.isFinite(rawConfidence) ? Math.max(0, Math.min(1, rawConfidence)) : 0.5;

    const updated = await pool.query(
        `UPDATE dataset_entries
     SET stage = 'annotated', labels = $1, confidence = $2, updated_at = NOW()
     WHERE id = $3 AND user_id = $4
     RETURNING *`,
        [JSON.stringify(labels), confidence, entryId, userId],
    );
    return rowToEntry(updated.rows[0]);
}

/* ── STAGE 3: Synthesis (edge-case generation) ───────────── */

export async function synthesizeEntries(
    userId: string,
    vertical: DatasetVertical,
    count: number,
    seedEntryIds?: string[],
): Promise<DatasetEntry[]> {
    const clampedCount = Math.min(Math.max(1, count), 20); // Cap per request (output token budget)
    const verticalMeta = DATASET_VERTICALS[vertical];

    // Fetch seed entries for context
    let seedContext = '';
    if (seedEntryIds && seedEntryIds.length > 0) {
        const { rows } = await pool.query(
            `SELECT title, labels FROM dataset_entries
       WHERE id = ANY($1) AND user_id = $2
       LIMIT 5`,
            [seedEntryIds, userId],
        );
        seedContext = rows
            .map((r: { title: string; labels: unknown }) => `- ${r.title}: ${JSON.stringify(r.labels)}`)
            .join('\n');
    }

    const prompt = `You are a synthetic data generator for the "${verticalMeta.name}" vertical (${verticalMeta.description}).

${seedContext ? `Reference entries:\n${seedContext}\n` : ''}
Generate ${clampedCount} synthetic edge-case entries that represent rare but critical scenarios in this vertical.
Each entry must have deterministic, verifiable attributes.

Return a JSON array of objects, each with:
- title (string): descriptive title
- content (string): 2-3 sentence description of the scenario
- labels (object): { category, subcategory, relevance_score (0-1), severity ("low"|"medium"|"high"|"critical"), key_entities, temporal_relevance ("historical"|"current"|"emerging") }
- tags (string[]): relevant tags

Return ONLY the JSON array, no markdown.`;

    // ~150 tokens per entry; 3000 flat truncated anything above ~15 entries.
    const rawResponse = await callDatasetModel(
        prompt,
        { max_tokens: Math.min(5000, 400 + clampedCount * 220), timeoutMs: 45_000, responseFormat: 'text' },
        (raw) => extractJsonArray(raw).length > 0,
    );
    if (!rawResponse) {
        throw new DatasetModelUnavailableError('Synthesis model unavailable. No entries were created; try again shortly.');
    }
    const parsed: unknown[] = extractJsonArray(rawResponse);

    const entries: DatasetEntry[] = [];
    for (const item of parsed.slice(0, clampedCount)) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;

        const title = String(obj.title || '').trim().slice(0, 500);
        const content = String(obj.content || '').trim().slice(0, 5000);
        if (!title || !content) continue;
        const labels = (typeof obj.labels === 'object' && obj.labels) ? obj.labels as Record<string, unknown> : {};
        const tags = Array.isArray(obj.tags) ? obj.tags.filter((t): t is string => typeof t === 'string').slice(0, 10) : [];

        const { rows } = await pool.query(
            `INSERT INTO dataset_entries
       (user_id, vertical, stage, origin, source_url, title, content, labels, confidence, tags)
       VALUES ($1, $2, 'synthesized', 'synthetic', '', $3, $4, $5, $6, $7)
       RETURNING *`,
            [
                userId,
                vertical,
                title,
                content,
                JSON.stringify(labels),
                typeof labels.relevance_score === 'number' ? labels.relevance_score : 0.7,
                tags,
            ],
        );
        if (rows[0]) entries.push(rowToEntry(rows[0]));
    }

    return entries;
}

/* ── STAGE 4: Audit (verification hash + provenance + citation) ───────── */

export async function auditEntry(entryId: string, userId: string): Promise<DatasetAuditProof> {
    const { rows } = await pool.query(
        `SELECT * FROM dataset_entries WHERE id = $1 AND user_id = $2`,
        [entryId, userId],
    );
    if (!rows[0]) throw new Error('Entry not found');

    const entry = rows[0];
    const labels = typeof entry.labels === 'object' ? entry.labels : {};
    const auditHash = computeAuditHash(entry.content, labels);
    const provenance = buildProvenanceJsonLd(
        { id: entry.id, source_url: entry.source_url, title: entry.title, vertical: entry.vertical, origin: entry.origin },
        auditHash,
    );


    // Upsert proof
    const proofResult = await pool.query(
        `INSERT INTO dataset_audit_proofs (entry_id, audit_hash, content_snapshot, labels_snapshot, provenance_jsonld)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (entry_id, audit_hash) DO UPDATE SET provenance_jsonld = $5, issued_at = NOW()
     RETURNING *`,
        [entryId, auditHash, entry.content, JSON.stringify(labels), JSON.stringify(provenance)],
    );

    // Promote entry to audited stage. Visibility fields are left alone: an
    // audit hash is not an AI observation. Writing 0 here (and a
    // dataset_citations row) made every audited entry show up in the heat
    // index as "dead" with answer-compression numbers derived from zeros.
    await pool.query(
        `UPDATE dataset_entries
     SET stage = 'audited', audit_hash = $1, provenance_jsonld = $2, updated_at = NOW()
     WHERE id = $3 AND user_id = $4`,
        [auditHash, JSON.stringify(provenance), entryId, userId],
    );

    const proof = proofResult.rows[0];
    return {
        entry_id: proof.entry_id,
        audit_hash: proof.audit_hash,
        algorithm: proof.algorithm,
        content_snapshot: proof.content_snapshot,
        labels_snapshot: proof.labels_snapshot,
        provenance_jsonld: typeof proof.provenance_jsonld === 'string'
            ? JSON.parse(proof.provenance_jsonld)
            : proof.provenance_jsonld,
        issued_at: proof.issued_at,
    };
}

/* ── Batch audit (mark human reviewed + issue proof) ──────── */

export async function batchAuditEntries(
    entryIds: string[],
    userId: string,
): Promise<DatasetAuditProof[]> {
    const proofs: DatasetAuditProof[] = [];
    for (const id of entryIds.slice(0, 100)) {
        try {
            const proof = await auditEntry(id, userId);
            proofs.push(proof);
        } catch (err) {
            console.warn(`[DatasetPipeline] Batch audit skip ${id}:`, (err as Error).message);
        }
    }
    return proofs;
}

/* ── Mark human reviewed ──────────────────────────────────── */

export async function markHumanReviewed(
    entryId: string,
    userId: string,
    groundTruth?: Record<string, unknown>,
): Promise<DatasetEntry> {
    const params: unknown[] = [entryId, userId];
    let gtClause = '';
    if (groundTruth) {
        gtClause = ', ground_truth = $3';
        params.push(JSON.stringify(groundTruth));
    }

    const { rows } = await pool.query(
        `UPDATE dataset_entries
     SET human_reviewed = TRUE${gtClause}, updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
        params,
    );
    if (!rows[0]) throw new Error('Entry not found');
    return rowToEntry(rows[0]);
}

/* ── Queries ──────────────────────────────────────────────── */

export async function getEntries(
    userId: string,
    opts: {
        vertical?: DatasetVertical;
        stage?: DatasetEntryStage;
        origin?: DatasetEntryOrigin;
        limit?: number;
        offset?: number;
    } = {},
): Promise<{ entries: DatasetEntry[]; total: number }> {
    const conditions = ['user_id = $1'];
    const params: unknown[] = [userId];
    let paramIdx = 2;

    if (opts.vertical) {
        conditions.push(`vertical = $${paramIdx++}`);
        params.push(opts.vertical);
    }
    if (opts.stage) {
        conditions.push(`stage = $${paramIdx++}`);
        params.push(opts.stage);
    }
    if (opts.origin) {
        conditions.push(`origin = $${paramIdx++}`);
        params.push(opts.origin);
    }

    const where = conditions.join(' AND ');
    const limit = Math.min(Math.max(1, opts.limit || 50), 200);
    const offset = Math.max(0, opts.offset || 0);

    const [dataResult, countResult] = await Promise.all([
        pool.query(
            `SELECT * FROM dataset_entries WHERE ${where} ORDER BY created_at DESC LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`,
            [...params, limit, offset],
        ),
        pool.query(
            `SELECT COUNT(*)::int AS total FROM dataset_entries WHERE ${where}`,
            params,
        ),
    ]);

    return {
        entries: dataResult.rows.map(rowToEntry),
        total: countResult.rows[0]?.total || 0,
    };
}

export async function getVerticalSummary(
    userId: string,
    vertical: DatasetVertical,
): Promise<DatasetVerticalSummary> {
    const { rows } = await pool.query(
        `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE stage = 'ingested')::int AS ingested,
       COUNT(*) FILTER (WHERE stage = 'annotated')::int AS annotated,
       COUNT(*) FILTER (WHERE stage = 'synthesized')::int AS synthesized,
       COUNT(*) FILTER (WHERE stage = 'audited')::int AS audited,
       COUNT(*) FILTER (WHERE origin = 'real')::int AS real_count,
       COUNT(*) FILTER (WHERE origin = 'synthetic')::int AS synthetic_count,
       COUNT(*) FILTER (WHERE human_reviewed = TRUE)::int AS human_reviewed_count,
       COALESCE(AVG(confidence), 0)::float AS avg_confidence,
       MAX(created_at)::text AS last_ingestion_at
     FROM dataset_entries
     WHERE user_id = $1 AND vertical = $2`,
        [userId, vertical],
    );

    const r = rows[0] || {};
    const total = r.total || 0;
    const auditedCount = r.audited || 0;

    return {
        vertical,
        total_entries: total,
        by_stage: {
            ingested: r.ingested || 0,
            annotated: r.annotated || 0,
            synthesized: r.synthesized || 0,
            audited: auditedCount,
        },
        by_origin: {
            real: r.real_count || 0,
            synthetic: r.synthetic_count || 0,
        },
        audited_percentage: total > 0 ? Math.round((auditedCount / total) * 100) : 0,
        human_reviewed_count: r.human_reviewed_count || 0,
        avg_confidence: Math.round((r.avg_confidence || 0) * 100) / 100,
        last_ingestion_at: r.last_ingestion_at || null,
    };
}

export async function getAllVerticalSummaries(
    userId: string,
): Promise<DatasetVerticalSummary[]> {
    const verticals: DatasetVertical[] = ['ai_governance', 'incident_response', 'agentic_interaction', 'citation_remediation', 'ecommerce_visibility'];
    return Promise.all(verticals.map((v) => getVerticalSummary(userId, v)));
}

export async function deleteEntry(entryId: string, userId: string): Promise<boolean> {
    const { rowCount } = await pool.query(
        `DELETE FROM dataset_entries WHERE id = $1 AND user_id = $2`,
        [entryId, userId],
    );
    return (rowCount ?? 0) > 0;
}

export async function getAuditProof(
    entryId: string,
    userId: string,
): Promise<DatasetAuditProof | null> {
    // Verify ownership
    const ownership = await pool.query(
        `SELECT id FROM dataset_entries WHERE id = $1 AND user_id = $2`,
        [entryId, userId],
    );
    if (!ownership.rows[0]) return null;

    const { rows } = await pool.query(
        `SELECT * FROM dataset_audit_proofs WHERE entry_id = $1 ORDER BY issued_at DESC LIMIT 1`,
        [entryId],
    );
    if (!rows[0]) return null;

    const proof = rows[0];
    return {
        entry_id: proof.entry_id,
        audit_hash: proof.audit_hash,
        algorithm: proof.algorithm,
        content_snapshot: proof.content_snapshot,
        labels_snapshot: proof.labels_snapshot,
        provenance_jsonld: typeof proof.provenance_jsonld === 'string'
            ? JSON.parse(proof.provenance_jsonld)
            : proof.provenance_jsonld,
        issued_at: proof.issued_at,
    };
}

/* ── Row mapper ──────────────────────────────────────────── */

function rowToEntry(row: Record<string, unknown>): DatasetEntry {
    return {
        id: String(row.id),
        source_audit_id: row.source_audit_id ? String(row.source_audit_id) : null,
        source_dedupe_key: row.source_dedupe_key ? String(row.source_dedupe_key) : null,
        vertical: row.vertical as DatasetVertical,
        stage: row.stage as DatasetEntryStage,
        origin: row.origin as DatasetEntryOrigin,
        source_url: String(row.source_url || ''),
        title: String(row.title || ''),
        content: String(row.content || ''),
        labels: (typeof row.labels === 'object' && row.labels !== null ? row.labels : {}) as Record<string, string | number | boolean>,
        ground_truth: row.ground_truth ? row.ground_truth as Record<string, string | number | boolean> : null,
        audit_hash: row.audit_hash ? String(row.audit_hash) : null,
        provenance_jsonld: row.provenance_jsonld ? row.provenance_jsonld as Record<string, unknown> : null,
        confidence: Number(row.confidence) || 0,
        human_reviewed: Boolean(row.human_reviewed),
        tags: Array.isArray(row.tags) ? row.tags : [],
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
        // Visibility Layer
        visibility_score: row.visibility_score != null ? Number(row.visibility_score) : null,
        drift_index: row.drift_index != null ? Number(row.drift_index) : null,
        citation_probability: row.citation_probability != null ? Number(row.citation_probability) : null,
        last_visibility_update: row.last_visibility_update ? String(row.last_visibility_update) : null,
        prepub_visibility_score: row.prepub_visibility_score != null ? Number(row.prepub_visibility_score) : null,
        prepub_simulation_id: row.prepub_simulation_id ? String(row.prepub_simulation_id) : null,
        prepub_estimated_lift: row.prepub_estimated_lift != null ? Number(row.prepub_estimated_lift) : null,
        prepub_recommendations: row.prepub_recommendations ?? null,
        last_simulation_at: row.last_simulation_at ? String(row.last_simulation_at) : null,
        last_adwin_drift_at: row.last_adwin_drift_at ? String(row.last_adwin_drift_at) : null,
        adwin_window_size: row.adwin_window_size != null ? Number(row.adwin_window_size) : null,
        adwin_mean: row.adwin_mean != null ? Number(row.adwin_mean) : null,
        drift_type: row.drift_type ? String(row.drift_type) as 'none' | 'abrupt' | 'gradual' : null,
        semantic_drift_index: row.semantic_drift_index != null ? Number(row.semantic_drift_index) : null,
        retrieval_context: row.retrieval_context
            ? (typeof row.retrieval_context === 'string'
                ? JSON.parse(row.retrieval_context)
                : row.retrieval_context) as DatasetEntry['retrieval_context']
            : null,
    };
}
