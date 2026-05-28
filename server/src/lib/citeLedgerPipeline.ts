import { createHash } from 'crypto';

export type CiteLedgerSourceType = 'web' | 'pdf' | 'api' | 'social' | 'news';
export type CiteLedgerSentiment = 'positive' | 'neutral' | 'negative';

export interface CiteLedgerInsert {
  scan_id: string;
  query_id: string;
  source_id: string;
  source_type: CiteLedgerSourceType;
  position: number;
  mentioned: boolean;
  cited: boolean;
  context: string | null;
  sentiment: CiteLedgerSentiment | null;
  confidence: number;
  model: string;
  raw_evidence: string;
  extracted_signal: Record<string, unknown>;
  evidence_hash: string;
  ledger_hash: string;
}

export function computeEvidenceHash(rawEvidence: string): string {
  return createHash('sha256').update(rawEvidence, 'utf8').digest('hex');
}

export function computeLedgerHash(row: Omit<CiteLedgerInsert, 'ledger_hash'>): string {
  const canonical = JSON.stringify(row, Object.keys(row).sort());
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
