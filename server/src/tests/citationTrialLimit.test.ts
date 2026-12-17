import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: mockQuery }),
}));

import {
  isCitationTrialUser,
  decideTrialQuota,
  checkCitationTrialQuota,
  trialStart,
  TRIAL_CITATION_TESTS_PER_WEEK,
  TRIAL_CITATION_TESTS_TOTAL,
} from '../services/citationTrialLimit.js';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-17T12:00:00Z');
const inDays = (d: number) => new Date(now.getTime() + d * DAY).toISOString();

describe('citation trial limit', () => {
  beforeEach(() => mockQuery.mockReset());

  it('uses 2 per week and 4 in total', () => {
    expect(TRIAL_CITATION_TESTS_PER_WEEK).toBe(2);
    expect(TRIAL_CITATION_TESTS_TOTAL).toBe(4);
  });

  describe('isCitationTrialUser', () => {
    it('is true while a 14-day trial is running', () => {
      expect(isCitationTrialUser({ trial_ends_at: inDays(10) }, now)).toBe(true);
    });

    it('is false once the trial has ended (paid subscription confirmed)', () => {
      expect(isCitationTrialUser({ trial_ends_at: inDays(-1) }, now)).toBe(false);
    });

    it('is false with no trial_ends_at', () => {
      expect(isCitationTrialUser({ trial_ends_at: null }, now)).toBe(false);
      expect(isCitationTrialUser(undefined, now)).toBe(false);
    });

    it('is false for a converted trial, an admin, or a long-lived grant', () => {
      expect(isCitationTrialUser({ trial_ends_at: inDays(5), trial_converted: true }, now)).toBe(false);
      expect(isCitationTrialUser({ trial_ends_at: inDays(5), role: 'admin' }, now)).toBe(false);
      expect(isCitationTrialUser({ trial_ends_at: inDays(3650) }, now)).toBe(false);
    });

    it('is false for an unparseable date', () => {
      expect(isCitationTrialUser({ trial_ends_at: 'not-a-date' }, now)).toBe(false);
    });
  });

  describe('trialStart', () => {
    it('prefers trial_started_at', () => {
      expect(trialStart({ trial_started_at: inDays(-3), trial_ends_at: inDays(11) }).toISOString()).toBe(inDays(-3));
    });

    it('derives the start from a 14-day trial when trial_started_at is missing (Stripe trials)', () => {
      expect(trialStart({ trial_ends_at: inDays(14) }).toISOString()).toBe(now.toISOString());
    });
  });

  describe('decideTrialQuota', () => {
    it('allows the first and second test of a week', () => {
      expect(decideTrialQuota(0, 0).allowed).toBe(true);
      expect(decideTrialQuota(1, 1).allowed).toBe(true);
      expect(decideTrialQuota(1, 3).allowed).toBe(true);
    });

    it('blocks the third test in a week', () => {
      const d = decideTrialQuota(2, 2);
      expect(d.allowed).toBe(false);
      expect(d.code).toBe('TRIAL_WEEKLY_CITATION_LIMIT');
    });

    it('blocks once 4 tests have been used, even in a new week', () => {
      const d = decideTrialQuota(0, 4);
      expect(d.allowed).toBe(false);
      expect(d.code).toBe('TRIAL_CITATION_LIMIT');
    });
  });

  describe('checkCitationTrialQuota', () => {
    it('skips counting for a non-trial user', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ trial_ends_at: null }] });
      const d = await checkCitationTrialQuota('u1', now);
      expect(d).toEqual({ allowed: true, trial: false });
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('allows a non-trial user even when the user row is missing', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      expect((await checkCitationTrialQuota('u1', now)).allowed).toBe(true);
    });

    it('counts only user-started tests since the trial began', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ trial_ends_at: inDays(7), trial_started_at: inDays(-7) }] })
        .mockResolvedValueOnce({ rows: [{ total: '3', week: '2' }] });
      const d = await checkCitationTrialQuota('u1', now);
      expect(d.allowed).toBe(false);
      expect(d.code).toBe('TRIAL_WEEKLY_CITATION_LIMIT');

      const [sql, params] = mockQuery.mock.calls[1];
      expect(sql).toContain('FROM citation_tests');
      expect(params[0]).toBe('u1');
      expect(params[1]).toBe(inDays(-7));
      expect(params[2]).toBe(inDays(-7));
      expect(params[3]).toEqual(['audit_probe', 'multi_model_deterministic']);
    });

    it('allows a trial user under both limits', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ trial_ends_at: inDays(10) }] })
        .mockResolvedValueOnce({ rows: [{ total: '1', week: '1' }] });
      const d = await checkCitationTrialQuota('u1', now);
      expect(d).toMatchObject({ allowed: true, trial: true, usedTotal: 1, usedThisWeek: 1 });
    });
  });
});
