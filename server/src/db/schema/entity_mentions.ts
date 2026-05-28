export const entityMentionsTable = 'entity_mentions' as const;

export const entityMentionsColumns = [
  'id',
  'entity_id',
  'scan_id',
  'cite_ledger_id',
  'evidence_hash',
  'claim_text',
  'created_at',
] as const;

export type EntityMentionsColumn = (typeof entityMentionsColumns)[number];
