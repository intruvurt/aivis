import { describe, it, expect } from 'vitest';
import { decideAttribution, hashResponse } from '../services/promptAttributionVerdict.js';

const KNOWN = ['brand-1', 'brand-2'];
const base = {
  intendedBrandId: 'brand-1',
  knownBrandIds: KNOWN,
  identification: { entityBrandId: 'brand-1', ambiguous: false, sourceRefs: ['https://a.example/x'] },
};

describe('decideAttribution', () => {
  it('verified only when the identified entity is the intended brand with a source', () => {
    expect(decideAttribution(base).state).toBe('verified');
  });

  it('a mention alone is never verified: no entity identified', () => {
    const r = decideAttribution({ ...base, identification: { entityBrandId: null, ambiguous: false, sourceRefs: ['https://a.example/x'] } });
    expect(r.state).toBe('unresolved');
    expect(r.reason).toBe('no_entity_identified');
  });

  it('verified needs a source reference', () => {
    const r = decideAttribution({ ...base, identification: { ...base.identification, sourceRefs: [] } });
    expect(r.state).toBe('unresolved');
    expect(r.reason).toBe('no_source_reference');
  });

  it('misattributed only when another known brand is identified with a source', () => {
    const r = decideAttribution({ ...base, identification: { entityBrandId: 'brand-2', ambiguous: false, sourceRefs: ['https://b.example/y'] } });
    expect(r.state).toBe('misattributed');
    expect(r.reviewable).toBe(false);
  });

  it('a missing citation never becomes misattribution', () => {
    const r = decideAttribution({ ...base, identification: { entityBrandId: null, ambiguous: false, sourceRefs: [] } });
    expect(r.state).toBe('unresolved');
  });

  it('ambiguous identification is unresolved and reviewable, even if a brand is named', () => {
    const r = decideAttribution({ ...base, identification: { entityBrandId: 'brand-2', ambiguous: true, sourceRefs: ['https://b.example/y'] } });
    expect(r.state).toBe('unresolved');
    expect(r.reviewable).toBe(true);
  });

  it('an identified entity that is not a known brand cannot establish misattribution', () => {
    const r = decideAttribution({ ...base, identification: { entityBrandId: 'unknown-co', ambiguous: false, sourceRefs: ['https://c.example/z'] } });
    expect(r.state).toBe('unresolved');
    expect(r.reason).toBe('entity_not_a_known_brand');
  });

  it('is deterministic for the same input', () => {
    expect(decideAttribution(base)).toEqual(decideAttribution(base));
  });
});

describe('hashResponse', () => {
  it('is stable and changes with the response text', () => {
    expect(hashResponse('abc')).toBe(hashResponse('abc'));
    expect(hashResponse('abc')).not.toBe(hashResponse('abd'));
    expect(hashResponse('abc')).toHaveLength(64);
  });
});
