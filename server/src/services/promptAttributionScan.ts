/**
 * Runs attribution checks for one committed scan, after its ledger rows exist.
 *
 * Only prompts explicitly bound to the scan's audited brand are checked, and only
 * committed scans with a provable owner. Nothing is backfilled, and failures never
 * reach the scan pipeline: they are counted and returned.
 *
 * Brand profile for this first slice: the audited brand, identified by its registered
 * domain (scan_runs.domain) and its input brand name. Other known brands are not yet
 * registered, so misattribution cannot be established from the deterministic matcher.
 */
import { getPool } from './postgresql.js';
import { isCommittedScanStatus } from './crewEvidenceAccess.js';
import { runAndRecordPromptAttribution } from './attributionCheckRunner.js';
import type { BrandProfile } from './brandEntityMatcher.js';
import type { ModelCaller } from './attributionModelCheck.js';
import { meteredModelCaller } from './attributionModelCredits.js';

export interface PromptAttributionScanSummary {
  scanId: string;
  checked: number;
  failed: number;
  skippedReason: string | null;
}

export async function runPromptAttributionForScan(
  scanId: string,
  model: string,
  call: ModelCaller,
): Promise<PromptAttributionScanSummary> {
  const pool = getPool();
  const summary: PromptAttributionScanSummary = { scanId, checked: 0, failed: 0, skippedReason: null };

  const scanRes = await pool.query(
    `SELECT sr.id, sr.status, sr.domain, sr.input_brand, a.user_id
       FROM scan_runs sr
       LEFT JOIN audits a ON a.id = sr.audit_id
      WHERE sr.id = $1`,
    [scanId],
  );
  const scan = scanRes.rows[0] as
    | { id: string; status: string; domain: string | null; input_brand: string | null; user_id: string | null }
    | undefined;
  if (!scan) return { ...summary, skippedReason: 'scan_not_found' };
  if (!scan.user_id) return { ...summary, skippedReason: 'scan_has_no_owner' };
  if (!isCommittedScanStatus(scan.status)) return { ...summary, skippedReason: 'scan_not_committed' };
  const domain = String(scan.domain || '').trim().toLowerCase();
  if (!domain) return { ...summary, skippedReason: 'scan_has_no_domain' };

  const metered = meteredModelCaller(String(scan.user_id), scanId, call);

  const profile: BrandProfile = {
    brandId: domain,
    names: scan.input_brand ? [String(scan.input_brand)] : [],
    aliases: [],
    domains: [domain],
    products: [],
  };

  const queriesRes = await pool.query(
    `SELECT id, brand_id FROM scan_queries WHERE scan_id = $1 AND brand_id IS NOT NULL`,
    [scanId],
  );
  const bound = (queriesRes.rows as Array<{ id: string; brand_id: string }>).filter((q) => q.brand_id === domain);
  if (!bound.length) return { ...summary, skippedReason: 'no_bound_prompts' };

  for (const q of bound) {
    const rowsRes = await pool.query(
      `SELECT DISTINCT raw_evidence FROM citation_ledger WHERE scan_id = $1 AND query_id = $2`,
      [scanId, q.id],
    );
    for (const row of rowsRes.rows as Array<{ raw_evidence: string }>) {
      const response = String(row.raw_evidence || '');
      if (!response) continue;
      try {
        await runAndRecordPromptAttribution({
          userId: String(scan.user_id),
          scanQueryId: q.id,
          brandId: domain,
          response,
          profiles: [profile],
          model,
          call: metered,
        });
        summary.checked += 1;
      } catch {
        summary.failed += 1;
      }
    }
  }
  return summary;
}
