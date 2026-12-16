import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));
const runAndRecord = vi.fn(async () => ({ checkId: 1, outcome: {} }));
vi.mock('../services/attributionCheckRunner.js', () => ({ runAndRecordPromptAttribution: (...a: unknown[]) => runAndRecord(...a) }));

import { runPromptAttributionForScan } from '../services/promptAttributionScan.js';

const SCAN = 's0000000-0000-4000-8000-000000000001';
const USER = '11111111-1111-4111-8111-111111111111';
const call = vi.fn(async () => '{}');
const scanRow = (over: Record<string, unknown> = {}) => ({
  id: SCAN, status: 'completed', domain: 'acme.example', input_brand: 'Acme Analytics', user_id: USER, ...over,
});

beforeEach(() => { query.mockReset(); runAndRecord.mockClear(); });

describe('runPromptAttributionForScan', () => {
  it('skips a scan that is not committed', async () => {
    query.mockResolvedValueOnce({ rows: [scanRow({ status: 'running' })] });
    const res = await runPromptAttributionForScan(SCAN, 'm', call);
    expect(res.skippedReason).toBe('scan_not_committed');
    expect(runAndRecord).not.toHaveBeenCalled();
  });

  it('skips a scan with no provable owner', async () => {
    query.mockResolvedValueOnce({ rows: [scanRow({ user_id: null })] });
    const res = await runPromptAttributionForScan(SCAN, 'm', call);
    expect(res.skippedReason).toBe('scan_has_no_owner');
  });

  it('checks only prompts bound to this scan brand, and never backfills', async () => {
    query
      .mockResolvedValueOnce({ rows: [scanRow()] })
      .mockResolvedValueOnce({ rows: [{ id: 'q1', brand_id: 'acme.example' }, { id: 'q2', brand_id: 'other.example' }] })
      .mockResolvedValueOnce({ rows: [{ raw_evidence: 'Acme Analytics at acme.example' }] });
    const res = await runPromptAttributionForScan(SCAN, 'm', call);
    expect(res.checked).toBe(1);
    expect(runAndRecord).toHaveBeenCalledTimes(1);
    expect(runAndRecord).toHaveBeenCalledWith(expect.objectContaining({ userId: USER, scanQueryId: 'q1', brandId: 'acme.example' }));
  });

  it('reports no bound prompts without touching the ledger', async () => {
    query
      .mockResolvedValueOnce({ rows: [scanRow()] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await runPromptAttributionForScan(SCAN, 'm', call);
    expect(res.skippedReason).toBe('no_bound_prompts');
    expect(runAndRecord).not.toHaveBeenCalled();
  });

  it('counts a failed check without throwing into the pipeline', async () => {
    runAndRecord.mockRejectedValueOnce(new Error('Prompt is not bound to this brand.'));
    query
      .mockResolvedValueOnce({ rows: [scanRow()] })
      .mockResolvedValueOnce({ rows: [{ id: 'q1', brand_id: 'acme.example' }] })
      .mockResolvedValueOnce({ rows: [{ raw_evidence: 'x' }] });
    const res = await runPromptAttributionForScan(SCAN, 'm', call);
    expect(res.failed).toBe(1);
    expect(res.checked).toBe(0);
  });
});
