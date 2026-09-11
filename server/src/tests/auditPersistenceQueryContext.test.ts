import { describe, expect, it, vi } from 'vitest';

const queryMock = vi.fn();
const pool = { query: queryMock };

vi.mock('../services/postgresql.js', () => ({
    getPool: () => pool,
}));

vi.mock('../services/securityAuditService.js', () => ({
    computeContentHash: (payload: unknown) => JSON.stringify(payload),
}));

vi.mock('../utils/normalizeUrl.js', () => ({
    normalizeTrackedUrl: (url: string) => url,
}));

vi.mock('../services/milestoneService.js', () => ({
    checkAuditMilestones: vi.fn(),
    checkScoreImprovementMilestone: vi.fn(),
}));

vi.mock('../services/workspaceProjectService.js', () => ({
    ensureWorkspaceProjectForUrl: vi.fn().mockResolvedValue(null),
}));

vi.mock('../services/workspaceActivityService.js', () => ({
    logWorkspaceActivity: vi.fn(),
}));

vi.mock('../services/benchmarkService.js', () => ({
    trackScoreImprovement: vi.fn(),
}));

vi.mock('../services/datasetPipeline.js', () => ({
    generateDatasetEntriesFromAudit: vi.fn(),
}));

vi.mock('../services/schemaComplianceService.js', () => ({
    computeGoogleSchemaComplianceFromResult: () => ({ status: 'pass' }),
}));

vi.mock('../services/entityDiscoveryPersistenceService.js', () => ({
    persistEntityDiscoveryRun: vi.fn(),
}));

vi.mock('../services/entityService.js', () => ({
    resolveEntity: vi.fn().mockResolvedValue('entity-query-context'),
}));

vi.mock('../services/decayForecaster.js', () => ({
    forecastEntityScore: vi.fn().mockResolvedValue(null),
    persistForecast: vi.fn(),
  checkAndTriggerPreemptiveAudit: vi.fn(),
}));

import { persistAuditRecord } from '../services/auditPersistenceService.js';

describe('audit persistence query context', () => {
  it('serializes normalized query context into the audits.result JSONB payload', async () => {
    const expectedContext = {
      query_slug: 'ai citation audit',
      query_intent: 'verify citation readiness',
      query_priority: 'high',
    };

    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, run_group_id')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.trimStart().startsWith('INSERT INTO audits')) {
        return { rows: [{ id: 'audit-query-context-123' }], rowCount: 1 };
      }
      if (sql.includes('SELECT audit_id')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.trimStart().startsWith('INSERT INTO audit_score_snapshots')) {
        throw Object.assign(new Error('snapshot table unavailable'), { code: '42P01' });
      }
      if (sql.includes('SELECT visibility_score FROM audits')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.trimStart().startsWith('UPDATE score_trends')) {
        return { rowCount: 0 };
      }
      if (sql.trimStart().startsWith('INSERT INTO score_trends')) {
        return { rowCount: 1 };
      }
      throw new Error(`Unexpected query: ${sql}`);
    });

    await persistAuditRecord({
      userId: 'user-query-context',
      url: 'https://example.com/query-context',
      visibilityScore: 72,
      result: { overall_ai_visibility_score: 72 },
      queryContext: expectedContext,
      tierAtAnalysis: 'observer',
    });

    const auditInsertCall = queryMock.mock.calls.find(([sql]) =>
      sql.trimStart().startsWith('INSERT INTO audits')
      && !sql.includes('audit_score_snapshots'),
    );

    expect(auditInsertCall).toBeDefined();
    const [, parameters] = auditInsertCall as [string, unknown[]];
    const persistedResult = JSON.parse(parameters[10] as string) as Record<string, unknown>;

    expect(persistedResult.query_context).toEqual(expectedContext);
    expect(persistedResult.overall_ai_visibility_score).toBe(72);
    expect(persistedResult.audit_lifecycle).toBeDefined();
  });
});
