/**
 * Producer for prompt-to-brand attribution links.
 *
 * Writes happen only when all of these hold:
 *   - the scan query belongs to a scan whose audit is owned by the caller (fail closed)
 *   - the scan has committed its citation_ledger rows
 *   - the prompt is explicitly bound to the same brand (no inference, no backfill)
 *
 * Checks are append-only. Reads return link shapes that attributionLinkVerifier
 * still re-verifies before any finding uses them.
 */
import type { PromptAttributionLink } from '@aivis/shared-types/types/brandAuthorityEvidence';
import { getPool } from './postgresql.js';
import { isCommittedScanStatus } from './crewEvidenceAccess.js';

export class PromptAttributionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PromptAttributionError';
  }
}

interface QueryContext {
  scan_query_id: string;
  audit_id: string | null;
  user_id: string | null;
  scan_status: string;
  brand_id: string | null;
}

async function loadQueryContext(userId: string, scanQueryId: string): Promise<QueryContext> {
  const res = await getPool().query(
    `SELECT sq.id AS scan_query_id, sr.audit_id, a.user_id, sr.status AS scan_status, sq.brand_id
       FROM scan_queries sq
       JOIN scan_runs sr ON sr.id = sq.scan_id
       LEFT JOIN audits a ON a.id = sr.audit_id
      WHERE sq.id = $1
        AND a.user_id = $2`,
    [scanQueryId, userId],
  );
  const row = res.rows[0] as QueryContext | undefined;
  if (!row) throw new PromptAttributionError('Prompt not available to this account.');
  return row;
}

/** Explicitly bind a prompt to the brand it is about. Set once; a different brand is refused. */
export async function bindPromptToBrand(userId: string, scanQueryId: string, brandId: string): Promise<void> {
  const brand = String(brandId || '').trim();
  if (!brand) throw new PromptAttributionError('Brand is required.');
  const ctx = await loadQueryContext(userId, scanQueryId);
  if (ctx.brand_id && ctx.brand_id !== brand) {
    throw new PromptAttributionError('This prompt is already bound to a different brand.');
  }
  if (ctx.brand_id === brand) return;
  await getPool().query(
    `UPDATE scan_queries SET brand_id = $2 WHERE id = $1 AND brand_id IS NULL`,
    [scanQueryId, brand],
  );
}

export interface AttributionCheckInput {
  scanQueryId: string;
  brandId: string;
  attributionStatus: 'verified' | 'misattributed' | 'unresolved';
  evidenceHash: string;
}

/** Record one attribution check. Refused unless the prompt is bound to this brand and the scan is committed. */
export async function recordAttributionCheck(userId: string, input: AttributionCheckInput): Promise<void> {
  if (!input.evidenceHash) throw new PromptAttributionError('Evidence hash is required.');
  const ctx = await loadQueryContext(userId, input.scanQueryId);
  if (!ctx.audit_id || !ctx.user_id) throw new PromptAttributionError('Scan has no provable owner.');
  if (!isCommittedScanStatus(ctx.scan_status)) throw new PromptAttributionError('Scan has not committed yet.');
  if (ctx.brand_id !== input.brandId) throw new PromptAttributionError('Prompt is not bound to this brand.');

  await getPool().query(
    `INSERT INTO prompt_attribution_checks
       (scan_query_id, audit_id, tenant_id, brand_id, attribution_status, evidence_hash)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (scan_query_id, brand_id, evidence_hash) DO NOTHING`,
    [input.scanQueryId, ctx.audit_id, userId, input.brandId, input.attributionStatus, input.evidenceHash],
  );
}

/** Links for one audit owned by userId, shaped for resolveAttribution after verification. */
export async function loadPromptAttributionLinks(userId: string, auditId: string): Promise<PromptAttributionLink[]> {
  const res = await getPool().query(
    `SELECT pac.scan_query_id, pac.audit_id, pac.tenant_id, pac.brand_id,
            pac.attribution_status, pac.evidence_hash
       FROM prompt_attribution_checks pac
      WHERE pac.audit_id = $1 AND pac.tenant_id = $2
      ORDER BY pac.id ASC`,
    [auditId, userId],
  );
  return res.rows.map((r: any) => ({
    scanQueryId: String(r.scan_query_id),
    auditId: String(r.audit_id),
    brandId: String(r.brand_id),
    tenantId: String(r.tenant_id),
    attributionStatus: r.attribution_status,
    evidenceHash: String(r.evidence_hash),
  }));
}
