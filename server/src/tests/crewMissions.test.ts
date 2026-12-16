import { describe, it, expect } from 'vitest';
import { routeMission, canRunRole, MissionInputError, MISSION_ROLE_ORDER } from '../services/crewMissions.js';
import { investigate } from '../services/crewInvestigation.js';
import type { LedgerObservation } from '../services/crewFindings.js';

const obs = (over: Partial<LedgerObservation>): LedgerObservation => ({
  promptId: 'p1', model: 'm1', scanCommitted: true, mentioned: false, cited: false, attribution: null, ...over,
});
const exp = [{ promptId: 'p1', model: 'm1' }];

describe('mission routing', () => {
  it('maps a preset to its title and completion condition, keeping role order', () => {
    const plan = routeMission({ presetKey: 'citation_integrity' });
    expect(plan.presetKey).toBe('citation_integrity');
    expect(plan.objective).toBe('Citation Integrity Investigation');
    expect(plan.roles).toEqual(MISSION_ROLE_ORDER);
  });

  it('routes a custom objective through the same chain', () => {
    const plan = routeMission({ objective: 'Why does ChatGPT not recommend us?' });
    expect(plan.presetKey).toBeNull();
    expect(plan.roles).toEqual(['scout', 'auditor', 'analyst']);
  });

  it('rejects unknown presets, empty and oversized objectives', () => {
    expect(() => routeMission({ presetKey: 'made_up' })).toThrow(MissionInputError);
    expect(() => routeMission({ objective: '  ' })).toThrow(MissionInputError);
    expect(() => routeMission({ objective: 'x'.repeat(1001) })).toThrow(MissionInputError);
  });

  it('a role cannot run before the roles ahead of it complete', () => {
    expect(canRunRole('scout', new Set())).toBe(true);
    expect(canRunRole('auditor', new Set())).toBe(false);
    expect(canRunRole('analyst', new Set(['scout']))).toBe(false);
    expect(canRunRole('analyst', new Set(['scout', 'auditor']))).toBe(true);
  });
});

describe('investigation', () => {
  it('reports pending, never invented findings, when no scan has committed', () => {
    const result = investigate(exp, [obs({ scanCommitted: false, cited: true })]);
    expect(result.evidenceState).toBe('pending_ledger_commit');
    expect(result.findings[0].state).toBe('not_checked');
    expect(result.counts.cited).toBe(0);
  });

  it('a missing observation is not checked, never absent', () => {
    const result = investigate(exp, []);
    expect(result.findings[0].state).toBe('not_checked');
    expect(result.counts.absent).toBe(0);
  });

  it('keeps the five states separate in counts', () => {
    const result = investigate(
      [{ promptId: 'a', model: 'm' }, { promptId: 'b', model: 'm' }, { promptId: 'c', model: 'm' }, { promptId: 'd', model: 'm' }],
      [
        obs({ promptId: 'a', model: 'm', cited: true, mentioned: true }),
        obs({ promptId: 'b', model: 'm', mentioned: true }),
        obs({ promptId: 'c', model: 'm' }),
      ],
    );
    expect(result.counts).toEqual({ not_checked: 1, absent: 1, cited: 1, mentioned_uncited: 1, misattributed: 0 });
  });

  it('summary uses plain tenant wording and no internal state names', () => {
    const result = investigate(exp, [obs({ mentioned: true })]);
    expect(result.summary).toBe('1 mentioned without a citation.');
    expect(result.summary).not.toMatch(/not_checked|mentioned_uncited|absent|misattributed|ledger/);
  });
});
