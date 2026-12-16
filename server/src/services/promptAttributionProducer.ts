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
  method: string;
  modelVersion: string;
  rawResponse: string;
  reason: string;
}

/**
 * Record one automatic attribution check. Refused unless the prompt is bound to this brand
 * and the scan is committed. The row is never updated afterwards.
 */
export async function recordAttributionCheck(userId: string, input: AttributionCheckInput): Promise<number> {
  if (!input.evidenceHash) throw new PromptAttributionError('Evidence hash is required.');
  if (!input.method || !input.modelVersion) throw new PromptAttributionError('Method and model version are required.');
  const ctx = await loadQueryContext(userId, input.scanQueryId);
  if (!ctx.audit_id || !ctx.user_id) throw new PromptAttributionError('Scan has no provable owner.');
  if (!isCommittedScanStatus(ctx.scan_status)) throw new PromptAttributionError('Scan has not committed yet.');
  if (ctx.brand_id !== input.brandId) throw new PromptAttributionError('Prompt is not bound to this brand.');

  const res = await getPool().query(
    `INSERT INTO prompt_attribution_checks
       (scan_query_id, audit_id, tenant_id, brand_id, attribution_status, evidence_hash,
        method, model_version, raw_response, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (scan_query_id, brand_id, evidence_hash) DO NOTHING
     RETURNING id`,
    [
      input.scanQueryId, ctx.audit_id, userId, input.brandId, input.attributionStatus, input.evidenceHash,
      input.method, input.modelVersion, input.rawResponse, input.reason,
    ],
  );
  return Number(res.rows[0]?.id ?? 0);
}

/**
 * Manual review. Allowed only on an automatic result that was unresolved (ambiguous).
 * Never overwrites the automated row; the reviewer's verdict is appended as an override.
 */
export async function recordManualOverride(
  userId: string,
  checkId: number,
  state: 'verified' | 'misattributed' | 'unresolved',
  note: string,
): Promise<void> {
  const res = await getPool().query(
    `SELECT id, attribution_status FROM prompt_attribution_checks WHERE id = $1 AND tenant_id = $2`,
    [checkId, userId],
  );
  const row = res.rows[0] as { id: number; attribution_status: string } | undefined;
  if (!row) throw new PromptAttributionError('Attribution check not available to this account.');
  if (row.attribution_status !== 'unresolved') {
    throw new PromptAttributionError('Only ambiguous automatic results can be reviewed manually.');
  }
  await getPool().query(
    `INSERT INTO prompt_attribution_overrides (check_id, reviewer_user_id, state, note)
     VALUES ($1, $2, $3, $4)`,
    [checkId, userId, state, String(note || '').slice(0, 1000)],
  );
}

/**
 * Effective links for one audit owned by userId. The latest manual override wins over the
 * automated result, and the automated result stays in the table.
 */
export async function loadPromptAttributionLinks(userId: string, auditId: string): Promise<PromptAttributionLink[]> {
  const res = await getPool().query(
    `SELECT pac.id, pac.scan_query_id, pac.audit_id, pac.tenant_id, pac.brand_id,
            pac.evidence_hash,
            COALESCE(
              (SELECT o.state FROM prompt_attribution_overrides o
                WHERE o.check_id = pac.id ORDER BY o.id DESC LIMIT 1),
              pac.attribution_status
            ) AS effective_status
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
    attributionStatus: r.effective_status,
    evidenceHash: String(r.evidence_hash),
  }));
}
