export const auditScoreCitationRefsTable = 'audit_score_citation_refs' as const;

export const auditScoreCitationRefsColumns = [
  'audit_id',
  'layer',
  'cite_hash',
  'cite_ledger_id',
  'evidence_hash',
  'created_at',
] as const;

export type AuditScoreCitationRefsColumn = (typeof auditScoreCitationRefsColumns)[number];
export type AuditScoreCitationRefsLayer = 'crawl' | 'semantic' | 'authority' | 'citation' | 'trust' | 'final';
