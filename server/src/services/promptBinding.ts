/**
 * Explicit, owner-confirmed prompt-to-brand binding.
 *
 * A binding is made only when the tenant names the brand for one of its own prompts,
 * and the brand must be the audited domain of that prompt's scan. Nothing is inferred
 * from prompt text or names, and nothing is backfilled for historical scans.
 */
import { getPool } from './postgresql.js';
import { bindPromptToBrand, PromptAttributionError } from './promptAttributionProducer.js';

export interface PromptRow {
  scan_query_id: string;
  scan_id: string;
  query: string;
  brand_id: string | null;
  scan_domain: string | null;
}

export async function listScanPrompts(userId: string, scanId: string): Promise<PromptRow[]> {
  const res = await getPool().query(
    `SELECT sq.id AS scan_query_id, sq.scan_id, sq.query, sq.brand_id, sr.domain AS scan_domain
       FROM scan_queries sq
       JOIN scan_runs sr ON sr.id = sq.scan_id
       JOIN audits a ON a.id = sr.audit_id
      WHERE sq.scan_id = $1 AND a.user_id = $2
      ORDER BY sq.priority DESC, sq.created_at ASC`,
    [scanId, userId],
  );
  return res.rows as PromptRow[];
}

/** Binds one of the caller's prompts to the scan's audited domain. Refuses any other brand. */
export async function bindPromptForOwner(userId: string, scanQueryId: string, brandId: string): Promise<void> {
  const brand = String(brandId || '').trim().toLowerCase();
  if (!brand) throw new PromptAttributionError('Brand is required.');

  const res = await getPool().query(
    `SELECT sr.domain
       FROM scan_queries sq
       JOIN scan_runs sr ON sr.id = sq.scan_id
       JOIN audits a ON a.id = sr.audit_id
      WHERE sq.id = $1 AND a.user_id = $2`,
    [scanQueryId, userId],
  );
  const domain = String(res.rows[0]?.domain || '').trim().toLowerCase();
  if (!domain) throw new PromptAttributionError('Prompt not available to this account.');
  if (brand !== domain) {
    throw new PromptAttributionError('Brand must be the audited domain of this scan.');
  }
  await bindPromptToBrand(userId, scanQueryId, domain);
}

export interface ScanSummaryRow {
  scan_id: string;
  domain: string;
  created_at: string;
}

/** The signed-in owner's committed scans that have a domain, newest first. */
export async function listOwnerScans(userId: string, limit = 20): Promise<ScanSummaryRow[]> {
  const res = await getPool().query(
    `SELECT sr.id AS scan_id, sr.domain, sr.created_at
       FROM scan_runs sr
       JOIN audits a ON a.id = sr.audit_id
      WHERE a.user_id = $1 AND sr.status = ANY($2::text[]) AND sr.domain IS NOT NULL
      ORDER BY sr.created_at DESC
      LIMIT $3`,
    [userId, ['complete', 'completed'], Math.min(Math.max(limit, 1), 50)],
  );
  return res.rows as ScanSummaryRow[];
}
