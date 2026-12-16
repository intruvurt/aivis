import { beforeEach, describe, expect, it, vi } from 'vitest';

const searchMock = vi.fn();
vi.mock('../services/redditSearchClient.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/redditSearchClient.js')>();
  return { ...actual, searchRedditPosts: (...args: unknown[]) => searchMock(...args) };
});

import { RedditSearchError } from '../services/redditSearchClient.js';
import { trackBrandMentions } from '../services/mentionTracker.js';
import { searchPlatformDirect } from '../services/platformDirectSearch.js';

describe('Reddit in mention tracking', () => {
  beforeEach(() => {
    searchMock.mockReset();
  });

  it('reports Reddit as failed, not as searched with no mentions', async () => {
    searchMock.mockImplementation(async () => { throw new RedditSearchError('not_configured', 'public search returned 403'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await trackBrandMentions('Acme Widgets', 'acmewidgets.com', ['reddit']);
    warn.mockRestore();
    expect(result.sources_checked).toEqual([]);
    expect(result.mentions).toEqual([]);
    expect(result.sources_failed).toHaveLength(1);
    expect(result.sources_failed[0].source).toBe('reddit');
    expect(result.sources_failed[0].message).toMatch(/Reddit could not be searched/);
    expect(result.sources_failed[0].message).not.toMatch(/403|REDDIT_|OAuth/);
  });

  it('says to retry when Reddit is rate limiting', async () => {
    searchMock.mockImplementation(async () => { throw new RedditSearchError('rate_limited', 'search rate limited'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await trackBrandMentions('Acme Widgets', 'acmewidgets.com', ['reddit']);
    warn.mockRestore();
    expect(result.sources_failed[0].message).toMatch(/limiting searches/);
  });

  it('counts Reddit as searched when the search ran', async () => {
    searchMock.mockResolvedValue([]);
    const result = await trackBrandMentions('Acme Widgets', 'acmewidgets.com', ['reddit']);
    expect(result.sources_checked).toEqual(['reddit']);
    expect(result.sources_failed).toEqual([]);
    expect(searchMock).toHaveBeenCalledWith('Acme Widgets', expect.objectContaining({ sort: 'new' }));
  });
});

describe('Reddit in platform search', () => {
  beforeEach(() => {
    searchMock.mockReset();
  });

  it('maps Reddit posts to platform rows', async () => {
    searchMock.mockResolvedValue([
      { id: 'a', title: 'Acme review', selftext: 'works  well', permalink: '/r/tools/comments/a/x/', subreddit: 'tools', num_comments: 3, score: 5, created_utc: 1 },
    ]);
    const rows = await searchPlatformDirect('reddit', 'acme', 10);
    expect(rows).toEqual([
      { title: 'Acme review', snippet: 'r/tools - works well', href: 'https://www.reddit.com/r/tools/comments/a/x/' },
    ]);
  });

  it('throws when Reddit could not be searched so the caller can flag it', async () => {
    searchMock.mockImplementation(async () => { throw new RedditSearchError('blocked', 'search returned 403'); });
    await expect(searchPlatformDirect('reddit', 'acme', 10)).rejects.toBeInstanceOf(RedditSearchError);
  });
});
