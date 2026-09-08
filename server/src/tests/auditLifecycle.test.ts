import { describe, expect, it } from 'vitest';
import {
  deriveAuditLifecycle,
  deriveCitationEvidenceBasis,
  toAuditStorageStatus,
} from '../services/auditLifecycle.js';

describe('audit lifecycle contract', () => {
  it('starts incomplete audits as pending', () => {
    const lifecycle = deriveAuditLifecycle({ visibility_score: 60 });
    expect(lifecycle).toEqual({
      status: 'pending',
      degraded: true,
      citation_basis: 'unavailable',
      missing_stages: ['citation_evidence'],
    });
    expect(toAuditStorageStatus(lifecycle)).toBe('pending');
  });

  it('marks completed web evidence as ready but degraded', () => {
    const lifecycle = deriveAuditLifecycle({
      answer_presence_status: 'ready',
      answer_presence: {
        evidence: [{ source: 'web_search_presence', presence_layer: 'web' }],
      },
    });
    expect(lifecycle.status).toBe('ready');
    expect(lifecycle.citation_basis).toBe('web_search_corroboration');
    expect(lifecycle.degraded).toBe(true);
    expect(toAuditStorageStatus(lifecycle)).toBe('completed');
  });

  it('distinguishes OpenRouter evidence from direct live-provider evidence', () => {
    expect(
      deriveCitationEvidenceBasis({
        answer_presence: { evidence: [{ source: 'ai_simulation', presence_layer: 'model' }] },
      }),
    ).toBe('openrouter_probe');
    expect(
      deriveCitationEvidenceBasis({ ai_platform_basis: 'real', answer_presence: { evidence: [] } }),
    ).toBe('live_ai_probe');
  });

  it('preserves failed and unavailable states', () => {
    expect(deriveAuditLifecycle({ answer_presence_status: 'failed' }).status).toBe('failed');
    expect(deriveAuditLifecycle({ answer_presence_status: 'skipped' }).status).toBe('unavailable');
    expect(toAuditStorageStatus(deriveAuditLifecycle({ answer_presence_status: 'failed' }))).toBe('failed');
    expect(toAuditStorageStatus(deriveAuditLifecycle({ answer_presence_status: 'skipped' }))).toBe('unavailable');
  });
});