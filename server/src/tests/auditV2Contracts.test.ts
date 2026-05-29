import { describe, expect, it } from 'vitest';
import { buildOpenRouterAuditV2ResponseSchema } from '../services/auditV2Contracts.js';
import { DeterministicCitationEngine } from '../services/deterministicCitationEngine.js';
import { compileEvidenceManifestV2 } from '../services/evidenceManifestCompiler.js';
import { validateAuditV2Adjudication } from '../services/auditV2PostGenerationValidators.js';

const timestamp = '2026-05-29T00:00:00.000Z';

describe('audit v2 evidence-first contracts', () => {
  it('builds strict OpenRouter JSON schema without score fields', () => {
    const schema = buildOpenRouterAuditV2ResponseSchema();
    expect(schema).toMatchObject({ name: 'aivis_audit_v2', strict: true });
    expect(JSON.stringify(schema)).toContain('signal_evaluations');
    expect(JSON.stringify(schema)).not.toContain('visibility_score');
  });

  it('compiles evidence with stable checksums and scores deterministically', () => {
    const manifest = compileEvidenceManifestV2({
      crawlSessionId: 'crawl-1',
      auditRunId: 'audit-1',
      tenantId: 'tenant-1',
      workspaceId: 'workspace-1',
      generatedAt: timestamp,
      signals: [
        {
          id: 'schema-org-present',
          category: 'schema',
          sourceType: 'structured_data',
          confidence: 1,
          verified: true,
          extractionMethod: 'parser',
          value: { '@type': 'Organization' },
          timestamp,
        },
        {
          id: 'entity-name-present',
          category: 'entity',
          sourceType: 'html',
          confidence: 0.9,
          verified: true,
          extractionMethod: 'direct',
          value: 'AiVIS',
          timestamp,
        },
        {
          id: 'crawl-access-partial',
          category: 'crawlability',
          sourceType: 'http',
          confidence: 0.4,
          verified: false,
          extractionMethod: 'derived',
          value: { robots: 'partial' },
          timestamp,
        },
      ],
    });

    const engine = new DeterministicCitationEngine();
    const scores = ['schema', 'entity', 'crawlability'].map((category) =>
      engine.calculateDimensionScore(manifest.signals, category as any),
    );
    const ledger = engine.generateScoreLedger(scores);

    expect(manifest.manifestChecksum).toHaveLength(64);
    expect(scores[0]?.score).toBe(80);
    expect(scores[2]?.blockers).toContain('unverified_low_confidence_signal');
    expect(ledger).toHaveLength(3);
  });

  it('rejects hallucinated evidence and fake percentages after schema validation', () => {
    const manifest = compileEvidenceManifestV2({
      crawlSessionId: 'crawl-1',
      auditRunId: 'audit-1',
      tenantId: 'tenant-1',
      workspaceId: 'workspace-1',
      generatedAt: timestamp,
      signals: [
        {
          id: 'schema-org-present',
          category: 'schema',
          sourceType: 'structured_data',
          confidence: 1,
          verified: true,
          extractionMethod: 'parser',
          value: { '@type': 'Organization' },
          timestamp,
        },
      ],
    });

    const report = validateAuditV2Adjudication(
      {
        schema_version: 'aivis_audit_v2',
        signal_evaluations: [
          {
            signal_id: 'missing-signal',
            category: 'authority',
            classification: 'supports',
            severity: 'high',
            evidence_reference: 'missing-signal',
            explanation: 'This cited claim is not grounded.',
          },
        ],
        citation_impact_summary: 'Citation coverage improved by 25%.',
        remediation_context: [
          {
            issue_type: 'schema_gap',
            evidence_signal_ids: ['missing-signal'],
            contextual_summary: 'Improve SEO with high-quality content.',
          },
        ],
      },
      manifest,
    );

    expect(report.valid).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['HALLUCINATED_EVIDENCE', 'FAKE_PERCENTAGE', 'GENERIC_SEO_ADVICE']),
    );
  });
});
