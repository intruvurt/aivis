/**
 * E2E finding (2026-12-15): with the LLM query generator unavailable, the
 * template fallback for github.com asked about "email marketing platform".
 * Category hits were capped at one per pattern, so map order decided ties.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/embeddingEnsemble.js', () => ({
  evaluateEmbeddingConsensus: vi.fn().mockResolvedValue({ ecsScore: 0 }),
}));

import { extractProductTopics } from '../services/answerPresenceService.js';

describe('extractProductTopics', () => {
  it('ranks by how often a category is mentioned, not by map order', () => {
    const body = [
      'The developer platform for open source and private code.',
      'Host source code, review pull requests, and use Copilot for code review.',
      'Millions of developers use pull requests and code review every day.',
      'Subscribe to our newsletter.',
    ].join(' ');
    const topics = extractProductTopics(body);
    expect(topics[0]).toBe('software development platform');
  });

  it('still detects an email marketing product from its own copy', () => {
    const body = 'Email marketing made simple. Build email campaigns, track open rate and click rate, automate drip sequence flows.';
    expect(extractProductTopics(body)[0]).toBe('email marketing platform');
  });
});
