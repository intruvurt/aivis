import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));
const bindMock = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock('../services/promptAttributionProducer.js', async () => {
  const actual = await vi.importActual<typeof import('../services/promptAttributionProducer.js')>('../services/promptAttributionProducer.js');
  return { ...actual, bindPromptToBrand: (...a: unknown[]) => bindMock(...a) };
});

import { bindPromptForOwner, listScanPrompts } from '../services/promptBinding.js';
import { PromptAttributionError } from '../services/promptAttributionProducer.js';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const Q = 'q0000000-0000-4000-8000-000000000001';

beforeEach(() => { query.mockReset(); bindMock.mockClear(); });

describe('bindPromptForOwner', () => {
  it('binds when the brand is exactly the audited domain of the owner scan', async () => {
    query.mockResolvedValueOnce({ rows: [{ domain: 'acme.example' }] });
    await bindPromptForOwner(USER, Q, 'Acme.example');
    expect(bindMock).toHaveBeenCalledWith(USER, Q, 'acme.example');
  });

  it('refuses a brand that is not the audited domain (no guessing)', async () => {
    query.mockResolvedValueOnce({ rows: [{ domain: 'acme.example' }] });
    await expect(bindPromptForOwner(USER, Q, 'rival.example')).rejects.toThrow('audited domain');
    expect(bindMock).not.toHaveBeenCalled();
  });

  it("refuses another tenant's prompt as not available", async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await expect(bindPromptForOwner(OTHER, Q, 'acme.example')).rejects.toBeInstanceOf(PromptAttributionError);
    expect(bindMock).not.toHaveBeenCalled();
  });

  it('refuses an empty brand', async () => {
    await expect(bindPromptForOwner(USER, Q, '  ')).rejects.toThrow('Brand is required');
  });
});

describe('listScanPrompts', () => {
  it('returns only the owner scan prompts, scoped by audit owner', async () => {
    query.mockResolvedValueOnce({ rows: [{ scan_query_id: Q, scan_id: 's', query: 'best tools', brand_id: null }] });
    const rows = await listScanPrompts(USER, 's');
    expect(rows).toHaveLength(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('a.user_id = $2'), ['s', USER]);
  });
});
