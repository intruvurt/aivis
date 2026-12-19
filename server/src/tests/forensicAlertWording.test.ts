import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query: vi.fn() }) }));

import {
  describeCitationRecordDelta,
  describeCitedSourceDelta,
  forensicAlertMessage,
  forensicAlertTitle,
} from '../services/forensicAlertService.js';

const INTERNAL = /cite_ledger|citation_ledger|->|_/;

describe('forensic alert wording shown to customers', () => {
  it('describes a cited-source change without table names', () => {
    const text = describeCitedSourceDelta(3, 1, [], ['a.com', 'b.com']);
    expect(text).toBe(
      'AI answers cited 3 sources in the previous audit and 1 source in this one. No new sources. No longer cited: a.com, b.com.'
    );
    expect(text).not.toMatch(/cite_ledger|citation_ledger|->/);
  });

  it('describes the record-count fallback without table names', () => {
    const text = describeCitationRecordDelta(15, 0);
    expect(text).toBe(
      'Citation records: 15 in the previous audit, 0 in this one. Which sites were cited is not recorded for this pair of audits.'
    );
    expect(text).not.toMatch(INTERNAL);
  });

  it('titles alerts in plain words', () => {
    expect(forensicAlertTitle('SCORE_DRIFT', 'WARNING')).toBe('Visibility score dropped');
    expect(forensicAlertTitle('CITATION_LOSS', 'CRITICAL')).toBe('Urgent: citation signals dropped');
    expect(forensicAlertTitle('SOMETHING_NEW', 'INFO')).toBe('Score change detected');
    for (const t of ['SCORE_DRIFT', 'SCHEMA_INVALIDATION', 'CITATION_LOSS']) {
      expect(forensicAlertTitle(t, 'CRITICAL')).not.toMatch(/_/);
    }
  });

  it('names the page the score belongs to', () => {
    expect(
      forensicAlertMessage(
        { module: 'Overall visibility', previous_score: 60, new_score: 44.4 },
        'https://www.example.com/pricing'
      )
    ).toBe('Overall visibility for example.com/pricing went from 60 to 44.4.');
    expect(
      forensicAlertMessage({ module: 'Structured data', previous_score: 12, new_score: 0 }, 'https://example.com/')
    ).toBe('Structured data for example.com went from 12 to 0.');
  });
});
