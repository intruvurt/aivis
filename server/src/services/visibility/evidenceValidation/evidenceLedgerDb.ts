import { tenantQuery, withDatabaseGuard, isDatabaseAvailable } from '../../postgresql.js';
import type { FindingRecord, EvidenceItem } from './types.js';
import MerkleTree from './merkle.js';
import { computeEvidenceHash, makeEvidenceIdFromHash } from './evidenceUtils.js';

let initialized = false;

async function ensureTables(): Promise<void> {
    if (!isDatabaseAvailable()) return;
    if (initialized) return;
    await withDatabaseGuard(async () => {
        // Run minimal, idempotent CREATE TABLEs to ensure the tables exist for the ledger
        await tenantQuery(`
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
    `);
        await tenantQuery(`
      CREATE TABLE IF NOT EXISTS audit_validation_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        scanner_version TEXT,
        parser_version TEXT,
        rule_set TEXT,
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ
      )
    `);

        await tenantQuery(`
      CREATE TABLE IF NOT EXISTS audit_findings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        category TEXT,
        severity TEXT,
        status TEXT,
        confidence NUMERIC,
        evidence_count INTEGER,
        metadata JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

        await tenantQuery(`
      CREATE TABLE IF NOT EXISTS audit_evidence_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        finding_id UUID REFERENCES audit_findings(id) ON DELETE CASCADE,
        audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        finding_type TEXT,
        source_type TEXT NOT NULL,
        target_url TEXT,
        collector TEXT NOT NULL,
        collector_version TEXT,
        selector TEXT,
        evidence_hash TEXT NOT NULL,
        result JSONB NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    });
    initialized = true;
}


export async function recordEvent(opts: {
    findingId?: string | null;
    auditId?: string | null;
    findingType?: string | null;
    collector: string;
    evidence: EvidenceItem;
}) {
    if (!isDatabaseAvailable()) throw new Error('Database unavailable');
    await ensureTables();
    const h = opts.evidence.hash ?? computeEvidenceHash(opts.evidence);
    // ensure evidence has id and hash
    if (!opts.evidence.hash) {
        opts.evidence.hash = h;
        opts.evidence.id = makeEvidenceIdFromHash(h);
    }

    function extractEvidenceUrl(result: unknown, fallback?: string | null): string | null {
        if (!result || typeof result !== 'object') return fallback ?? null;
        const value = (result as Record<string, unknown>).url;
        return typeof value === 'string' ? value : fallback ?? null;
    }

    const targetUrl = extractEvidenceUrl(opts.evidence.result, opts.evidence.targetUrl ?? null);
    const vals = [
        opts.findingId ?? null,
        opts.auditId ?? null,
        opts.findingType ?? null,
        opts.evidence.source,
        targetUrl,
        opts.collector,
        opts.evidence.collectorVersion ?? null,
        opts.evidence.selector ?? null,
        h,
        opts.evidence.result ?? {},
    ];

    const q = `
  INSERT INTO audit_evidence_events (finding_id, audit_id, finding_type, source_type, target_url, collector, collector_version, selector, evidence_hash, result)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
  RETURNING id, created_at
  `;
    const res = await withDatabaseGuard(() => tenantQuery(q, vals));
    return res.rows[0];
}

export async function recordFinding(rec: FindingRecord, opts?: { auditId?: string | null }) {
    if (!isDatabaseAvailable()) throw new Error('Database unavailable');
    await ensureTables();
    const q = `
    INSERT INTO audit_findings (audit_id, category, severity, status, confidence, evidence_count, metadata)
    VALUES ($1,$2,$3,$4,$5,$6,$7)
    RETURNING id, created_at
  `;
    const evidenceHashes = (rec.evidence || []).map((e: any) => e.hash ?? null);
    // include structured decision, ruleId, and evidenceIds in metadata for conflict findings
    const metadata = {
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt ?? null,
        evidence_hashes: evidenceHashes,
        reason: rec.reason ?? null,
        ruleId: rec.ruleId ?? null,
        decision: rec.decision ?? null,
        evidenceIds: rec.evidenceIds ?? null,
    };

    const vals = [
        opts?.auditId ?? null,
        rec.key,
        rec.severity ?? null,
        rec.status,
        rec.confidence ?? null,
        (rec.evidence || []).length,
        JSON.stringify(metadata),
    ];
    const res = await withDatabaseGuard(() => tenantQuery(q, vals));
    const findingId = res.rows[0]?.id ? String((res.rows[0] as any).id) : null;

    // Insert associated evidence events
    for (const e of rec.evidence || []) {
        try {
            await recordEvent({ findingId, auditId: opts?.auditId ?? null, findingType: rec.key, collector: 'evidenceLedgerDb', evidence: e });
        } catch (err) {
            console.warn('[EvidenceLedgerDb] Failed to record evidence event', (err as Error).message);
        }
    }
    return { id: findingId };
}

export async function listFindings(limit = 50) {
    if (!isDatabaseAvailable()) throw new Error('Database unavailable');
    await ensureTables();
    const q = `SELECT id, audit_id, category, severity, status, confidence, evidence_count, metadata, created_at FROM audit_findings ORDER BY created_at DESC LIMIT $1`;
    const res = await withDatabaseGuard(() => tenantQuery(q, [limit]));
    return res.rows;
}

export async function clearStore() {
    if (!isDatabaseAvailable()) throw new Error('Database unavailable');
    await ensureTables();
    await withDatabaseGuard(() => tenantQuery('DELETE FROM audit_evidence_events'));
    await withDatabaseGuard(() => tenantQuery('DELETE FROM audit_findings'));
}

export default { recordEvent, recordFinding, listFindings, clearStore };

export async function commitMerkleRun(validationRunId: string | null, auditId: string | null, findings: Array<{ id: string; finding: string; evidence: any; timestamp: string; version: string }>) {
    if (!isDatabaseAvailable()) throw new Error('Database unavailable');
    await ensureTables();
    // build merkle tree
    const tree = new MerkleTree();
    for (const f of findings) {
        tree.addLeaf({ id: f.id, finding: f.finding, evidence: f.evidence, timestamp: f.timestamp, version: f.version });
    }
    const merkleRoot = tree.build();

    // update validation run with merkle root
    if (validationRunId) {
        await withDatabaseGuard(() => tenantQuery('UPDATE audit_validation_runs SET merkle_root = $1 WHERE id = $2', [merkleRoot, validationRunId]));
    }

    // persist leaves
    for (let i = 0; i < tree.leaves.length; i++) {
        const leaf = tree.leaves[i];
        const q = `
      INSERT INTO audit_merkle_leaves (audit_id, validation_run_id, finding_id, leaf_index, leaf_hash, leaf_payload)
      VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT DO NOTHING
    `;
        const payload = { id: leaf.id, finding: leaf.finding, evidence: leaf.evidence, timestamp: leaf.timestamp, version: leaf.version };
        try {
            await withDatabaseGuard(() => tenantQuery(q, [auditId ?? null, validationRunId ?? null, leaf.id, i, leaf.hash, payload]));
        } catch (err) {
            console.warn('[EvidenceLedgerDb] Failed to persist merkle leaf', (err as Error).message);
        }
    }

    return { merkleRoot };
}
