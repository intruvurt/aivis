import { afterEach, describe, expect, it, vi } from 'vitest';

const KEYS = ['X402_ENABLED', 'X402_FACILITATOR_URL', 'CDP_API_KEY_ID', 'CDP_API_KEY_SECRET', 'CDP_API_KEY_NAME', 'CDP_API_KEY_PRIVATE_KEY'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

async function load(env: Record<string, string | undefined>) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  vi.resetModules();
  return import('../middleware/x402PaymentGate.js');
}

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('isX402SettlementReady', () => {
  it('is false when X402_ENABLED is off', async () => {
    const m = await load({});
    expect(m.isX402SettlementReady()).toBe(false);
  });

  it('is false for the CDP facilitator without CDP keys, but the gate stays enabled', async () => {
    const m = await load({ X402_ENABLED: 'true', X402_FACILITATOR_URL: 'https://api.cdp.coinbase.com/platform/v2/x402' });
    expect(m.isX402SettlementReady()).toBe(false);
    expect(m.x402Config.enabled).toBe(true);
  });

  it('is true for the CDP facilitator once both CDP keys are set', async () => {
    const m = await load({
      X402_ENABLED: 'true',
      X402_FACILITATOR_URL: 'https://api.cdp.coinbase.com/platform/v2/x402',
      CDP_API_KEY_ID: 'id',
      CDP_API_KEY_SECRET: 'secret',
    });
    expect(m.isX402SettlementReady()).toBe(true);
  });

  it('is true for a non-CDP facilitator', async () => {
    const m = await load({ X402_ENABLED: 'true', X402_FACILITATOR_URL: 'https://x402.org/facilitator' });
    expect(m.isX402SettlementReady()).toBe(true);
  });
});
