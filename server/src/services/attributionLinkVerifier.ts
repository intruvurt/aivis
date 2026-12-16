/**
 * Verifies prompt-to-brand attribution links against the database.
 *
 * A link is accepted only when every fact it claims is proven:
 *   - the scan query exists and belongs to the scan the link names
 *   - that scan belongs to the audit the link names
 *   - the audit is owned by the tenant the link names (fail closed when unowned)
 *   - the scan has committed its citation_ledger rows
 *
 * Anything unproven is rejected, so resolveAttribution() sees only verified links.
 * Historical records with no reliable prompt identity are never backfilled.
 *
 * Known limit: brandId is checked for presence only. scan_queries has no brand column,
 * so the database cannot yet prove which brand a prompt was about.
 */
import type { PromptAttributionLink } from '@aivis/shared-types/types/brandAuthorityEvidence';
import { getPool } from './postgresql.js';
import { isCommittedScanStatus } from './crewEvidenceAccess.js';

export interface VerifiedLinkResult {
  accepted: PromptAttributionLink[];
  rejected: Array<{ link: PromptAttributionLink; reason: string }>;
}

interface ProvenRow {
  scan_query_id: string;
  scan_id: string;
  audit_id: string | null;
  user_id: string | null;
  scan_status: string;
}

export async function verifyPromptAttributionLinks(
  links: PromptAttributionLink[],
  expectedTenantId: string,
): Promise<VerifiedLinkResult> {
  const accepted: PromptAttributionLink[] = [];
  const rejected: VerifiedLinkResult['rejected'] = [];
  if (!links.length) return { accepted, rejected };

  const queryIds = [...new Set(links.map((l) => l.scanQueryId))];
  const res = await getPool().query(
    `SELECT sq.id AS scan_query_id,
            sr.id AS scan_id,
            sr.audit_id,
            a.user_id,
            sr.status AS scan_status
       FROM scan_queries sq
       JOIN scan_runs sr ON sr.id = sq.scan_id
       LEFT JOIN audits a ON a.id = sr.audit_id
      WHERE sq.id = ANY($1::uuid[])`,
    [queryIds],
  );
  const byQuery = new Map<string, ProvenRow>();
  for (const row of res.rows as ProvenRow[]) byQuery.set(String(row.scan_query_id), row);

  for (const link of links) {
    const proven = byQuery.get(link.scanQueryId);
    if (!proven) {
      rejected.push({ link, reason: 'scan_query_not_found' });
    } else if (!proven.audit_id) {
      rejected.push({ link, reason: 'scan_has_no_audit' });
    } else if (String(proven.audit_id) !== link.auditId) {
      rejected.push({ link, reason: 'audit_mismatch' });
    } else if (!proven.user_id || String(proven.user_id) !== expectedTenantId || link.tenantId !== expectedTenantId) {
      rejected.push({ link, reason: 'tenant_mismatch_or_unowned' });
    } else if (!isCommittedScanStatus(proven.scan_status)) {
      rejected.push({ link, reason: 'scan_not_committed' });
    } else if (!link.brandId) {
      rejected.push({ link, reason: 'brand_missing' });
    } else {
      accepted.push(link);
    }
  }
  return { accepted, rejected };
}
