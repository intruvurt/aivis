import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));
const callAIProvider = vi.fn();
vi.mock('../services/aiProviders.js', () => ({
  callAIProvider: (...args: unknown[]) => callAIProvider(...args),
  SIGNAL_AI1: { model: 'anthropic/claude-sonnet-4.5' },
  SIGNAL_AI3: { model: 'z-ai/glm-5.2' },
  aiModels: { openrouterFallback: 'google/gemini-2.5-flash-lite' },
  normalizeAiProvider: (m: string) => ({ model: m }),
}));
vi.mock('../services/citeLedgerService.js', () => ({ getCiteLedgerForRun: vi.fn(async () => []) }));
vi.mock('../services/publishingCredentialService.js', () => ({ getDecryptedCredential: vi.fn() }));

import {
  detectPostCitation,
  runCitationCheck,
  generateDraft,
  CrewStateError,
  CrewOwnershipError,
} from '../services/agentCrewService.js';

const WF = '7b0c8a52-8d9e-4c64-9d0a-1a2b3c4d5e6f';
const POST = '1b0c8a52-8d9e-4c64-9d0a-1a2b3c4d5e6f';

beforeEach(() => {
  query.mockReset();
  callAIProvider.mockReset();
});

describe('detectPostCitation', () => {
  const url = 'https://dev.to/acme/why-ai-skips-your-docs-3kd9';
  it('matches the full URL with or without scheme / trailing slash', () => {
    expect(detectPostCitation(`Sources: ${url}/`, url)).toBe('url');
    expect(detectPostCitation('see dev.to/acme/why-ai-skips-your-docs-3kd9 for more', url)).toBe('url');
  });
  it('does not count a bare domain or another post on the same host', () => {
    expect(detectPostCitation('Try dev.to for articles', url)).toBe('none');
    expect(detectPostCitation('https://dev.to/acme/another-post', url)).toBe('none');
  });
});

describe('runCitationCheck', () => {
  it('refuses unpublished posts instead of guessing', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: WF }] }) // workflow owner
      .mockResolvedValueOnce({ rows: [{ id: POST, workflow_id: WF, published_url: null }] });
    await expect(
      runCitationCheck('u1', { workflowId: WF, postId: POST, modelProviders: ['perplexity/sonar'], queries: ['q'] }),
    ).rejects.toBeInstanceOf(CrewStateError);
    expect(callAIProvider).not.toHaveBeenCalled();
  });

  it('decides found from the answer text and drops unknown model ids', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: WF }] })
      .mockResolvedValueOnce({ rows: [{ id: POST, workflow_id: WF, published_url: 'https://dev.to/acme/post-1' }] })
      .mockResolvedValueOnce({ rows: [] }); // insert
    callAIProvider.mockResolvedValue('Answer... Sources: https://dev.to/acme/post-1');
    const results = await runCitationCheck('u1', {
      workflowId: WF,
      postId: POST,
      modelProviders: ['perplexity/sonar', 'some/expensive-model'],
      queries: ['best tools'],
    });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ model: 'perplexity/sonar', found: true, match: 'url' });
  });
});

describe('generateDraft', () => {
  it("rejects another user's audit as evidence", async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: WF }] }) // workflow owner
      .mockResolvedValueOnce({ rows: [{ id: 't1', platform: 'reddit', thread_url: 'u', thread_title: 't', thread_body: 'b' }] })
      .mockResolvedValueOnce({ rows: [] }); // audit ownership
    await expect(
      generateDraft('u1', { workflowId: WF, discoveryThreadId: POST, scanId: POST, forensicMode: true }),
    ).rejects.toBeInstanceOf(CrewOwnershipError);
    expect(callAIProvider).not.toHaveBeenCalled();
  });

  it('does not save placeholder text when the writer models fail', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: WF }] })
      .mockResolvedValueOnce({ rows: [{ id: 't1', platform: 'reddit', thread_url: 'u', thread_title: 't', thread_body: 'b' }] });
    callAIProvider
      .mockResolvedValueOnce('{"title":"x","sections":[]}') // architect
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce('');
    await expect(
      generateDraft('u1', { workflowId: WF, discoveryThreadId: POST, forensicMode: true }),
    ).rejects.toThrow(/did not return content/);
    expect(query.mock.calls.some(([sql]) => /INSERT INTO crew_drafts/.test(String(sql)))).toBe(false);
  });
});
