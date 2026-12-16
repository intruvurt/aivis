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

  it('reads a launch directory as a directory, not as its listings (peerpush, 15 Dec 2026)', () => {
    const body = [
      'PeerPush: launch your product and get upvotes from indie makers.',
      'Top launches today. Submit your product for free. Discover new tools.',
      'TaskFlow: project management with kanban boards and sprint planning. 42 upvotes.',
      'Shipyard: CI/CD deployment pipeline for docker and kubernetes. 37 upvotes.',
      'BoardBuddy: agile task management for small teams. Launched today.',
      'Product launches this week from makers around the world.',
    ].join(' ');
    const topics = extractProductTopics(body);
    expect(topics[0]).toBe('product launch directory');
    expect(topics).not.toContain('project management tool');
    expect(topics).not.toContain('devops platform');
  });

  it('does not call a product a directory for one stray "upvote"', () => {
    const body = 'Project management for agile teams: kanban boards, sprint planning, task management and work management. Give us an upvote.';
    expect(extractProductTopics(body)[0]).toBe('project management tool');
  });
});
