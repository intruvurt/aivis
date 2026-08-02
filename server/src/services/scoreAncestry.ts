import { createHash } from 'node:crypto';

export interface ScoreAncestry {
    audit_id: string;
    evidence_version: string;
    confidence_gate: 'PASS' | 'WARN' | 'FAIL';
    sources: string[];
    timestamp: string;
    created_at: string;
    calculation_version: string;
    model_version: string;
    pipeline_version: string;
    evidence_bundle_hash: string;
    source_snapshot_hash: string;
    score_ancestry_hash: string;
}

function toRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
}

function sortForHash(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sortForHash);
    if (!value || typeof value !== 'object') return value;
    return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
            acc[key] = sortForHash((value as Record<string, unknown>)[key]);
            return acc;
        }, {});
}

export function stableHash(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(sortForHash(value))).digest('hex');
}

export function buildScoreAncestry(normalized: Record<string, unknown>, fallbackTimestamp: string): ScoreAncestry | undefined {
    const auditId = String(normalized.audit_id ?? normalized.auditId ?? normalized.id ?? normalized.scan_id ?? '').trim();
    const signalProvenance = toRecord(normalized.signal_provenance);
    const extractionMethods = Array.isArray(signalProvenance.extraction_methods)
        ? signalProvenance.extraction_methods.map(toRecord)
        : [];
    const sources = [...new Set(extractionMethods.map((entry) => String(entry.source ?? '').trim()).filter(Boolean))];

    if (!auditId && sources.length === 0 && Object.keys(signalProvenance).length === 0) {
        return undefined;
    }

    const scoreCommit = toRecord(normalized.score_commit);
    const scoreCommitDecision = String(scoreCommit.decision ?? '').trim().toUpperCase();
    const preliminary = normalized.visibility_score_is_preliminary === true;
    const confidenceGate: ScoreAncestry['confidence_gate'] =
        scoreCommitDecision === 'PASS' || scoreCommitDecision === 'WARN' || scoreCommitDecision === 'FAIL'
            ? scoreCommitDecision
            : scoreCommit.allowed === false || preliminary
                ? 'WARN'
                : 'PASS';

    const timestamp = String(normalized.analyzed_at ?? normalized.timestamp ?? fallbackTimestamp);
    const evidenceVersion = String(normalized.evidence_version ?? signalProvenance.evidence_version ?? signalProvenance.version ?? 'v1').trim() || 'v1';
    const calculationVersion = String(normalized.calculation_version ?? normalized.score_engine_version ?? normalized.scoring_version ?? 'unknown').trim() || 'unknown';
    const modelVersion = String(normalized.model_version ?? normalized.ai_provider ?? normalized.model ?? 'unknown').trim() || 'unknown';
    const pipelineVersion = String(normalized.pipeline_version ?? normalized.prompt_version ?? normalized.audit_version ?? evidenceVersion).trim() || evidenceVersion;

    const evidenceBundleHash = String(normalized.evidence_bundle_hash || '').trim() || stableHash(
        normalized.evidence_manifest ?? normalized.evidence ?? toRecord(toRecord(normalized.artifact_summary).evidence),
    );
    const sourceSnapshotHash = String(normalized.source_snapshot_hash || '').trim() || stableHash({
        url: normalized.url ?? normalized.targetUrl ?? null,
        snapshot: normalized.snapshot ?? normalized.scrape ?? normalized.raw_capture ?? null,
        analyzed_at: normalized.analyzed_at ?? null,
    });
    const scoreAncestryHash = String(normalized.score_ancestry_hash || '').trim() || stableHash({
        audit_id: auditId || 'unknown',
        score: normalized.visibility_score ?? normalized.overall_score ?? normalized.overallScore ?? null,
        evidence_bundle_hash: evidenceBundleHash,
        source_snapshot_hash: sourceSnapshotHash,
        calculation_version: calculationVersion,
        model_version: modelVersion,
        pipeline_version: pipelineVersion,
        created_at: timestamp,
    });

    return {
        audit_id: auditId || 'unknown',
        evidence_version: evidenceVersion,
        confidence_gate: confidenceGate,
        sources,
        timestamp,
        created_at: timestamp,
        calculation_version: calculationVersion,
        model_version: modelVersion,
        pipeline_version: pipelineVersion,
        evidence_bundle_hash: evidenceBundleHash,
        source_snapshot_hash: sourceSnapshotHash,
        score_ancestry_hash: scoreAncestryHash,
    };
}