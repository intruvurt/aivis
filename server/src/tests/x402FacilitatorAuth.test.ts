import { describe, expect, it, vi } from 'vitest';
import {
  buildFacilitatorConfig,
  DEFAULT_CDP_FACILITATOR_URL,
  getCdpApiKey,
} from '../lib/x402FacilitatorAuth.js';

const env = { CDP_API_KEY_ID: 'key-id', CDP_API_KEY_SECRET: 'line1\\nline2' } as NodeJS.ProcessEnv;

describe('x402 facilitator auth', () => {
  it('signs a per-endpoint CDP JWT for verify, settle and supported', async () => {
    const signJwt = vi.fn(async (o: any) => `jwt:${o.requestMethod}:${o.requestPath}`);
    const cfg = buildFacilitatorConfig(undefined, env, signJwt);

    expect(cfg.url).toBe(DEFAULT_CDP_FACILITATOR_URL);
    const headers = await cfg.createAuthHeaders!();
    expect(headers.verify.Authorization).toBe('Bearer jwt:POST:/platform/v2/x402/verify');
    expect(headers.settle.Authorization).toBe('Bearer jwt:POST:/platform/v2/x402/settle');
    expect(headers.supported.Authorization).toBe('Bearer jwt:GET:/platform/v2/x402/supported');
    expect(signJwt).toHaveBeenCalledWith(
      expect.objectContaining({ apiKeyId: 'key-id', apiKeySecret: 'line1\nline2', requestHost: 'api.cdp.coinbase.com' }),
    );
  });

  it('sends no auth when CDP keys are missing (and warns)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const signJwt = vi.fn();
    const cfg = buildFacilitatorConfig(DEFAULT_CDP_FACILITATOR_URL + '/', {} as NodeJS.ProcessEnv, signJwt);
    expect(cfg).toEqual({ url: DEFAULT_CDP_FACILITATOR_URL });
    expect(warn).toHaveBeenCalled();
    expect(signJwt).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('never sends CDP credentials to a non-CDP facilitator', () => {
    const signJwt = vi.fn();
    const cfg = buildFacilitatorConfig('https://x402.org/facilitator', env, signJwt);
    expect(cfg.createAuthHeaders).toBeUndefined();
    expect(signJwt).not.toHaveBeenCalled();
  });

  it('propagates signing failures instead of sending unsigned requests', async () => {
    const cfg = buildFacilitatorConfig(undefined, env, async () => {
      throw new Error('bad key');
    });
    await expect(cfg.createAuthHeaders!()).rejects.toThrow('bad key');
  });

  it('reads key id and secret, requiring both', () => {
    expect(getCdpApiKey({ CDP_API_KEY_ID: 'a' } as NodeJS.ProcessEnv)).toBeNull();
    expect(getCdpApiKey(env)).toEqual({ id: 'key-id', secret: 'line1\nline2' });
  });
});
