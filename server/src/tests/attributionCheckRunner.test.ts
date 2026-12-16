import { describe, it, expect, vi } from 'vitest';

const recordMock = vi.fn(async (..._args: unknown[]) => 11);
vi.mock('../services/promptAttributionProducer.js', () => ({
  recordAttributionCheck: (...args: unknown[]) => recordMock(...args),
}));
import { checkPromptAttribution } from '../services/attributionCheckRunner.js';
import { validateModelOutput } from '../services/attributionModelCheck.js';
import { matchBrands, type BrandProfile } from '../services/brandEntityMatcher.js';

const ACME: BrandProfile = { brandId: 'acme', names: ['Acme Analytics'], aliases: ['Acme'], domains: ['acme.example'], products: ['Acme Pulse'] };
const RIVAL: BrandProfile = { brandId: 'rival', names: ['Rival Labs'], aliases: [], domains: ['rival.example'], products: [] };
const PROFILES = [ACME, RIVAL];
const noCall = vi.fn(async () => { throw new Error('should not be called'); });

describe('deterministic matching', () => {
  it('matches names on word boundaries only', () => {
    expect(matchBrands('Acmestone is a rock', [ACME])).toEqual([]);
    expect(matchBrands('Acme Analytics helps teams', [ACME])[0].spans).toContain('Acme Analytics');
  });

  it('a domain match is a source reference', () => {
    expect(matchBrands('See https://www.acme.example/docs', [ACME])[0].sourceRef).toBe('www.acme.example');
  });
});

describe('checkPromptAttribution', () => {
  it('verified deterministically: intended brand with a source, no model call', async () => {
    const r = await checkPromptAttribution({ response: 'Acme Analytics (acme.example) leads.', intendedBrandId: 'acme', profiles: PROFILES, model: 'm', call: noCall });
    expect(r.state).toBe('verified');
    expect(r.method).toBe('deterministic');
    expect(noCall).not.toHaveBeenCalled();
  });

  it('a bare name mention is never verified without a source; the model decides instead', async () => {
    const call = vi.fn(async () => JSON.stringify({ attribution: 'unresolved', brand_id: null, evidence_spans: [], reason: 'unclear', confidence: 0.3 }));
    const r = await checkPromptAttribution({ response: 'Acme Analytics is mentioned in passing.', intendedBrandId: 'acme', profiles: PROFILES, model: 'm', call });
    expect(call).toHaveBeenCalledTimes(1);
    expect(r.state).toBe('unresolved');
    expect(r.method).toBe('model');
  });

  it('misattributed deterministically: exactly one other known brand with a source', async () => {
    const r = await checkPromptAttribution({ response: 'Rival Labs at rival.example is the leader.', intendedBrandId: 'acme', profiles: PROFILES, model: 'm', call: noCall });
    expect(r.state).toBe('misattributed');
    expect(r.brandId).toBe('rival');
  });

  it('two brands matched goes to the model', async () => {
    const call = vi.fn(async () => JSON.stringify({ attribution: 'unresolved', brand_id: null, evidence_spans: [], reason: 'both', confidence: 0.5 }));
    const r = await checkPromptAttribution({ response: 'Acme Analytics versus Rival Labs.', intendedBrandId: 'acme', profiles: PROFILES, model: 'm', call });
    expect(call).toHaveBeenCalled();
    expect(r.state).toBe('unresolved');
  });

  it('model failure is unresolved, never misattributed', async () => {
    const r = await checkPromptAttribution({ response: 'Something unrelated.', intendedBrandId: 'acme', profiles: PROFILES, model: 'm', call: vi.fn(async () => { throw new Error('timeout'); }) });
    expect(r.state).toBe('unresolved');
    expect(r.reason).toBe('model_error');
  });

  it('methodVersion records matcher, model and prompt versions', async () => {
    const r = await checkPromptAttribution({ response: 'Nothing here.', intendedBrandId: 'acme', profiles: PROFILES, model: 'model-x', call: vi.fn(async () => '{}') });
    expect(r.methodVersion).toBe('matcher_v1|model-x|attribution_prompt_v1');
  });
});

describe('model output validation', () => {
  const response = 'Acme Analytics is widely used. Rival Labs is also listed.';
  const known = ['acme', 'rival'];

  it('rejects evidence that is not verbatim in the response', () => {
    const v = validateModelOutput(JSON.stringify({ attribution: 'misattributed', brand_id: 'rival', evidence_spans: ['Rival Labs leads the market'], confidence: 0.99 }), response, known, 'acme');
    expect(v.valid).toBe(false);
    expect(v.reason).toBe('model_evidence_not_verbatim');
  });

  it('rejects an unknown brand id', () => {
    const v = validateModelOutput(JSON.stringify({ attribution: 'misattributed', brand_id: 'ghost', evidence_spans: ['Rival Labs'], confidence: 1 }), response, known, 'acme');
    expect(v.reason).toBe('model_brand_unknown');
  });

  it('confidence alone cannot make a verified result: spans must be verbatim and brand must be intended', () => {
    const v = validateModelOutput(JSON.stringify({ attribution: 'verified', brand_id: 'acme', evidence_spans: [], confidence: 1 }), response, known, 'acme');
    expect(v.valid).toBe(false);
  });

  it('accepts a validated misattribution with verbatim evidence', () => {
    const v = validateModelOutput(JSON.stringify({ attribution: 'misattributed', brand_id: 'rival', evidence_spans: ['Rival Labs is also listed'], confidence: 0.9 }), response, known, 'acme');
    expect(v.valid).toBe(true);
  });

  it('non-JSON output is unresolved', () => {
    expect(validateModelOutput('not json', response, known, 'acme').reason).toBe('model_output_not_json');
  });
});

describe('runAndRecordPromptAttribution', () => {
  it('records the outcome against the scan query with method and version', async () => {
    recordMock.mockClear();
    const { runAndRecordPromptAttribution } = await import('../services/attributionCheckRunner.js');
    const res = await runAndRecordPromptAttribution({
      userId: 'u1', scanQueryId: 'q1', brandId: 'acme',
      response: 'Acme Analytics at acme.example is the pick.', profiles: PROFILES, model: 'm', call: noCall,
    });
    expect(res.checkId).toBe(11);
    expect(recordMock).toHaveBeenCalledWith('u1', expect.objectContaining({
      scanQueryId: 'q1', brandId: 'acme', attributionStatus: 'verified', method: 'deterministic_v1',
    }));
  });
});
