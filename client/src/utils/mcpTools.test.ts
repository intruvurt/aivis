import { describe, expect, it } from 'vitest';
import { countDistinctTools, mcpTierLabel } from './mcpTools';

describe('mcpTierLabel', () => {
  it('uses the tier the server enforces', () => {
    expect(mcpTierLabel({ name: 'run_citation_test', min_tier: 'alignment' })).toBe('Alignment+');
    expect(mcpTierLabel({ name: 'run_audit', min_tier: 'starter' })).toBe('Starter+');
    expect(mcpTierLabel({ name: 'submit_scorefix_job', min_tier: 'scorefix' })).toBe(
      'Score Fix add-on'
    );
  });

  it('falls back to the known table, then Signal+, when the server sends no tier', () => {
    expect(mcpTierLabel({ name: 'run_citation_test' })).toBe('Alignment+');
    expect(mcpTierLabel({ name: 'something_new' })).toBe('Signal+');
  });
});

describe('countDistinctTools', () => {
  it('does not count aliases as separate tools', () => {
    expect(
      countDistinctTools([{ alias_of: null }, {}, { alias_of: 'run_audit' }, { alias_of: 'get_audit' }])
    ).toBe(2);
  });
});
