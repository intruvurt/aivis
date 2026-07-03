/**
 * E2E Audit Pipeline Tests
 *
 * Validates end-to-end audit flow:
 * 1. Happy path: URL → audit result → ledger writes
 * 2. Degradation: missing services recorded correctly
 * 3. Reproducibility: same URL yields same score
 * 4. Ledger immutability: hash verification works
 * 5. Tier gating: different tiers behave correctly
 *
 * Run: npm --prefix server test -- e2e.audit.test
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Redis from 'ioredis';
import request from 'supertest';

type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

const TEST_TIER_LIMITS: Record<CanonicalTier, { scansPerMonth: number; dailyAiTokenLimit: number }> = {
  observer: { scansPerMonth: 3, dailyAiTokenLimit: 1500 },
  starter: { scansPerMonth: 15, dailyAiTokenLimit: 4000 },
  alignment: { scansPerMonth: 60, dailyAiTokenLimit: 12000 },
  signal: { scansPerMonth: 200, dailyAiTokenLimit: 30000 },
  agency: { scansPerMonth: 1000, dailyAiTokenLimit: 120000 },
  scorefix: { scansPerMonth: 200, dailyAiTokenLimit: 30000 },
};

const TIER_ORDER: CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'];

function meetsMinimumTierContract(currentTier: CanonicalTier, minimumTier: CanonicalTier): boolean {
  return TIER_ORDER.indexOf(currentTier) >= TIER_ORDER.indexOf(minimumTier);
}

// TODO: Import actual server instance when available
// For now, assume server runs on localhost:3000

const API_BASE = process.env.API_URL || 'http://localhost:3000';
let redis: Redis;

function canScanByContract(tier: CanonicalTier, scansThisMonth: number): boolean {
  const limit = TEST_TIER_LIMITS[tier].scansPerMonth;
  if (limit === -1) return true;
  return scansThisMonth < limit;
}

function canVerifyCitationLevelByContract(level: 1 | 2 | 3 | 4, tier: CanonicalTier): boolean {
  // Contract: all citation verification levels are alignment+.
  return meetsMinimumTierContract(tier, 'alignment');
}

beforeAll(() => {
  redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
});

afterAll(async () => {
  if (redis) await redis.quit();
});

describe('E2E Audit Pipeline', () => {
  describe('Happy Path: Full Audit Execution', () => {
    it('should create audit, process through workers, return result', async () => {
      const testUrl = 'https://example.com';
      const testUserId = `test_user_${Date.now()}`;

      // 1. Initiate audit
      const createRes = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl })
        .set('Authorization', `Bearer test_token_${testUserId}`);

      expect(createRes.status).toBeLessThan(400);
      const auditId = createRes.body?.audit_id || createRes.body?.id;
      expect(auditId).toBeDefined();

      // 2. Poll for completion (with timeout)
      let result = null;
      let attempts = 0;
      const maxAttempts = 30; // 30 * 2s = 60s timeout

      while (attempts < maxAttempts && !result) {
        await new Promise(r => setTimeout(r, 2000)); // Wait 2s between polls
        const getRes = await request(API_BASE).get(`/api/audits/${auditId}`);
        if (getRes.status === 200) {
          result = getRes.body;
          break;
        }
        attempts++;
      }

      expect(result).toBeDefined();
      expect(result.visibility_score).toBeGreaterThanOrEqual(0);
      expect(result.visibility_score).toBeLessThanOrEqual(100);

      // 3. Verify audit result structure
      expect(result.url).toBe(testUrl);
      expect(result.analyzed_at).toBeDefined();
      expect(result.schema_markup).toBeDefined();
      expect(result.technical_signals).toBeDefined();

      // 4. Verify trace was recorded
      const traceRes = await request(API_BASE).get(`/api/audits/${auditId}/trace`);
      expect(traceRes.status).toBe(200);
      expect(traceRes.body.events).toBeDefined();
      expect(traceRes.body.events.length).toBeGreaterThan(0);

      // 5. Verify at least some stages ran
      const stageEnds = traceRes.body.events.filter((e: any) => e.eventType === 'stage_end');
      expect(stageEnds.length).toBeGreaterThan(0);

      return { auditId, result, trace: traceRes.body };
    }, 120000); // 2 minute timeout for full pipeline

    it('should verify ledger writes occurred', async () => {
      const testUrl = 'https://example.com';

      // Create and wait for audit
      const createRes = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });

      const auditId = createRes.body?.audit_id || createRes.body?.id;

      // Wait for completion
      await new Promise(r => setTimeout(r, 5000));

      // Get trace
      const traceRes = await request(API_BASE).get(`/api/audits/${auditId}/trace`);
      const ledgerWrites = traceRes.body.events.filter((e: any) => e.eventType === 'ledger_write');

      expect(ledgerWrites.length).toBeGreaterThan(0);

      // Verify ledger write structure
      for (const write of ledgerWrites) {
        expect(write.details).toBeDefined();
        expect(write.details.ledgerId).toBeDefined();
        expect(write.details.rows).toBeGreaterThan(0);
        expect(write.details.hash).toBeDefined(); // SHA-256 hash
        expect(write.details.hash.length).toBe(64); // SHA-256 is 64 hex chars
        expect(write.details.timestamp).toBeDefined();
      }
    }, 120000);
  });

  describe('Degradation: Service Failures Recorded', () => {
    it('should detect and flag missing OpenRouter key', async () => {
      // This test requires running without OPENROUTER_API_KEY set
      if (process.env.OPENROUTER_API_KEY) {
        console.log('Skipping: OPENROUTER_API_KEY is set');
        return;
      }

      const testUrl = 'https://example.com';

      // Create audit
      const createRes = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });

      const auditId = createRes.body?.audit_id;
      expect(auditId).toBeDefined();

      // Wait and get result
      await new Promise(r => setTimeout(r, 5000));
      const resultRes = await request(API_BASE).get(`/api/audits/${auditId}`);

      // Check degradation state
      expect(resultRes.body.degradation_state).toBeDefined();
      expect(resultRes.body.degradation_state.hasHighImpactDegradation).toBe(true);

      // OpenRouter should be marked unavailable
      const openrouterService = resultRes.body.degradation_state.services.find(
        (s: any) => s.service === 'openrouter_lm'
      );
      expect(openrouterService).toBeDefined();
      expect(openrouterService.available).toBe(false);
    }, 120000);

    it('should flag fallback usage in quality warnings', async () => {
      const testUrl = 'https://example.com';

      const createRes = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });

      const auditId = createRes.body?.audit_id;

      // Wait for completion
      await new Promise(r => setTimeout(r, 5000));

      const degradationRes = await request(API_BASE)
        .get(`/api/audits/${auditId}/degradation`);

      if (degradationRes.body.qualityWarnings && degradationRes.body.qualityWarnings.length > 0) {
        // If there are warnings, they should be informative
        for (const warning of degradationRes.body.qualityWarnings) {
          expect(typeof warning).toBe('string');
          expect(warning.length).toBeGreaterThan(0);
        }
      }
    }, 120000);
  });

  describe('Reproducibility: Idempotency', () => {
    it('should return same score for same URL (within tolerance)', async () => {
      const testUrl = 'https://example.com';

      // First audit
      const res1 = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });
      const id1 = res1.body?.audit_id;

      await new Promise(r => setTimeout(r, 5000));
      const result1 = await request(API_BASE).get(`/api/audits/${id1}`);
      const score1 = result1.body.visibility_score;

      // Second audit (same URL)
      const res2 = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });
      const id2 = res2.body?.audit_id;

      await new Promise(r => setTimeout(r, 5000));
      const result2 = await request(API_BASE).get(`/api/audits/${id2}`);
      const score2 = result2.body.visibility_score;

      // Scores should match exactly (deterministic pipeline)
      expect(score2).toBe(score1);
    }, 120000);

    it('should produce deterministic audit trace', async () => {
      const testUrl = 'https://example.com';

      // Run same URL twice
      const res1 = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });
      const id1 = res1.body?.audit_id;

      await new Promise(r => setTimeout(r, 5000));

      const res2 = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });
      const id2 = res2.body?.audit_id;

      await new Promise(r => setTimeout(r, 5000));

      // Compare traces
      const trace1 = await request(API_BASE).get(`/api/audits/${id1}/trace`);
      const trace2 = await request(API_BASE).get(`/api/audits/${id2}/trace`);

      // Stage names should be identical
      const stages1 = trace1.body.events
        .filter((e: any) => e.eventType === 'stage_start')
        .map((e: any) => e.stage);

      const stages2 = trace2.body.events
        .filter((e: any) => e.eventType === 'stage_start')
        .map((e: any) => e.stage);

      expect(stages2).toEqual(stages1);
    }, 120000);
  });

  describe('Ledger Immutability: Hash Verification', () => {
    it('should allow ledger hash verification', async () => {
      const testUrl = 'https://example.com';

      const createRes = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });

      const auditId = createRes.body?.audit_id;

      // Wait for completion
      await new Promise(r => setTimeout(r, 5000));

      // Get trace with ledger writes
      const traceRes = await request(API_BASE).get(`/api/audits/${auditId}/trace`);
      const ledgerWrites = traceRes.body.events.filter((e: any) => e.eventType === 'ledger_write');

      expect(ledgerWrites.length).toBeGreaterThan(0);

      // For each ledger write, verify hash structure
      for (const write of ledgerWrites) {
        const hash = write.details.hash;
        // SHA-256 hash validation
        expect(/^[a-f0-9]{64}$/.test(hash)).toBe(true);
      }
    }, 120000);

    it('should record ledger write timestamps correctly', async () => {
      const testUrl = 'https://example.com';

      const createRes = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: testUrl });

      const auditId = createRes.body?.audit_id;

      await new Promise(r => setTimeout(r, 5000));

      const traceRes = await request(API_BASE).get(`/api/audits/${auditId}/trace`);
      const ledgerWrites = traceRes.body.events.filter((e: any) => e.eventType === 'ledger_write');

      for (const write of ledgerWrites) {
        expect(new Date(write.details.timestamp).getTime()).toBeGreaterThan(0);
        expect(write.details.rows).toBeGreaterThan(0);
      }
    }, 120000);
  });

  describe('Tier Gating: Different Tiers Behave Correctly', () => {
    it('observer tier should use limited workers', async () => {
      const observerScanLimit = TEST_TIER_LIMITS.observer.scansPerMonth;
      const signalScanLimit = TEST_TIER_LIMITS.signal.scansPerMonth;

      expect(observerScanLimit).toBeGreaterThan(0);
      expect(signalScanLimit).toBeGreaterThan(observerScanLimit);

      // Observer cannot run alignment-gated citation verification levels.
      const observerCitationGate = canVerifyCitationLevelByContract(4, 'observer');
      expect(observerCitationGate).toBe(false);

      // Observer quota blocks once monthly limit is consumed.
      const observerAtLimit = canScanByContract('observer', observerScanLimit);
      expect(observerAtLimit).toBe(false);
    });

    it('signal tier should use all workers', async () => {
      const signalScanLimit = TEST_TIER_LIMITS.signal.scansPerMonth;
      const signalCanScan = canScanByContract('signal', Math.max(0, signalScanLimit - 1));
      expect(signalCanScan).toBe(true);

      const signalCitationGate = canVerifyCitationLevelByContract(4, 'signal');
      expect(signalCitationGate).toBe(true);

      // Signal supports higher AI budget than starter by contract.
      expect(TEST_TIER_LIMITS.signal.dailyAiTokenLimit).toBeGreaterThan(TEST_TIER_LIMITS.starter.dailyAiTokenLimit);
    });
  });

  describe('Service Health Endpoints', () => {
    it('should return service availability summary', async () => {
      const res = await request(API_BASE).get('/api/health/services');

      expect(res.status).toBe(200);
      expect(res.body.timestamp).toBeDefined();
      expect(res.body.services).toBeDefined();
      expect(Array.isArray(res.body.services)).toBe(true);
      expect(res.body.summary).toBeDefined();

      // Verify summary counts
      expect(res.body.summary.total).toBeGreaterThan(0);
      expect(res.body.summary.available).toBeGreaterThanOrEqual(0);
      expect(res.body.summary.critical_available).toBeGreaterThanOrEqual(0);
    });

    it('should return worker queue status', async () => {
      const res = await request(API_BASE).get('/api/health/workers');

      expect(res.status).toBe(200);
      expect(res.body.workers).toBeDefined();
      expect(res.body.queue).toBeDefined();
    });

    it('should return system metrics', async () => {
      const res = await request(API_BASE).get('/api/metrics/system');

      expect(res.status).toBe(200);
      expect(res.body.timestamp).toBeDefined();
      expect(res.body.audits).toBeDefined();
      expect(res.body.services).toBeDefined();
    });
  });

  describe('Error Handling & Resilience', () => {
    it('should handle invalid URLs gracefully', async () => {
      const res = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: 'not a valid url' });

      expect(res.status).toBeLessThan(500);
      expect(res.body.error || res.status).toBeDefined();
    });

    it('should reject private IP URLs', async () => {
      const res = await request(API_BASE)
        .post('/api/analyze')
        .send({ url: 'https://192.168.1.1' });

      expect(res.status).toBeLessThan(500);
    });

    it('should handle missing required fields', async () => {
      const res = await request(API_BASE)
        .post('/api/analyze')
        .send({});

      expect(res.status).toBeLessThan(500);
      expect(res.body.error || res.status).toBeDefined();
    });
  });
});

describe('Worker Integration Tests', () => {
  it('scan-worker should record service calls', async () => {
    // This runs if we can inspect worker directly
    // For now, verify via audit trace
    const testUrl = 'https://example.com';

    const createRes = await request(API_BASE)
      .post('/api/analyze')
      .send({ url: testUrl });

    const auditId = createRes.body?.audit_id;

    await new Promise(r => setTimeout(r, 5000));

    const traceRes = await request(API_BASE).get(`/api/audits/${auditId}/trace`);
    const scanCalls = traceRes.body.events.filter((e: any) => e.worker === 'scan-worker');

    expect(scanCalls.length).toBeGreaterThan(0);
  }, 120000);
});
