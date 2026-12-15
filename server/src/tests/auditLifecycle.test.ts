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

  it('lets a late ready answer-presence status override a stored pending lifecycle', () => {
    const stale = deriveAuditLifecycle({ visibility_score: 56 });
    const lifecycle = deriveAuditLifecycle({
      audit_lifecycle: stale,
      answer_presence_status: 'ready',
      answer_presence: { evidence: [{ source: 'ai_simulation', presence_layer: 'model' }] },
    });
    expect(lifecycle.status).toBe('ready');
    expect(lifecycle.citation_basis).toBe('openrouter_probe');
    expect(lifecycle.missing_stages).toEqual([]);
    expect(toAuditStorageStatus(lifecycle)).toBe('completed');
  });

  it('uses a judged multi-model probe as live evidence, but not an insufficient quorum', () => {
    const measured = deriveAuditLifecycle({
      answer_presence_status: 'ready',
      answer_presence: { evidence: [] },
      citation_measurement: { answers_judged: 12, basis: 'measured' },
    });
    expect(measured.citation_basis).toBe('live_ai_probe');
    expect(measured.degraded).toBe(false);
    expect(
      deriveCitationEvidenceBasis({ citation_measurement: { answers_judged: 0, basis: 'measured' } }),
    ).not.toBe('live_ai_probe');
    expect(
      deriveCitationEvidenceBasis({
        citation_measurement: { answers_judged: 3, basis: 'insufficient_quorum' },
      }),
    ).not.toBe('live_ai_probe');
  });

  it('never downgrades a stored basis when a later patch carries less evidence', () => {
    const lifecycle = deriveAuditLifecycle({
      audit_lifecycle: { status: 'ready', degraded: false, citation_basis: 'live_ai_probe', missing_stages: [] },
      answer_presence_status: 'ready',
    });
    expect(lifecycle.citation_basis).toBe('live_ai_probe');
  });

  it('every AI probe failed: citation evidence is unavailable, not ready (E2E 2026-12-15)', () => {
    const lifecycle = deriveAuditLifecycle({
      answer_presence_status: 'ready',
      answer_presence: {
        measurement_status: 'not_measured',
        evidence: [{ source: 'ai_simulation', presence_layer: 'model' }],
      },
    });
    expect(lifecycle.status).toBe('unavailable');
    expect(lifecycle.citation_basis).toBe('unavailable');
    expect(lifecycle.degraded).toBe(true);
    expect(lifecycle.missing_stages).toContain('citation_evidence');
    expect(toAuditStorageStatus(lifecycle)).toBe('unavailable');
  });

  it('a later live probe still makes an unmeasured answer-presence run ready', () => {
    const lifecycle = deriveAuditLifecycle({
      answer_presence_status: 'ready',
      answer_presence: { measurement_status: 'not_measured', evidence: [] },
      citation_measurement: { answers_judged: 8, basis: 'measured' },
    });
    expect(lifecycle.status).toBe('ready');
    expect(lifecycle.citation_basis).toBe('live_ai_probe');
  });
});
