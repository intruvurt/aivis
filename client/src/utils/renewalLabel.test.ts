import { describe, expect, it } from 'vitest';
import { renewalLabel } from './renewalLabel';

const fmt = (iso: string) => iso.slice(0, 10);

describe('renewalLabel', () => {
  it('shows the renewal date for a recurring subscription', () => {
    expect(renewalLabel({ status: 'active', currentPeriodEnd: '2027-01-19T00:00:00Z' }, fmt)).toBe(
      'Renews on 2027-01-19'
    );
  });

  it('explains an active plan with no recurring subscription instead of "Not applicable"', () => {
    const text = renewalLabel({ status: 'active', currentPeriodEnd: null }, fmt);
    expect(text).toBe(
      'Does not renew automatically. No recurring card subscription is on file for this plan'
    );
    expect(text).not.toMatch(/not applicable/i);
  });

  it('shows the trial end while trialing', () => {
    expect(
      renewalLabel(
        {
          status: 'trialing',
          currentPeriodEnd: null,
          trial: { active: true, endsAt: '2026-12-26T00:00:00Z' },
        },
        fmt
      )
    ).toBe('Trial ends on 2026-12-26');
  });

  it('says a canceled plan will not renew', () => {
    expect(renewalLabel({ status: 'canceled', currentPeriodEnd: '2027-01-01T00:00:00Z' }, fmt)).toBe(
      'Canceled. Access ends on 2027-01-01'
    );
    expect(renewalLabel({ status: 'canceled', currentPeriodEnd: null }, fmt)).toBe(
      'Canceled. No further renewals'
    );
  });

  it('ignores an unparseable date', () => {
    expect(renewalLabel({ status: 'active', currentPeriodEnd: 'not-a-date' }, fmt)).toMatch(
      /^Does not renew automatically/
    );
  });
});
