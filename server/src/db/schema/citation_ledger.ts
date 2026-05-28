export const citationLedgerTable = 'citation_ledger' as const;

export const citationLedgerColumns = [
  'id',
  'scan_id',
  'query_id',
  'source_id',
  'source_type',
  'position',
  'mentioned',
  'cited',
  'context',
  'sentiment',
  'confidence',
  'model',
  'raw_evidence',
  'extracted_signal',
  'evidence_hash',
  'ledger_hash',
  'created_at',
] as const;

export type CitationLedgerColumn = (typeof citationLedgerColumns)[number];
export type CitationLedgerSourceType = 'web' | 'pdf' | 'api' | 'social' | 'news';
export type CitationLedgerSentiment = 'positive' | 'neutral' | 'negative';
