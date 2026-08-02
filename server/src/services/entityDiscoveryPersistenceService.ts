import { getPool } from './postgresql.js';

export type EntityDiscoveryRunInsert = {
    auditId: string;
    domain: string;
    entityName: string;
    entityType: string;
    industry: string;
    niche: string;
    audience: string[];
    serviceCategories: string[];
    confidenceScore: number;
    evidenceSources: Record<string, unknown>;
    schemaSignals: Record<string, unknown>;
    contentSignals: Record<string, unknown>;
    navigationSignals: Record<string, unknown>;
};

let schemaReady = false;

async function ensureEntityDiscoveryRunsTable(): Promise<void> {
    if (schemaReady) return;
    const pool = getPool();
    await pool.query(`
    CREATE TABLE IF NOT EXISTS entity_discovery_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      audit_id TEXT NOT NULL,
      domain TEXT NOT NULL,
      entity_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      industry TEXT,
      niche TEXT,
      audience TEXT[] NOT NULL DEFAULT '{}',
      service_categories TEXT[] NOT NULL DEFAULT '{}',
      confidence_score NUMERIC(5,2) NOT NULL DEFAULT 0,
      evidence_sources JSONB NOT NULL DEFAULT '{}'::jsonb,
      schema_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
      content_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
      navigation_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
    await pool.query(
        'CREATE INDEX IF NOT EXISTS idx_entity_discovery_runs_audit_id ON entity_discovery_runs(audit_id)',
    );
    await pool.query(
        'CREATE INDEX IF NOT EXISTS idx_entity_discovery_runs_domain_created ON entity_discovery_runs(domain, created_at DESC)',
    );
    schemaReady = true;
}

function clampConfidence(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(100, Number(value.toFixed(2))));
}

export async function persistEntityDiscoveryRun(input: EntityDiscoveryRunInsert): Promise<void> {
    await ensureEntityDiscoveryRunsTable();
    const pool = getPool();

    await pool.query(
        `INSERT INTO entity_discovery_runs (
      audit_id,
      domain,
      entity_name,
      entity_type,
      industry,
      niche,
      audience,
      service_categories,
      confidence_score,
      evidence_sources,
      schema_signals,
      content_signals,
      navigation_signals
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb
    )`,
        [
            input.auditId,
            input.domain,
            input.entityName,
            input.entityType,
            input.industry,
            input.niche,
            input.audience,
            input.serviceCategories,
            clampConfidence(input.confidenceScore),
            JSON.stringify(input.evidenceSources || {}),
            JSON.stringify(input.schemaSignals || {}),
            JSON.stringify(input.contentSignals || {}),
            JSON.stringify(input.navigationSignals || {}),
        ],
    );
}
