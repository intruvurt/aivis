/**
 * REMEDIATION_PLAN PR-P2-02: the verification worker stamped citation_results
 * as verified even when the evidence row failed to persist, leaving a verdict
 * with no stored proof. It now fails the job (BullMQ retries) instead.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyCitation = vi.fn();
const query = vi.fn(async () => ({ rowCount: 1, rows: [] }));

vi.mock('../services/citationVerifier.js', () => ({ verifyCitation }));
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));
vi.mock('../services/queueObservability.js', () => ({ markQueueHeartbeat: vi.fn() }));
vi.mock('../infra/queues/connection.js', () => ({ getBullMQConnection: () => null, registerQueueReset: vi.fn() }));

const { processCitationVerificationJob } = await import('../workers/citationVerificationWorker.js');

const job = (ledger_id = '11111111-1111-4111-8111-111111111111') =>
  ({
    id: 'job-1',
    data: { claim: 'c', cited_url: 'https://example.com/a', ledger_id, user_id: null },
  }) as any;

describe('citation verification worker', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stamps citation_results when the evidence row was stored', async () => {
    verifyCitation.mockResolvedValue({ overall_verdict: 'verified', support_confidence: 0.9, evidence_persisted: true });
    await processCitationVerificationJob(job());
    expect(query).toHaveBeenCalledTimes(1);
    expect(String(query.mock.calls[0][0])).toContain('UPDATE citation_results');
  });

  it('fails the job and stamps nothing when the evidence row was not stored', async () => {
    verifyCitation.mockResolvedValue({ overall_verdict: 'verified', support_confidence: 0.9, evidence_persisted: false });
    await expect(processCitationVerificationJob(job())).rejects.toThrow(/not persisted/);
    expect(query).not.toHaveBeenCalled();
  });
});
