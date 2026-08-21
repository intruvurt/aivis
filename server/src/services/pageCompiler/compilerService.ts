import { createHash } from 'crypto';
import { getPool } from '../postgresql.js';
import type {
    AnalyzeStageCommand,
    AnalyzeCompilerRequest,
    AnalyzeDepth,
    AnalyzeInputSource,
    AnalyzeMode,
    AnalyzeState,
    CompiledPage,
    EntityGap,
    EntityNode,
    PageSpec,
} from './types.js';
import { compileDiagnosticPages } from './diagnosticContentGenerator.js';
import {
    normalizePageSpecs,
    buildPageSpecInternalLinks,
    mergeCompiledPageInternalLinks,
    derivePageGraphEdges,
} from './pageTransformers.js';

const PIPELINE: AnalyzeState[] = [
    'SCAN_INIT',
    'ENTITY_MAPPING',
    'VISIBILITY_GAP_ANALYSIS',
    'PAGE_SPEC_GENERATION',
    'CONTENT_COMPILATION',
    'SCHEMA_BINDING',
    'GRAPH_LINKING',
    'READY',
];

const COMMAND_TO_STATE: Record<AnalyzeStageCommand, AnalyzeState> = {
    scan: 'SCAN_INIT',
    entities: 'ENTITY_MAPPING',
    gaps: 'VISIBILITY_GAP_ANALYSIS',
    pagespec: 'PAGE_SPEC_GENERATION',
    compile: 'CONTENT_COMPILATION',
    schema: 'SCHEMA_BINDING',
    graph: 'GRAPH_LINKING',
};

const EVENT_TYPES = {
    SCAN_CREATED: 'SCAN_CREATED',
    ENTITIES_RESOLVED: 'ENTITIES_RESOLVED',
    GAP_ANALYZED: 'GAP_ANALYZED',
    PAGE_SPEC_CREATED: 'PAGE_SPEC_CREATED',
    PAGE_COMPILED: 'PAGE_COMPILED',
    SCHEMA_BOUND: 'SCHEMA_BOUND',
    GRAPH_LINKED: 'GRAPH_LINKED',
    READY_REACHED: 'READY_REACHED',
    PAGE_PUBLISHED: 'PAGE_PUBLISHED',
    RESCAN_COMPLETED: 'RESCAN_COMPLETED',
    STAGE_FAILED: 'STAGE_FAILED',
} as const;

function normalizeInputSource(input: string, source?: AnalyzeInputSource): AnalyzeInputSource {
    if (source) return source;
    if (/^https?:\/\//i.test(input)) return 'url';
    if (/\./.test(input) && !/\s/.test(input)) return 'domain';
    return 'keyword';
}

function normalizeMode(mode?: AnalyzeMode): AnalyzeMode {
    return mode || 'content';
}

function normalizeDepth(depth?: AnalyzeDepth): AnalyzeDepth {
    return depth || 'deep';
}

function slugify(input: string): string {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .trim()
        .replace(/\s+/g, '-')
        .slice(0, 80);
}

function requestHash(payload: {
    sourceType: AnalyzeInputSource;
    sourceInput: string;
    mode: AnalyzeMode;
    depth: AnalyzeDepth;
}): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function getJobState(jobId: string): Promise<AnalyzeState> {
    const pool = getPool();
    const { rows } = await pool.query(
        `SELECT state FROM analyze_jobs WHERE id = $1`,
        [jobId],
    );
    if (!rows.length) throw new Error('Analyze job not found');
    return String(rows[0].state) as AnalyzeState;
}

async function appendEvent(jobId: string, stage: AnalyzeState, eventType: string, payload: Record<string, unknown>, stateDelta: Record<string, unknown>): Promise<void> {
    const pool = getPool();
    const parent = await pool.query(
        `SELECT sequence, event_hash FROM analyze_job_events WHERE job_id = $1 ORDER BY sequence DESC LIMIT 1`,
        [jobId],
    );
    const parentHash = parent.rows[0]?.event_hash ? String(parent.rows[0].event_hash) : '';
    const sequence = Number(parent.rows[0]?.sequence ?? -1) + 1;
    const material = `${jobId}\u0000${sequence}\u0000${stage}\u0000${eventType}\u0000${JSON.stringify(payload)}\u0000${JSON.stringify(stateDelta)}\u0000${parentHash}`;
    const eventHash = createHash('sha256').update(material).digest('hex');

    await pool.query(
        `INSERT INTO analyze_job_events (job_id, sequence, stage, event_type, payload, state_delta, parent_hash, event_hash)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)`,
        [jobId, sequence, stage, eventType, JSON.stringify(payload), JSON.stringify(stateDelta), parentHash || null, eventHash],
    );
}

async function transitionState(jobId: string, from: AnalyzeState, to: AnalyzeState): Promise<void> {
    const pool = getPool();
    const { rowCount } = await pool.query(
        `UPDATE analyze_jobs
     SET state = $2, updated_at = NOW(), current_stage_started_at = NOW(),
         attempt_count = CASE WHEN state = $2 THEN attempt_count ELSE attempt_count + 1 END
     WHERE id = $1 AND state = $3`,
        [jobId, to, from],
    );

    if (rowCount === 0) {
        const current = await getJobState(jobId);
        if (current === to) return;
        throw new Error(`Invalid state transition for ${jobId}: expected ${from}, got ${current}`);
    }
}

/**
 * Deterministic entity extraction from input string.
 *
 * NON-NEGOTIABLE RULES:
 * 1. This function must NEVER fabricate entities.
 * 2. Returns empty array when input is insufficient — never a hardcoded fallback.
 * 3. Confidence is derived from token characteristics, not arbitrary decay.
 * 4. Every entity carries evidenceStatus. When evidenceIds is empty,
 *    evidenceStatus = 'unavailable' — NOT 'derived'.
 * 5. 'derived' status REQUIRES non-empty inputEvidenceIds as proof of traceability.
 *    A token-split from raw input has no auditable input artifacts, so it is
 *    'unavailable', not 'derived'.
 */
const STOP_WORDS = new Set([
    'the', 'this', 'that', 'with', 'from', 'your', 'have', 'been', 'were', 'they',
    'will', 'would', 'could', 'should', 'about', 'more', 'also', 'than', 'into',
    'what', 'when', 'where', 'which', 'who', 'how', 'does', 'just', 'only',
]);

function deriveEntities(input: string): EntityNode[] {
    const tokens = input
        .split(/[^a-zA-Z0-9]+/)
        .map((token) => token.trim().toLowerCase())
        .filter((token) => token.length >= 4 && !STOP_WORDS.has(token))
        .slice(0, 8);

    if (!tokens.length) {
        // Return empty — no fabricated entities. The pipeline must handle
        // zero entities explicitly and surface "insufficient input" to the user.
        return [];
    }

    // Token-split from raw input has no auditable source artifacts.
    // evidenceIds = [] and inputEvidenceIds = [] → evidenceStatus = 'unavailable'.
    // These are structural candidates, not verified or derived entities.
    return tokens.map((token, idx) => ({
        entityKey: `ent_${slugify(token)}_${idx}`,
        name: token,
        entityType: 'concept' as const,
        confidence: Number(Math.min(0.9, 0.6 + (token.length > 6 ? 0.15 : 0) + (idx === 0 ? 0.15 : 0)).toFixed(2)),
        evidenceIds: [],
        inputEvidenceIds: [],
        evidenceStatus: 'unavailable' as const,
        derivationMethod: 'deterministic_rule' as const,
    }));
}

/**
 * Deterministic gap analysis from extracted entities.
 *
 * NON-NEGOTIABLE RULES:
 * 1. Must NEVER fabricate citation states.
 * 2. Citation presence is EXCLUSIVELY from stored model/query/citation-run evidence.
 *    It is NEVER derived from content extraction confidence.
 * 3. When no citation-run evidence exists, citationPresence = false and
 *    evidenceStatus = 'unavailable'.
 * 4. Structural status (represented/underrepresented) is derived from entity
 *    confidence when source evidence exists, and is labeled "inferred from evidence"
 *    rather than "cited" or "uncited".
 */
function deriveGaps(entities: EntityNode[]): EntityGap[] {
    if (!entities.length) {
        return [];
    }

    return entities.map((entity) => {
        // No source evidence → everything is unavailable.
        // We cannot claim structural status OR citation status without evidence.
        if (!entity.inputEvidenceIds.length && !entity.evidenceIds.length) {
            return {
                entityKey: entity.entityKey,
                status: 'unavailable' as const,
                opportunityScore: 0,
                // Citation presence is NEVER true without citation-run evidence.
                citationPresence: false,
                missingPageTypes: [],
                evidenceIds: [],
                inputEvidenceIds: [],
                evidenceStatus: 'unavailable' as const,
                unavailableReason: 'No evidence collected — structural and citation status cannot be determined.',
            };
        }

        // When source evidence exists, derive structural status from confidence.
        // This is "inferred from evidence" — NOT a citation claim.
        // citationPresence remains false unless actual citation-run evidence exists.
        const underrepresented = entity.confidence < 0.75;
        const structuralStatus: EntityGap['status'] = underrepresented ? 'underrepresented' : 'represented';

        return {
            entityKey: entity.entityKey,
            status: structuralStatus,
            opportunityScore: Number((underrepresented ? 0.5 + (1 - entity.confidence) * 0.5 : 0.1).toFixed(3)),
            // CRITICAL: citationPresence is ONLY set from stored citation-run evidence.
            // Content extraction confidence does NOT establish citation presence.
            citationPresence: false,
            missingPageTypes: underrepresented
                ? ['comparison', 'proof']
                : ['demonstration'],
            evidenceIds: entity.evidenceIds,
            inputEvidenceIds: entity.inputEvidenceIds,
            evidenceStatus: entity.evidenceIds.length > 0 ? 'derived' as const : 'unavailable' as const,
        };
    });
}

function derivePageSpecs(gaps: EntityGap[], entities: EntityNode[]): PageSpec[] {
    const byKey = new Map(entities.map((entity) => [entity.entityKey, entity]));

    return gaps
        .filter((gap) => gap.status !== 'represented')
        .map((gap, idx) => {
            const entity = byKey.get(gap.entityKey);
            const entityName = entity?.name || gap.entityKey;
            const diagnosticIntent: PageSpec['intent'][] = ['define', 'compare', 'prove', 'explain'];
            const intent = diagnosticIntent[idx % diagnosticIntent.length];
            const diagnosticTitleByIntent: Record<PageSpec['intent'], string> = {
                define: `${entityName}: Citation Collapse Points`,
                compare: `${entityName}: Competitor Retrieval Analysis`,
                explain: `${entityName}: Prompt-to-Source Routing`,
                prove: `${entityName}: Entity Decay Timeline`,
                demonstrate: `${entityName}: Diagnostic Breakdown`,
            };
            const diagnosticSlugByIntent: Record<PageSpec['intent'], string> = {
                define: `${slugify(entityName)}-citation-collapse-points`,
                compare: `${slugify(entityName)}-competitor-retrieval-analysis`,
                explain: `${slugify(entityName)}-prompt-query-routing`,
                prove: `${slugify(entityName)}-entity-decay-analysis`,
                demonstrate: `${slugify(entityName)}-diagnostic-breakdown`,
            };

            return {
                entityKey: gap.entityKey,
                intent,
                title: diagnosticTitleByIntent[intent],
                slug: diagnosticSlugByIntent[intent],
                targetQueryCluster: [
                    `${entityName} citation collapse`,
                    `${entityName} AI retrieval analysis`,
                    `${entityName} model source selection`,
                ],
                requiredSections: ['forensic state', 'collapse gate analysis', 'evidence trace', 'corrective action graph'],
                schemaType: 'Article',
                priority: Number(gap.opportunityScore.toFixed(3)),
                internalLinks: [],
            };
        });
}

/**
 * Compile pages using diagnostic content generator
 * instead of generic placeholder content.
 * 
 * Each page: forensic analysis of why citations fail for this entity.
 * Every claim: tied to evidence and intent.
 * Every recommendation: based on gap analysis.
 */
function compilePages(
    pageSpecs: Array<PageSpec & { id: string }>,
    entities: EntityNode[],
    gaps?: EntityGap[],
    competitors?: Array<{ competitor: string; vector: string; gap: number }>,
    queries?: Array<{ prompt: string; status: string; winner: string }>,
): CompiledPage[] {
    return compileDiagnosticPages(
        pageSpecs,
        entities,
        gaps || [],
        competitors || [],
        queries || [],
    );
}

async function loadMappedEntities(jobId: string): Promise<EntityNode[]> {
    const pool = getPool();
    const entityRows = await pool.query(
        `SELECT entity_key, name, entity_type, confidence, metadata FROM entity_nodes WHERE job_id = $1 ORDER BY created_at ASC`,
        [jobId],
    );

    return entityRows.rows.map((row) => {
        const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
        const evidenceIds = Array.isArray(meta.evidenceIds) ? meta.evidenceIds.map(String) : [];
        const inputEvidenceIds = Array.isArray(meta.inputEvidenceIds) ? meta.inputEvidenceIds.map(String) : [];
        // evidenceStatus: 'derived' only when inputEvidenceIds is non-empty; otherwise 'unavailable'
        const evidenceStatus = (inputEvidenceIds.length > 0 ? 'derived' : 'unavailable') as EntityNode['evidenceStatus'];
        return {
            entityKey: String(row.entity_key),
            name: String(row.name),
            entityType: String(row.entity_type) as EntityNode['entityType'],
            confidence: Number(row.confidence),
            evidenceIds,
            inputEvidenceIds,
            evidenceStatus,
            derivationMethod: (meta.derivationMethod || 'deterministic_rule') as EntityNode['derivationMethod'],
        };
    });
}

export async function runScanStage(jobId: string): Promise<void> {
    const pool = getPool();
    const job = await pool.query(`SELECT source_input, state FROM analyze_jobs WHERE id = $1`, [jobId]);
    if (!job.rows.length) throw new Error('Analyze job not found');
    if (String(job.rows[0].state) !== 'SCAN_INIT') return;

    const sourceInput = String(job.rows[0].source_input || '');
    await appendEvent(jobId, 'SCAN_INIT', EVENT_TYPES.SCAN_CREATED, { sourceInput }, { source_input: sourceInput });
    await transitionState(jobId, 'SCAN_INIT', 'ENTITY_MAPPING');
}

export async function runEntitiesStage(jobId: string): Promise<void> {
    const pool = getPool();
    const job = await pool.query(`SELECT source_input, state FROM analyze_jobs WHERE id = $1`, [jobId]);
    if (!job.rows.length) throw new Error('Analyze job not found');
    if (String(job.rows[0].state) !== 'ENTITY_MAPPING') return;

    const sourceInput = String(job.rows[0].source_input || '');
    const mappedEntities = deriveEntities(sourceInput);

    for (const entity of mappedEntities) {
        await pool.query(
            `INSERT INTO entity_nodes (job_id, entity_key, name, entity_type, confidence, metadata)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)
             ON CONFLICT (job_id, entity_key) DO UPDATE
             SET name = EXCLUDED.name, entity_type = EXCLUDED.entity_type, confidence = EXCLUDED.confidence, metadata = EXCLUDED.metadata`,
            [jobId, entity.entityKey, entity.name, entity.entityType, entity.confidence,
                JSON.stringify({
                    evidenceIds: entity.evidenceIds,
                    inputEvidenceIds: entity.inputEvidenceIds,
                    evidenceStatus: entity.evidenceStatus,
                    derivationMethod: entity.derivationMethod,
                })],
        );
    }

    for (let idx = 1; idx < mappedEntities.length; idx += 1) {
        await pool.query(
            `INSERT INTO entity_edges (job_id, from_entity_key, to_entity_key, edge_type, confidence)
             VALUES ($1, $2, $3, 'ENTITY_ENTITY', $4)
             ON CONFLICT (job_id, from_entity_key, to_entity_key, edge_type) DO NOTHING`,
            [jobId, mappedEntities[idx - 1].entityKey, mappedEntities[idx].entityKey, 0.75],
        );
    }

    await appendEvent(jobId, 'ENTITY_MAPPING', EVENT_TYPES.ENTITIES_RESOLVED, { count: mappedEntities.length }, { entity_count: mappedEntities.length });

    if (mappedEntities.length === 0) {
        // No entities derived from input — mark as FAILED with clear diagnostic.
        // The pipeline must not proceed with fabricated data.
        await pool.query(
            `UPDATE analyze_jobs SET state = 'FAILED', updated_at = NOW(), error_message = $2 WHERE id = $1`,
            [jobId, 'Insufficient input to derive entities. Provide a URL, domain, or descriptive keyword.'],
        );
        await appendEvent(jobId, 'ENTITY_MAPPING', EVENT_TYPES.STAGE_FAILED, {
            reason: 'empty_entity_set',
            detail: 'No meaningful entities could be derived from the input.',
        }, { entity_count: 0 });
        return;
    }

    await transitionState(jobId, 'ENTITY_MAPPING', 'VISIBILITY_GAP_ANALYSIS');
}

export async function runGapsStage(jobId: string): Promise<void> {
    const pool = getPool();
    const job = await pool.query(`SELECT state FROM analyze_jobs WHERE id = $1`, [jobId]);
    if (!job.rows.length) throw new Error('Analyze job not found');
    if (String(job.rows[0].state) !== 'VISIBILITY_GAP_ANALYSIS') return;

    const mappedEntities = await loadMappedEntities(jobId);
    const gaps = deriveGaps(mappedEntities);

    for (const gap of gaps) {
        await pool.query(
            `INSERT INTO entity_gap_models(
                job_id, entity_key, status, opportunity_score, citation_presence, semantic_saturation, authority_gap,
                structural_absence, missing_page_types, metadata
            ) VALUES($1, $2, $3, $4, $5, $6, $7, $8:: jsonb, $9:: jsonb, $10:: jsonb)
            ON CONFLICT(job_id, entity_key) DO UPDATE
            SET status = EXCLUDED.status,
            opportunity_score = EXCLUDED.opportunity_score,
            citation_presence = EXCLUDED.citation_presence,
            semantic_saturation = EXCLUDED.semantic_saturation,
            authority_gap = EXCLUDED.authority_gap,
            structural_absence = EXCLUDED.structural_absence,
            missing_page_types = EXCLUDED.missing_page_types,
            metadata = EXCLUDED.metadata`,
            [
                jobId,
                gap.entityKey,
                gap.status,
                gap.opportunityScore,
                gap.citationPresence,
                Number((1 - gap.opportunityScore).toFixed(3)),
                Number((gap.opportunityScore * 0.8).toFixed(3)),
                JSON.stringify(gap.missingPageTypes),
                JSON.stringify(gap.missingPageTypes),
                JSON.stringify({
                    evidenceIds: gap.evidenceIds,
                    inputEvidenceIds: gap.inputEvidenceIds,
                    evidenceStatus: gap.evidenceStatus,
                    unavailableReason: gap.unavailableReason || null,
                }),
            ],
        );
    }

    await appendEvent(jobId, 'VISIBILITY_GAP_ANALYSIS', EVENT_TYPES.GAP_ANALYZED, { count: gaps.length }, { opportunity_avg: gaps.length ? gaps.reduce((acc, gap) => acc + gap.opportunityScore, 0) / gaps.length : 0 });
    await transitionState(jobId, 'VISIBILITY_GAP_ANALYSIS', 'PAGE_SPEC_GENERATION');
}

export async function runPageSpecStage(jobId: string): Promise<void> {
    const pool = getPool();
    const job = await pool.query(`SELECT state FROM analyze_jobs WHERE id = $1`, [jobId]);
    if (!job.rows.length) throw new Error('Analyze job not found');
    if (String(job.rows[0].state) !== 'PAGE_SPEC_GENERATION') return;

    const mappedEntities = await loadMappedEntities(jobId);
    const rows = await pool.query(
        `SELECT entity_key, status, opportunity_score, citation_presence, missing_page_types FROM entity_gap_models WHERE job_id = $1 ORDER BY created_at ASC`,
        [jobId],
    );
    const gaps: EntityGap[] = rows.rows.map((row) => {
        const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
        return {
            entityKey: String(row.entity_key),
            status: String(row.status) as EntityGap['status'],
            opportunityScore: Number(row.opportunity_score),
            citationPresence: Boolean(row.citation_presence),
            missingPageTypes: Array.isArray(row.missing_page_types) ? row.missing_page_types.map(String) : [],
            evidenceIds: Array.isArray(meta.evidenceIds) ? meta.evidenceIds.map(String) : [],
            inputEvidenceIds: Array.isArray(meta.inputEvidenceIds) ? meta.inputEvidenceIds.map(String) : [],
            evidenceStatus: (meta.evidenceStatus || 'unavailable') as EntityGap['evidenceStatus'],
        };
    });

    const rawSpecs = derivePageSpecs(gaps, mappedEntities);
    const specs = buildPageSpecInternalLinks(normalizePageSpecs(rawSpecs));
    for (const spec of specs) {
        await pool.query(
            `INSERT INTO page_specs(
                job_id, entity_key, intent, title, slug, target_query_cluster, required_sections, schema_type, priority, internal_links
            ) VALUES($1, $2, $3, $4, $5, $6:: jsonb, $7:: jsonb, $8, $9, $10:: jsonb)
            ON CONFLICT(job_id, slug) DO UPDATE
            SET title = EXCLUDED.title,
            intent = EXCLUDED.intent,
            target_query_cluster = EXCLUDED.target_query_cluster,
            required_sections = EXCLUDED.required_sections,
            schema_type = EXCLUDED.schema_type,
            priority = EXCLUDED.priority,
            internal_links = EXCLUDED.internal_links`,
            [jobId, spec.entityKey, spec.intent, spec.title, spec.slug, JSON.stringify(spec.targetQueryCluster), JSON.stringify(spec.requiredSections), spec.schemaType, spec.priority, JSON.stringify(spec.internalLinks)],
        );
    }

    await appendEvent(jobId, 'PAGE_SPEC_GENERATION', EVENT_TYPES.PAGE_SPEC_CREATED, { count: specs.length }, { spec_count: specs.length });
    await transitionState(jobId, 'PAGE_SPEC_GENERATION', 'CONTENT_COMPILATION');
}

export async function runCompileStage(jobId: string): Promise<void> {
    const pool = getPool();
    const job = await pool.query(`SELECT state FROM analyze_jobs WHERE id = $1`, [jobId]);
    if (!job.rows.length) throw new Error('Analyze job not found');
    if (String(job.rows[0].state) !== 'CONTENT_COMPILATION') return;

    const mappedEntities = await loadMappedEntities(jobId);
    const gapRows = await pool.query(
        `SELECT entity_key, status, opportunity_score, citation_presence, missing_page_types
         FROM entity_gap_models WHERE job_id = $1`,
        [jobId],
    );
    const gaps: EntityGap[] = gapRows.rows.map((row) => {
        const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
        return {
            entityKey: String(row.entity_key),
            status: String(row.status) as EntityGap['status'],
            opportunityScore: Number(row.opportunity_score),
            citationPresence: Boolean(row.citation_presence),
            missingPageTypes: Array.isArray(row.missing_page_types) ? row.missing_page_types.map(String) : [],
            evidenceIds: Array.isArray(meta.evidenceIds) ? meta.evidenceIds.map(String) : [],
            inputEvidenceIds: Array.isArray(meta.inputEvidenceIds) ? meta.inputEvidenceIds.map(String) : [],
            evidenceStatus: (meta.evidenceStatus || 'unavailable') as EntityGap['evidenceStatus'],
        };
    });

    const specRows = await pool.query(
        `SELECT id, entity_key, intent, title, slug, target_query_cluster, required_sections, schema_type, priority, internal_links
         FROM page_specs WHERE job_id = $1 ORDER BY priority DESC, created_at ASC`,
        [jobId],
    );

    const pageSpecs: Array<PageSpec & { id: string }> = specRows.rows.map((row) => ({
        id: String(row.id),
        entityKey: String(row.entity_key),
        intent: String(row.intent) as PageSpec['intent'],
        title: String(row.title),
        slug: String(row.slug),
        targetQueryCluster: Array.isArray(row.target_query_cluster) ? row.target_query_cluster.map(String) : [],
        requiredSections: Array.isArray(row.required_sections) ? row.required_sections.map(String) : [],
        schemaType: String(row.schema_type),
        priority: Number(row.priority),
        internalLinks: Array.isArray(row.internal_links) ? row.internal_links.map(String) : [],
    }));

    const compiledPages = mergeCompiledPageInternalLinks(
        compilePages(pageSpecs, mappedEntities, gaps),
        new Map(pageSpecs.map((spec) => [spec.id, spec])),
    );
    for (const page of compiledPages) {
        const markdown = page.sections.map((section) => `## ${section.heading}\n\n${section.content}`).join('\n\n');
        const html = page.sections.map((section) => `< h2 > ${section.heading} < /h2><p>${section.content}</p > `).join('');
        await pool.query(
            `INSERT INTO page_builds(job_id, page_spec_id, title, slug, sections, claims, internal_links, render_markdown, render_html)
             VALUES($1, $2, $3, $4, $5:: jsonb, $6:: jsonb, $7:: jsonb, $8, $9)
             ON CONFLICT(job_id, page_spec_id) DO UPDATE
             SET title = EXCLUDED.title,
            slug = EXCLUDED.slug,
            sections = EXCLUDED.sections,
            claims = EXCLUDED.claims,
            internal_links = EXCLUDED.internal_links,
            render_markdown = EXCLUDED.render_markdown,
            render_html = EXCLUDED.render_html,
            updated_at = NOW()`,
            [jobId, page.pageSpecId, page.title, page.slug, JSON.stringify(page.sections), JSON.stringify(page.claims), JSON.stringify(page.internalLinks), markdown, html],
        );
    }

    await appendEvent(jobId, 'CONTENT_COMPILATION', EVENT_TYPES.PAGE_COMPILED, { count: compiledPages.length }, { compiled_count: compiledPages.length });
    await transitionState(jobId, 'CONTENT_COMPILATION', 'SCHEMA_BINDING');
}

export async function runSchemaStage(jobId: string): Promise<void> {
    const pool = getPool();
    const job = await pool.query(`SELECT state FROM analyze_jobs WHERE id = $1`, [jobId]);
    if (!job.rows.length) throw new Error('Analyze job not found');
    if (String(job.rows[0].state) !== 'SCHEMA_BINDING') return;

    const pages = await pool.query(
        `SELECT pb.id, pb.slug, pb.title, ps.entity_key
         FROM page_builds pb
         JOIN page_specs ps ON ps.id = pb.page_spec_id
         WHERE pb.job_id = $1`,
        [jobId],
    );

    for (const page of pages.rows) {
        const slug = String(page.slug);
        const title = String(page.title);
        const entityKey = String(page.entity_key);
        const diagnosticConcept = slug.includes('citation-collapse')
            ? 'citation-collapse-points'
            : slug.includes('entity-decay')
                ? 'entity-decay-analysis'
                : slug.includes('competitor-retrieval')
                    ? 'competitor-retrieval-analysis'
                    : slug.includes('prompt-query-routing')
                        ? 'prompt-query-routing'
                        : 'visibility-loss-diagnosis';

        const schema = {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: title,
            description: `Diagnostic system analysis for ${entityKey}: ${diagnosticConcept}.`,
            about: [entityKey, diagnosticConcept],
            mainEntity: entityKey,
            genre: 'Diagnostic System Analysis',
            keywords: [
                'AI visibility diagnostics',
                'citation state analysis',
                'retrieval behavior forensics',
                diagnosticConcept,
            ],
            isPartOf: { '@id': 'https://aivis.biz/#website' },
            mainEntityOfPage: {
                '@type': 'WebPage',
                '@id': `https://aivis.biz/generated/${jobId}/${slug}.html`,
            },
            author: { '@id': 'https://aivis.biz/#organization' },
            publisher: { '@id': 'https://aivis.biz/#organization' },
        };

        await pool.query(
            `INSERT INTO page_schema_bindings (job_id, page_build_id, schema_payload, entity_mentions)
             VALUES ($1, $2, $3::jsonb, $4::jsonb)
             ON CONFLICT (page_build_id) DO UPDATE
             SET schema_payload = EXCLUDED.schema_payload,
                 entity_mentions = EXCLUDED.entity_mentions`,
            [jobId, String(page.id), JSON.stringify(schema), JSON.stringify([entityKey, diagnosticConcept])],
        );
    }

    await appendEvent(jobId, 'SCHEMA_BINDING', EVENT_TYPES.SCHEMA_BOUND, { count: pages.rows.length }, { schema_count: pages.rows.length });
    await transitionState(jobId, 'SCHEMA_BINDING', 'GRAPH_LINKING');
}

export async function runGraphStage(jobId: string): Promise<void> {
    const pool = getPool();
    const job = await pool.query(`SELECT state FROM analyze_jobs WHERE id = $1`, [jobId]);
    if (!job.rows.length) throw new Error('Analyze job not found');
    if (String(job.rows[0].state) !== 'GRAPH_LINKING') return;

    const pages = await pool.query(
        `SELECT id, slug, internal_links FROM page_builds WHERE job_id = $1 ORDER BY created_at ASC`,
        [jobId],
    );

    const edges = derivePageGraphEdges(
        pages.rows.map((row) => ({
            id: String(row.id),
            slug: String(row.slug || ''),
            internalLinks: Array.isArray(row.internal_links) ? row.internal_links.map(String) : [],
        })),
    );

    if (edges.length === 0) {
        for (let idx = 1; idx < pages.rows.length; idx += 1) {
            edges.push({
                fromPageBuildId: String(pages.rows[idx - 1].id),
                toPageBuildId: String(pages.rows[idx].id),
                reason: 'shared_topic_cluster',
            });
        }
    }

    for (const edge of edges) {
        await pool.query(
            `INSERT INTO page_link_graph (job_id, from_page_build_id, to_page_build_id, reason)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (job_id, from_page_build_id, to_page_build_id, reason) DO NOTHING`,
            [jobId, edge.fromPageBuildId, edge.toPageBuildId, edge.reason],
        );
    }

    await appendEvent(jobId, 'GRAPH_LINKING', EVENT_TYPES.GRAPH_LINKED, { count: edges.length }, { link_count: edges.length });
    await transitionState(jobId, 'GRAPH_LINKING', 'READY');
    await appendEvent(jobId, 'READY', EVENT_TYPES.READY_REACHED, { stages: PIPELINE.length }, { ready: true });
    await pool.query(`UPDATE analyze_jobs SET completed_at = NOW(), updated_at = NOW() WHERE id = $1`, [jobId]);
}

export async function runStageCommand(jobId: string, command: AnalyzeStageCommand): Promise<void> {
    const expectedState = COMMAND_TO_STATE[command];
    const state = await getJobState(jobId);
    if (state !== expectedState) {
        throw new Error(`Stage command '${command}' expects state '${expectedState}', got '${state}'`);
    }

    if (command === 'scan') return runScanStage(jobId);
    if (command === 'entities') return runEntitiesStage(jobId);
    if (command === 'gaps') return runGapsStage(jobId);
    if (command === 'pagespec') return runPageSpecStage(jobId);
    if (command === 'compile') return runCompileStage(jobId);
    if (command === 'schema') return runSchemaStage(jobId);
    return runGraphStage(jobId);
}

export async function createAnalyzeCompilerJob(args: {
    userId: string;
    workspaceId?: string | null;
    payload: AnalyzeCompilerRequest;
}): Promise<{ jobId: string; queued: boolean }> {
    const pool = getPool();
    const sourceInput = String(args.payload.input || '').trim();
    if (!sourceInput) throw new Error('input is required');

    const sourceType = normalizeInputSource(sourceInput, args.payload.source);
    const mode = normalizeMode(args.payload.mode);
    const depth = normalizeDepth(args.payload.depth);
    const hash = requestHash({ sourceType, sourceInput, mode, depth });

    if (args.payload.idempotencyKey) {
        const existing = await pool.query(
            `SELECT id FROM analyze_jobs WHERE user_id = $1 AND idempotency_key = $2 ORDER BY created_at DESC LIMIT 1`,
            [args.userId, args.payload.idempotencyKey],
        );
        if (existing.rows.length) {
            return { jobId: String(existing.rows[0].id), queued: false };
        }
    }

    const created = await pool.query(
        `INSERT INTO analyze_jobs (
      user_id, workspace_id, source_type, source_input, mode, depth, state, idempotency_key, request_hash, current_stage_started_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 'SCAN_INIT', $7, $8, NOW()) RETURNING id`,
        [args.userId, args.workspaceId || null, sourceType, sourceInput, mode, depth, args.payload.idempotencyKey || null, hash],
    );

    const jobId = String(created.rows[0].id);
    await appendEvent(jobId, 'SCAN_INIT', EVENT_TYPES.SCAN_CREATED, { sourceType, mode, depth }, { source_input: sourceInput });
    return { jobId, queued: true };
}

export async function runAnalyzeCompilerPipeline(jobId: string): Promise<void> {
    let current = await getJobState(jobId);
    if (current === 'SCAN_INIT') await runScanStage(jobId);
    current = await getJobState(jobId);
    if (current === 'ENTITY_MAPPING') await runEntitiesStage(jobId);
    current = await getJobState(jobId);
    if (current === 'VISIBILITY_GAP_ANALYSIS') await runGapsStage(jobId);
    current = await getJobState(jobId);
    if (current === 'PAGE_SPEC_GENERATION') await runPageSpecStage(jobId);
    current = await getJobState(jobId);
    if (current === 'CONTENT_COMPILATION') await runCompileStage(jobId);
    current = await getJobState(jobId);
    if (current === 'SCHEMA_BINDING') await runSchemaStage(jobId);
    current = await getJobState(jobId);
    if (current === 'GRAPH_LINKING') await runGraphStage(jobId);
}

export async function failAnalyzeCompilerJob(jobId: string, reason: string): Promise<void> {
    const pool = getPool();
    await pool.query(
        `UPDATE analyze_jobs SET state = 'FAILED', failure_reason = $2, updated_at = NOW() WHERE id = $1`,
        [jobId, reason],
    );
    await appendEvent(jobId, 'FAILED', EVENT_TYPES.STAGE_FAILED, { reason }, { failed: true, reason });
}

export async function getAnalyzeCompilerJob(jobId: string): Promise<Record<string, unknown> | null> {
    const pool = getPool();
    const job = await pool.query(
        `SELECT id, source_type, source_input, mode, depth, state, attempt_count, failure_reason, created_at, updated_at, completed_at
     FROM analyze_jobs WHERE id = $1`,
        [jobId],
    );
    if (!job.rows.length) return null;

    const [events, specs, pages, links, artifacts, entities, gaps] = await Promise.all([
        pool.query(`SELECT sequence, stage, event_type, payload, state_delta, parent_hash, event_hash, created_at FROM analyze_job_events WHERE job_id = $1 ORDER BY sequence ASC LIMIT 300`, [jobId]),
        pool.query(`SELECT id, entity_key, intent, title, slug, priority, schema_type FROM page_specs WHERE job_id = $1 ORDER BY priority DESC`, [jobId]),
        pool.query(`SELECT id, page_spec_id, title, slug, sections, claims, internal_links, updated_at FROM page_builds WHERE job_id = $1 ORDER BY created_at ASC`, [jobId]),
        pool.query(`SELECT from_page_build_id, to_page_build_id, reason FROM page_link_graph WHERE job_id = $1 ORDER BY created_at ASC`, [jobId]),
        pool.query(`SELECT page_build_id, format, artifact_path, is_indexable, published_at FROM publish_artifacts WHERE job_id = $1 ORDER BY created_at ASC`, [jobId]),
        pool.query(`SELECT entity_key, name, entity_type, confidence, metadata FROM entity_nodes WHERE job_id = $1 ORDER BY created_at ASC`, [jobId]),
        pool.query(`SELECT entity_key, status, opportunity_score, citation_presence, metadata FROM entity_gap_models WHERE job_id = $1 ORDER BY created_at ASC`, [jobId]),
    ]);

    return {
        ...job.rows[0],
        events: events.rows,
        page_specs: specs.rows,
        pages: pages.rows,
        links: links.rows,
        artifacts: artifacts.rows,
        entities: entities.rows,
        gaps: gaps.rows,
    };
}

export async function getAnalyzeCompilerJobScoped(args: {
    jobId: string;
    userId: string;
    workspaceId?: string | null;
}): Promise<Record<string, unknown> | null> {
    const pool = getPool();
    const workspaceId = String(args.workspaceId || '').trim();
    const params: unknown[] = [args.jobId, args.userId];
    const workspacePredicate = workspaceId ? ` AND COALESCE(workspace_id::text, '') = $3` : '';
    if (workspaceId) params.push(workspaceId);

    const job = await pool.query(
        `SELECT id, source_type, source_input, mode, depth, state, attempt_count, failure_reason, created_at, updated_at, completed_at
           FROM analyze_jobs
          WHERE id = $1 AND user_id = $2${workspacePredicate}`,
        params,
    );

    if (!job.rows.length) return null;

    const [events, specs, pages, links, artifacts, entities, gaps] = await Promise.all([
        pool.query(`SELECT sequence, stage, event_type, payload, state_delta, parent_hash, event_hash, created_at FROM analyze_job_events WHERE job_id = $1 ORDER BY sequence ASC LIMIT 300`, [args.jobId]),
        pool.query(`SELECT id, entity_key, intent, title, slug, priority, schema_type FROM page_specs WHERE job_id = $1 ORDER BY priority DESC`, [args.jobId]),
        pool.query(`SELECT id, page_spec_id, title, slug, sections, claims, internal_links, updated_at FROM page_builds WHERE job_id = $1 ORDER BY created_at ASC`, [args.jobId]),
        pool.query(`SELECT from_page_build_id, to_page_build_id, reason FROM page_link_graph WHERE job_id = $1 ORDER BY created_at ASC`, [args.jobId]),
        pool.query(`SELECT page_build_id, format, artifact_path, is_indexable, published_at FROM publish_artifacts WHERE job_id = $1 ORDER BY created_at ASC`, [args.jobId]),
        pool.query(`SELECT entity_key, name, entity_type, confidence, metadata FROM entity_nodes WHERE job_id = $1 ORDER BY created_at ASC`, [args.jobId]),
        pool.query(`SELECT entity_key, status, opportunity_score, citation_presence, metadata FROM entity_gap_models WHERE job_id = $1 ORDER BY created_at ASC`, [args.jobId]),
    ]);

    return {
        ...job.rows[0],
        events: events.rows,
        page_specs: specs.rows,
        pages: pages.rows,
        links: links.rows,
        artifacts: artifacts.rows,
        entities: entities.rows,
        gaps: gaps.rows,
    };
}

export async function publishAnalyzeCompilerJob(jobId: string): Promise<void> {
    const pool = getPool();
    const pages = await pool.query(
        `SELECT id, slug FROM page_builds WHERE job_id = $1`,
        [jobId],
    );

    for (const page of pages.rows) {
        const pageId = String(page.id);
        const slug = String(page.slug);
        const formats: Array<'html' | 'markdown' | 'jsonld' | 'api'> = ['html', 'markdown', 'jsonld', 'api'];

        for (const format of formats) {
            const artifactPath = `/generated/${jobId}/${slug}.${format === 'jsonld' ? 'json' : format}`;
            const artifactHash = createHash('sha256').update(`${jobId}:${pageId}:${format}:${artifactPath}`).digest('hex');
            await pool.query(
                `INSERT INTO publish_artifacts (job_id, page_build_id, format, artifact_path, artifact_hash, is_indexable, published_at)
         VALUES ($1,$2,$3,$4,$5,true,NOW())
         ON CONFLICT (page_build_id, format) DO UPDATE
         SET artifact_path = EXCLUDED.artifact_path,
             artifact_hash = EXCLUDED.artifact_hash,
             published_at = EXCLUDED.published_at`,
                [jobId, pageId, format, artifactPath, artifactHash],
            );
        }
    }

    await pool.query(
        `UPDATE analyze_jobs SET state = 'PUBLISHED', updated_at = NOW() WHERE id = $1 AND state IN ('READY', 'PUBLISHED')`,
        [jobId],
    );
    await appendEvent(jobId, 'PUBLISHED', EVENT_TYPES.PAGE_PUBLISHED, { pageCount: pages.rows.length }, { published: true });
}

export async function publishAnalyzeCompilerJobScoped(args: {
    jobId: string;
    userId: string;
    workspaceId?: string | null;
}): Promise<boolean> {
    const pool = getPool();
    const workspaceId = String(args.workspaceId || '').trim();
    const params: unknown[] = [args.jobId, args.userId];
    const workspacePredicate = workspaceId ? ` AND COALESCE(workspace_id::text, '') = $3` : '';
    if (workspaceId) params.push(workspaceId);

    const owned = await pool.query(
        `SELECT id FROM analyze_jobs WHERE id = $1 AND user_id = $2${workspacePredicate} LIMIT 1`,
        params,
    );
    if (!owned.rows.length) return false;

    await publishAnalyzeCompilerJob(args.jobId);
    return true;
}

export async function rescanAnalyzeCompilerJob(jobId: string): Promise<Record<string, unknown>> {
    const pool = getPool();
    const pages = await pool.query(`SELECT id FROM page_builds WHERE job_id = $1`, [jobId]);
    const pageCount = pages.rows.length;

    // FABRICATION REMOVED: pre_visibility and post_visibility are no longer invented.
    // The Content Intelligence Engine does not measure AI citation presence —
    // use /api/audit/citation for evidence-backed citation measurement.
    // We report only what we can verify: whether pages were compiled.
    const result = {
        pre_visibility: null as number | null,
        post_visibility: null as number | null,
        delta: null as number | null,
        pages_compiled: pageCount,
        ai_answer_presence: false,
        // Explicit: this engine cannot measure visibility changes.
        measurement_available: false,
        measurement_note: 'Content Intelligence Engine does not measure AI citation presence. Use /api/audit/citation for evidence-backed measurement.',
    };

    await pool.query(
        `INSERT INTO analyze_rescan_results (job_id, pre_visibility, post_visibility, delta, citations_found, ai_answer_presence)
     VALUES ($1, $2, $3, $4, $5, $6)`,
        [jobId, null, null, null, 0, false],
    );

    await appendEvent(jobId, 'READY', EVENT_TYPES.RESCAN_COMPLETED, {
        pages_compiled: pageCount,
        measurement_available: false,
    }, {
        visibility_delta: null,
    });

    return result;
}

export async function rescanAnalyzeCompilerJobScoped(args: {
    jobId: string;
    userId: string;
    workspaceId?: string | null;
}): Promise<Record<string, unknown> | null> {
    const pool = getPool();
    const workspaceId = String(args.workspaceId || '').trim();
    const params: unknown[] = [args.jobId, args.userId];
    const workspacePredicate = workspaceId ? ` AND COALESCE(workspace_id::text, '') = $3` : '';
    if (workspaceId) params.push(workspaceId);

    const owned = await pool.query(
        `SELECT id FROM analyze_jobs WHERE id = $1 AND user_id = $2${workspacePredicate} LIMIT 1`,
        params,
    );
    if (!owned.rows.length) return null;

    return rescanAnalyzeCompilerJob(args.jobId);
}
