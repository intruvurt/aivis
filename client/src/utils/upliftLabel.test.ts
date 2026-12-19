import { describe, expect, it } from 'vitest';
import { formatUpliftPct } from './upliftLabel';

describe('formatUpliftPct', () => {
  it('shows a dash, not "null%", when nothing is measured yet', () => {
    for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatUpliftPct(v)).toEqual({ text: '–', measured: false, positive: false });
    }
  });

  it('formats measured values with a sign', () => {
    expect(formatUpliftPct(12.4)).toEqual({ text: '+12%', measured: true, positive: true });
    expect(formatUpliftPct(0)).toEqual({ text: '0%', measured: true, positive: false });
    expect(formatUpliftPct(-3)).toEqual({ text: '-3%', measured: true, positive: false });
  });
});
