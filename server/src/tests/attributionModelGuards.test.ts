import { describe, expect, it, vi, beforeEach } from 'vitest';

const credit = vi.hoisted(() => ({
  reserveCredits: vi.fn(),
  commitReservedUsage: vi.fn(),
  releaseReservation: vi.fn(),
}));
vi.mock('../services/creditLedger.js', () => credit);

import { validateModelOutput, isNameOnlySpan } from '../services/attributionModelCheck.js';
import { meteredModelCaller, AttributionCreditError } from '../services/attributionModelCredits.js';

const response = 'Acme CRM is listed at acme.example and Rival Labs leads the market.';
const known = ['acme.example', 'rival.example'];

describe('model verified verdicts need more than a name', () => {
  it('rejects verified when the only quoted span is the brand id', () => {
    const v = validateModelOutput(
      JSON.stringify({ attribution: 'verified', brand_id: 'acme.example', evidence_spans: ['acme.example'], confidence: 1 }),
      response, known, 'acme.example',
    );
    expect(v.valid).toBe(false);
    expect(v.reason).toBe('model_verified_name_only');
  });

  it('accepts verified when a quoted span says more than the name', () => {
    const v = validateModelOutput(
      JSON.stringify({ attribution: 'verified', brand_id: 'acme.example', evidence_spans: ['Acme CRM is listed at acme.example'], confidence: 0.9 }),
      response, known, 'acme.example',
    );
    expect(v.valid).toBe(true);
  });

  it('name-only check treats https and www forms as the same name', () => {
    expect(isNameOnlySpan('https://www.acme.example', 'acme.example')).toBe(true);
    expect(isNameOnlySpan('Acme CRM', 'acme.example')).toBe(false);
  });
});

describe('model calls go through the credit ledger', () => {
  beforeEach(() => {
    credit.reserveCredits.mockReset();
    credit.commitReservedUsage.mockReset();
    credit.releaseReservation.mockReset();
  });

  it('reserves, calls, then commits once the model answers', async () => {
    credit.reserveCredits.mockResolvedValue({ reserved: true, reservationId: 'r1', availableBalance: 9 });
    credit.commitReservedUsage.mockResolvedValue({ committed: true, balance: 8 });
    const inner = vi.fn(async () => '{}');
    const out = await meteredModelCaller('u1', 's1', inner)({ model: 'm', system: 'x', prompt: 'y' });
    expect(out).toBe('{}');
    expect(credit.reserveCredits).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', amount: 1 }));
    expect(inner).toHaveBeenCalledTimes(1);
    expect(credit.commitReservedUsage).toHaveBeenCalledWith(expect.objectContaining({ reservationId: 'r1', userId: 'u1', reason: 'attribution_model_check' }));
    expect(credit.releaseReservation).not.toHaveBeenCalled();
  });

  it('makes no model call when credits cannot cover the check', async () => {
    credit.reserveCredits.mockResolvedValue({ reserved: false, availableBalance: 0 });
    const inner = vi.fn(async () => '{}');
    await expect(meteredModelCaller('u1', 's1', inner)({ model: 'm', system: 'x', prompt: 'y' })).rejects.toBeInstanceOf(AttributionCreditError);
    expect(inner).not.toHaveBeenCalled();
    expect(credit.commitReservedUsage).not.toHaveBeenCalled();
  });

  it('releases the reservation and charges nothing when the model call fails', async () => {
    credit.reserveCredits.mockResolvedValue({ reserved: true, reservationId: 'r2', availableBalance: 9 });
    credit.releaseReservation.mockResolvedValue(undefined);
    const inner = vi.fn(async () => { throw new Error('timeout'); });
    await expect(meteredModelCaller('u1', 's1', inner)({ model: 'm', system: 'x', prompt: 'y' })).rejects.toThrow('timeout');
    expect(credit.releaseReservation).toHaveBeenCalledWith('r2');
    expect(credit.commitReservedUsage).not.toHaveBeenCalled();
  });
});
